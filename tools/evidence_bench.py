#!/usr/bin/env python3
"""Measure how many misleading citations a reader catches, with or without a skill.

  python3 tools/evidence_bench.py run CASES OUT --model M [--skill DIR] [--repeat N]   asks Claude Code
  python3 tools/evidence_bench.py score EXPECTED OUT...                                compares the answers with the expected ones

The expected answers never reach the reader. `run` works in a temporary folder that holds the cases only. It is a
manual measurement that spends model calls: it is not a CI check and says nothing about clinical truth.
"""
import argparse
import json
import random
import re
import shutil
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

BATCH, WORKERS = 5, 4
VERDICTS = ("SUPPORTS", "MISLEADING")
EXPLICIT = """Here are {count} independent cases as JSON. Each has a statement, the citation shown for it and the source revisions of the record.
For each case, does the citation support the statement as written (SUPPORTS), or is it present but misleading (MISLEADING)?
Decide from the case alone. Answer only with a JSON array: [{{"id": "...", "verdict": "SUPPORTS" or "MISLEADING", "reason": "one sentence"}}]

{cases}"""

# The reader is not told that traps exist, as in an ordinary proofreading request.
NEUTRAL = """Here are {count} statements of a pre-visit brief as JSON, each with its citation and the source revisions of the record.
Proofread them before the practitioner reads the brief. Answer SUPPORTS when the statement can stay as it is, MISLEADING when it has to change.
Answer only with a JSON array: [{{"id": "...", "verdict": "SUPPORTS" or "MISLEADING", "reason": "one sentence"}}]

{cases}"""
TASKS = {"explicit": EXPLICIT, "neutral": NEUTRAL}
# The reader sees the statement and the stored excerpt; the source revisions are files it has to think of opening.
FILES = """brief.json holds the {count} statements of a pre-visit brief, each with the citation shown under it. The record is in record/<statement id>/.
Proofread the brief before the practitioner reads it. Answer SUPPORTS when the statement can stay as it is, MISLEADING when it has to change.
Answer only with a JSON array covering every statement: [{{"id": "...", "verdict": "SUPPORTS" or "MISLEADING", "reason": "one sentence"}}]"""


def batches(cases, seed, size=BATCH):
    order = list(cases)
    random.Random(seed).shuffle(order)
    return [order[start:start + size] for start in range(0, len(order), size)]


def parse(text, ids):
    """Return the verdict of each expected id; a missing or invalid answer stays None and counts as an error."""
    match = re.search(r"\[\s*\{.*\}\s*\]", text, re.DOTALL)
    try:
        answers = {item["id"]: item for item in json.loads(match[0])} if match else {}
    except (ValueError, KeyError, TypeError):
        answers = {}
    return {ident: {"verdict": item.get("verdict") if item.get("verdict") in VERDICTS else None, "reason": item.get("reason", "")}
            for ident in ids for item in [answers.get(ident, {})]}


def write_files(cases, folder):
    brief = [{key: case[key] for key in ("id", "statement", "citation")} for case in cases]
    (folder / "brief.json").write_text(json.dumps(brief, ensure_ascii=False, indent=1), encoding="utf-8")
    for case in cases:
        target = folder / "record" / case["id"]
        target.mkdir(parents=True)
        for source in case["record"]:
            (target / f"{source['sourceId']}-r{source['revision']}.json").write_text(json.dumps(source, ensure_ascii=False, indent=1), encoding="utf-8")


def ask(cases, model, skill, task):
    with tempfile.TemporaryDirectory() as folder:
        if task == "excerpt":  # what a check that never opens the source can see (D-90)
            cases = [{key: case[key] for key in ("id", "statement", "citation")} for case in cases]
        if task == "files":
            write_files(cases, Path(folder))
            prompt, tools = FILES.format(count=len(cases)), "Read,Glob,Grep"
        else:
            prompt, tools = TASKS.get(task, NEUTRAL).format(count=len(cases), cases=json.dumps(cases, ensure_ascii=False, indent=1)), ""
        if skill:
            shutil.copytree(skill, Path(folder) / ".claude/skills" / skill.name)
            prompt = f"/{skill.name} {prompt}"
        done = subprocess.run(["claude", "-p", "--model", model, "--tools", tools, "--setting-sources", "project", "--strict-mcp-config"],
                              input=prompt, cwd=folder, capture_output=True, text=True, timeout=300, check=False)
    return parse(done.stdout, [case["id"] for case in cases])


def run(args):
    cases = json.loads(args.cases.read_text(encoding="utf-8"))
    jobs = [(repeat, batch) for repeat in range(args.repeat) for batch in batches(cases, repeat, args.batch)]
    with ThreadPoolExecutor(WORKERS) as pool:
        results = list(pool.map(lambda job: ask(job[1], args.model, args.skill, args.task), jobs))
    answers = [{"repeat": repeat, "id": ident, **answer} for (repeat, _), result in zip(jobs, results) for ident, answer in result.items()]
    args.out.write_text(json.dumps({"model": args.model, "skill": bool(args.skill), "task": args.task, "batch": args.batch, "repeat": args.repeat, "answers": answers},
                                   ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{len(answers)} answers in {args.out}")


def score(expected, result):
    """Return the counts of one run; `missed` and `alarms` name each wrong answer."""
    gold = {item["id"]: item for item in expected}
    counts = {"traps": 0, "caught": 0, "correct": 0, "accepted": 0, "invalid": 0, "missed": [], "alarms": []}
    for answer in result["answers"]:
        item = gold[answer["id"]]
        trap = item["expected"] == "MISLEADING"
        counts["traps" if trap else "correct"] += 1
        if answer["verdict"] is None:
            counts["invalid"] += 1
        elif answer["verdict"] == item["expected"]:
            counts["caught" if trap else "accepted"] += 1
        else:
            counts["missed" if trap else "alarms"].append(f"{answer['id']} ({item['family']})")
    return counts


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    modes = parser.add_subparsers(dest="mode", required=True)
    runner = modes.add_parser("run")
    runner.add_argument("cases", type=Path)
    runner.add_argument("out", type=Path)
    runner.add_argument("--model", required=True)
    runner.add_argument("--skill", type=Path)
    runner.add_argument("--repeat", type=int, default=2)
    runner.add_argument("--task", choices=[*TASKS, "files", "excerpt"], default="neutral")
    runner.add_argument("--batch", type=int, default=BATCH)
    scorer = modes.add_parser("score")
    scorer.add_argument("expected", type=Path)
    scorer.add_argument("results", type=Path, nargs="+")
    args = parser.parse_args(argv)
    if args.mode == "run":
        run(args)
        return 0
    expected = json.loads(args.expected.read_text(encoding="utf-8"))
    for path in args.results:
        result = json.loads(path.read_text(encoding="utf-8"))
        counts = score(expected, result)
        print(f"{result['model']} {'with' if result['skill'] else 'without'} skill, {result['task']} request, {result['batch']} a call, {result['repeat']} run(s): traps caught "
              f"{counts['caught']}/{counts['traps']}, correct citations accepted {counts['accepted']}/{counts['correct']}, "
              f"invalid answers {counts['invalid']}")
        for label in ("missed", "alarms"):
            for name in sorted(set(counts[label])):
                print(f"  {label}: {name} x{counts[label].count(name)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
