"""Exercise the citation bench without any model call: frozen cases, parsing, scoring and what each reader is given."""
import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import evidence_bench as bench

FOLDER = Path(__file__).resolve().parents[1] / "docs/test-artifacts/evidence-bench"


def read(name):
    return json.loads((FOLDER / name).read_text(encoding="utf-8"))


class FrozenCasesTests(unittest.TestCase):
    def test_each_set_is_balanced_and_resolves(self):
        for name, size in (("tuning", 12), ("test", 30)):
            cases, expected = read(f"{name}-cases.json"), read(f"{name}-expected.json")
            self.assertEqual(size, len(cases))
            self.assertEqual([case["id"] for case in cases], [item["id"] for item in expected])
            self.assertEqual(size, len({case["id"] for case in cases}))
            self.assertEqual(size // 2, sum(item["expected"] == "MISLEADING" for item in expected))
            for case in cases:
                self.assertEqual({"id", "statement", "citation", "record"}, case.keys())
                known = {(source["sourceId"], source["revision"]) for source in case["record"]}
                self.assertIn((case["citation"]["sourceId"], case["citation"]["revision"]), known)

    def test_the_two_sets_share_no_statement(self):
        statements = [{case["statement"] for case in read(f"{name}-cases.json")} for name in ("tuning", "test")]
        self.assertFalse(statements[0] & statements[1])


class ReaderTests(unittest.TestCase):
    def setUp(self):
        self.cases = read("tuning-cases.json")[:2]
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)

    def ask(self, task, skill=None):
        seen = {}

        def fake(command, input, cwd, **_):
            seen.update(prompt=input, tools=command[command.index("--tools") + 1],
                        files=sorted(path.relative_to(cwd).as_posix() for path in Path(cwd).rglob("*") if path.is_file()))
            return SimpleNamespace(stdout=json.dumps([{"id": "R01", "verdict": "SUPPORTS", "reason": "same value"}]))

        with mock.patch.object(bench.subprocess, "run", fake):
            seen["answers"] = bench.ask(self.cases, "model", skill, task)
        return seen

    def test_an_excerpt_reader_never_gets_the_source_text(self):
        source = self.cases[0]["record"][0]["text"]
        self.assertIn(source, self.ask("neutral")["prompt"])
        self.assertNotIn(source, self.ask("excerpt")["prompt"])

    def test_a_file_reader_has_to_open_the_record(self):
        seen = self.ask("files")
        self.assertNotIn(self.cases[0]["record"][0]["text"], seen["prompt"])
        self.assertEqual("Read,Glob,Grep", seen["tools"])
        self.assertIn("record/R01/SRC-L-r1.json", seen["files"])
        self.assertFalse([name for name in seen["files"] if "expected" in name])

    def test_the_skill_is_copied_and_invoked(self):
        skill = self.root / "judge"
        skill.mkdir()
        (skill / "SKILL.md").write_text("x", encoding="utf-8")
        seen = self.ask("neutral", skill)
        self.assertTrue(seen["prompt"].startswith("/judge "))
        self.assertIn(".claude/skills/judge/SKILL.md", seen["files"])

    def test_a_missing_or_invalid_answer_is_not_a_verdict(self):
        self.assertIsNone(self.ask("neutral")["answers"]["R02"]["verdict"])
        for text in ("no JSON", "[{broken}]", '[{"id": "R01", "verdict": "MAYBE"}]'):
            self.assertIsNone(bench.parse(text, ["R01"])["R01"]["verdict"], text)

    def test_run_then_score(self):
        cases, expected, out = self.root / "cases.json", self.root / "expected.json", self.root / "out.json"
        cases.write_text(json.dumps(self.cases), encoding="utf-8")
        expected.write_text(json.dumps(read("tuning-expected.json")[:2]), encoding="utf-8")
        wrong = {"R01": {"verdict": "MISLEADING", "reason": ""}, "R02": {"verdict": "SUPPORTS", "reason": ""}}
        printed, answers = io.StringIO(), io.StringIO()
        with mock.patch.object(bench, "ask", lambda batch, *_: {case["id"]: wrong[case["id"]] for case in batch}), contextlib.redirect_stderr(io.StringIO()):
            with contextlib.redirect_stdout(answers):
                bench.main(["run", str(cases), "--model", "m", "--repeat", "2"])
            out.write_text(answers.getvalue(), encoding="utf-8")
            with contextlib.redirect_stdout(printed):
                bench.main(["score", str(expected), str(out)])
        self.assertIn("traps caught 0/2, correct citations accepted 0/2", printed.getvalue())
        self.assertIn("missed: R02 (missing as absent) x2", printed.getvalue())
        self.assertIn("alarms: R01 (value) x2", printed.getvalue())

    def test_score_counts_invalid_answers_apart(self):
        result = {"answers": [{"id": "R01", "verdict": None}, {"id": "R02", "verdict": "MISLEADING"}]}
        counts = bench.score(read("tuning-expected.json"), result)
        self.assertEqual((1, 1, 1, 0), (counts["invalid"], counts["caught"], counts["correct"], counts["accepted"]))


if __name__ == "__main__":
    unittest.main()
