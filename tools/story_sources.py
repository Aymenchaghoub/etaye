#!/usr/bin/env python3
"""Collect the current sources a story needs before its phase 0, by section, in one dated file.

  python3 tools/story_sources.py 5.3        writes reports/story-5.3-sources.md and prints the plan

It starts from the story and follows references: cited decisions, the rules they own, screens, interactions, dependencies and
deferred items. Each excerpt keeps its path and lines. What is not extracted is indexed in one line each (deferred items,
API operations, stories sharing a screen); the plan ends with the other lines that name the story or one of its families: open them
when they matter. The file is generated: never edit, commit or reuse it for another revision.
"""
import argparse
import csv
import json
import re
import subprocess
import sys
from pathlib import Path

import yaml

import story_registry

P = "docs/planning-artifacts/"
BYTES_PER_TOKEN = 2.78  # measured once on the story 5.3 dossier (259,899 bytes, 93,356 tokens); an estimate, not a count
COMMON_RULES = ("BR-001", "BR-002", "BR-017")  # isolation, authorization and audit apply to every story
WHOLE = {
    P + "access-matrix.md": "every route needs a capability and an ownership check",
    P + "security-privacy.md": "threat cases and logging limits apply to every story",
    P + "data-model.md": "integrity and correction rules",
    P + "data-dictionary.md": "entities, value definitions and constraints",
    P + "functional-specification.md": "cross-journey behavior",
    P + "ux/EXPERIENCE.md": "interaction and accessibility floor",
    P + "architecture/ARCHITECTURE-SPINE.md": "architecture decisions AD-1 to AD-11",
    "docs/test-artifacts/test-strategy.md": "evidence levels and gates",
}
# Needs that no reference in the sources leads to, found by comparing with a complete reading: rule -> rules, deferred items, operations.
LINKED = {
    "BR-008": ((), ("D-45", "D-64"), ()),  # source disclosure recipe, practice time zone of the displayed dates
    "BR-010": ((), ("D-28", "D-62"), ()),  # no in-app page viewer, reading a source leaves no trace
    "BR-012": (("BR-009",), ("D-60",), ("validateDocumentVersion",)),  # value and unit display, dispositions, what a review records
}
CONTRACT_ITEMS = ("D-69",)  # any story that reads or changes a served operation
ARCHIVE = "docs/continuation-archive.md"
UNUSED = {
    "docs/operations/delivery-rules.md": "review, pull request and after-merge steps: read it when finalizing",
    "docs/README.md": "index only",
    "docs/agent-setup.md": "tool installation",
    ARCHIVE: "history: open only the lines listed below, and check them against the current code",
    "AGENTS.md": "already loaded by the agent at session start",
}
DESIGN_SECTIONS = ("5. Layout", "12. Gaps and open items", "Continuity across page states", "6. Components", "7. States and accessibility", "8. Content and tone",
                   "14. Implementing the mockups without Figma")
CONTRACT_SECTIONS = ("Runtime coverage", "Common transport and permissions", "Declared error responses", "Contract conventions",
                     "Validation beyond shape", "Concurrency and retries")
# From a dependency, keep what it settled and delivered; its preparation is only indexed by heading.
PACKET_KEEP = re.compile(r"deliver(s|ed)|built|arbitration|limits|risks|design state|upgrade", re.I)


def identifiers(prefix, text):
    """Return prefix-numbered identifiers, with ranges such as BR-010–011 expanded."""
    found = []
    for first, last in re.findall(rf"\b{prefix}-(\d+)(?:\s*(?:–|-|to)\s*(?:{prefix}-)?(\d+))?", text):
        stop = int(last) if last and int(first) < int(last) < int(first) + 30 else int(first)
        found += [f"{prefix}-{number:0{len(first)}d}" for number in range(int(first), stop + 1)]
    return list(dict.fromkeys(found))


def names_story(text, ident):
    return re.search(rf"(?<![\d.]){re.escape(ident)}(?!\.?\d)", text) is not None


def schema_text(dossier, path, name):
    """Return the lines of one schema of the OpenAPI file."""
    lines = dossier.source(path)
    start = next(number for number, line in enumerate(lines) if line == f'      "{name}": {{')
    return "\n".join(lines[start:next(number for number in range(start, len(lines)) if lines[number].rstrip(",") == "      }")])


class Dossier:
    def __init__(self, root, ident):
        self.root, self.ident = root, ident
        self.lines, self.taken, self.notes, self.index = {}, {}, [], []

    def source(self, path):
        if path not in self.lines:
            self.lines[path] = (self.root / path).read_text(encoding="utf-8").splitlines()
        return self.lines[path]

    def take(self, path, start, stop):
        """Keep the lines start..stop, counted from 1, stop included."""
        self.source(path)
        self.taken.setdefault(path, set()).update(range(start, stop + 1))

    def whole(self, path):
        self.take(path, 1, len(self.source(path)))

    def sections(self, path, wanted):
        """Keep each heading accepted by `wanted(title, body)` with its text and its subsections."""
        lines, fenced, heads = self.source(path), False, []
        for number, line in enumerate(lines, 1):
            fenced ^= line.startswith("```")
            if not fenced and (match := re.match(r"(#{1,6})\s+(.*)", line)):
                heads.append((number, len(match[1]), match[2]))
        count = 0
        for position, (number, level, title) in enumerate(heads):
            stop = next((other - 1 for other, depth, _ in heads[position + 1:] if depth <= level), len(lines))
            own = heads[position + 1][0] - 1 if position + 1 < len(heads) else len(lines)
            if wanted(title, "\n".join(lines[number - 1:own])):
                self.take(path, number, stop)
                count += 1
        return count

    def rows(self, path, wanted):
        """Keep the table rows or CSV lines accepted by `wanted(line)`, with the header of the table."""
        lines, header, count = self.source(path), None, 0
        for number, line in enumerate(lines, 1):
            is_row = line.startswith("|") or path.endswith(".csv")
            header = header or number if is_row else None
            if is_row and number != header and wanted(line):
                self.take(path, header, header + (0 if path.endswith(".csv") else 1))
                self.take(path, number, number)
                count += 1
        return count

    def text(self, path):
        return "\n".join(self.source(path)[number - 1] for number in sorted(self.taken.get(path, ())))

    def size(self, path):
        return len(self.text(path).encode())


def operation_lines(dossier, path, operations):
    """Keep the named operations of the OpenAPI file and the schemas they reach, by line."""
    lines = dossier.source(path)
    tree = yaml.compose("\n".join(lines))
    child = lambda node, name: next((value for key, value in node.value if key.value == name), None)
    schemas = {key.value: (key, value) for key, value in child(child(tree, "components"), "schemas").value}
    todo, seen = [], set()

    def keep(key, value):
        stop = value.end_mark.line if value.end_mark.column == 0 or value.end_mark.line > key.start_mark.line else key.start_mark.line + 1
        dossier.take(path, key.start_mark.line + 1, max(stop, key.start_mark.line + 1))
        todo.extend(re.findall(r"#/components/schemas/(\w+)", "\n".join(lines[key.start_mark.line:stop])))

    for route, item in child(tree, "paths").value:
        for method, operation in item.value:
            named = child(operation, "operationId") if isinstance(operation, yaml.MappingNode) else None
            if named is not None and named.value in operations:
                dossier.take(path, route.start_mark.line + 1, route.start_mark.line + 1)
                keep(method, operation)
    while todo:
        name = todo.pop()
        if name in schemas and name not in seen:
            seen.add(name)
            keep(*schemas[name])


def index_rest(dossier, root, index, story, families):
    """List in one line each what exists but is not extracted, so that a gap is visible instead of silent."""
    deferred = P + "deferred-work.md"
    rows = [(number, re.match(r"\| (D-\d+) \|([^|]*)\|", line)) for number, line in enumerate(dossier.source(deferred), 1)]
    dossier.index.append((f"Other deferred items ({deferred})", [f"{match[1]} line {number}: {re.sub(r'[*`]', '', match[2].strip())[:100]}"
                          for number, match in rows if match and number not in dossier.taken.get(deferred, ())]))
    openapi = "docs/contracts/openapi.yaml"
    names = [(number, match[1]) for number, line in enumerate(dossier.source(openapi), 1)
             if (match := re.search(r"operationId[\"']?: *[\"']?(\w+)", line)) and number not in dossier.taken.get(openapi, ())]
    dossier.index.append((f"Other API operations with their line ({openapi})", [", ".join(f"{name} {number}" for number, name in names)]))
    merged = {entry["id"] for entry in story_registry.load(root)["stories"] if entry.get("merged")}
    sharing = []
    for other in index.values():
        common = [family for family in families if family in identifiers("S", other["screens"]) + identifiers("I", other["interactions"])]
        if common and other["id"] != story["id"]:
            sharing.append(f"{other['id']} {other['title']}: {', '.join(common)}; {'merged' if other['id'] in merged else 'not delivered'}; "
                           f"depends on {', '.join(other['dependsOn']) or 'none'}")
    dossier.index.append(("Stories sharing a screen or an interaction", sharing))


def collect(root, ident):
    dossier = Dossier(root, ident)
    index = {story["id"]: story for story in json.loads((root / story_registry.INDEX).read_text(encoding="utf-8"))}
    if ident not in index:
        raise ValueError(f"unknown story: {ident}")
    story, parents = index[ident], index[ident]["dependsOn"]
    heading = re.compile(rf"Story {re.escape(ident)}\b")
    dossier.sections(story["path"], lambda title, _: heading.match(title))
    card = dossier.text(story["path"])
    first = next(number for number, line in enumerate(dossier.source(story["path"]), 1) if line.startswith("## "))
    dossier.take(story["path"], 1, first - 1)
    families = identifiers("S", story["screens"]) + identifiers("I", story["interactions"])
    named = lambda text: any(re.search(rf"\b{family}\b", text) for family in families)

    # The decisions the story cites own rules that its index may not list.
    decisions = P + "decisions-assumptions.md"
    cited = set(identifiers("UD", card))
    direct = "\n".join(line for line in dossier.source(decisions) if (match := re.match(r"\| (UD-\d+) \|", line)) and match[1] in cited
                       and names_story(line, ident))
    rules = identifiers("BR", story["rules"])
    extra = [rule for rule in identifiers("BR", card + "\n" + direct) if rule not in rules]
    if extra:
        dossier.notes.append(f"The story index does not list {', '.join(extra)}; the acceptance criteria reach it through "
                             f"{', '.join(identifiers('UD', direct)) or 'the story text'}.")
    rules += extra
    linked = [LINKED[rule] for rule in rules if rule in LINKED]
    wanted_rules = {*rules, *COMMON_RULES, *(rule for more, _, _ in linked for rule in more)}
    dossier.sections(P + "business-rules.md", lambda title, _: title.startswith("Canonical") or title.split(" ")[0] in wanted_rules)
    ruled = set(identifiers("UD", dossier.text(P + "business-rules.md")))
    decision = lambda line: (match := re.match(r"\| (UD-\d+) \|", line)) and (match[1] in cited | ruled or names_story(line, ident) or named(line)
                                                                              or any(re.search(rf"\b[Ss]tory {re.escape(parent)}(?!\.?\d)", line) for parent in parents))
    dossier.rows(decisions, decision)
    deferred = P + "deferred-work.md"
    dossier.rows(deferred, lambda line: re.match(r"\| D-\d+ \|", line) and (names_story(line, ident) or named(line)
                 or any(names_story(line, parent) for parent in parents)))

    kept = set(identifiers("D", " ".join(line.split("|")[1] for line in dossier.text(deferred).splitlines() if line.startswith("| D-"))))
    near = {*CONTRACT_ITEMS, *(item for _, items, _ in linked for item in items)}
    dossier.rows(deferred, lambda line: (match := re.match(r"\| (D-\d+) \|", line)) and (match[1] in near or kept & set(identifiers("D", line))))

    for path in WHOLE:
        dossier.whole(path)
    if {"BR-011", "BR-012"} & set(rules):
        dossier.whole(P + "ai-specification.md")
    dossier.sections(P + "prd/prd.md", lambda title, _: title.split(" ")[0] in story["requirements"] or title.startswith("Scope boundaries"))
    dossier.sections(P + "story-delivery-order.md", lambda title, body: names_story(body, ident))
    dossier.rows("docs/test-artifacts/acceptance-scenarios.md", lambda line: story["test"] in line)
    dossier.sections(P + "ux/DESIGN.md", lambda title, _: title in ("Working without Figma", "Layout & Spacing", "Elevation & Depth", "Components", "Do's and Don'ts"))

    if families:
        dossier.rows("docs/design/coverage.csv", lambda line: line.split(",")[0] in families)
        with (root / "docs/design/coverage.csv").open(encoding="utf-8", newline="") as stream:
            for row in csv.DictReader(stream):
                if row["id"] in families and not row["design_status"].startswith("Approved"):
                    dossier.notes.append(f"{row['id']} is not an approved design ({row['design_status']}): its review comes before development.")
        for catalog in ("docs/design/screen-catalog.md", "docs/design/interaction-catalog.md"):
            dossier.sections(catalog, lambda title, _: title.split(" ")[0] in families)
        dossier.sections("docs/design/design-system.md", lambda title, _: title in DESIGN_SECTIONS)

    dossier.rows(P + "roadmap.md", lambda line: names_story(line, ident))
    trace = "docs/traceability.md"
    dossier.rows(trace, lambda line: names_story(line, ident))
    openapi = "docs/contracts/openapi.yaml"
    known = set(re.findall(r"operationId[\"']?: *[\"']?(\w+)", "\n".join(dossier.source(openapi))))
    plan = json.loads((root / P / "roadmap-assignments.json").read_text(encoding="utf-8"))
    increment = plan["stories"][ident]["increment"]
    operations = {word for word in re.findall(r"\b[a-z]\w+\b", dossier.text(trace))
                  if word in known and plan["operations"].get(word, {}).get("increment", increment) <= increment}
    operations |= {name for _, _, names in linked for name in names}
    operation_lines(dossier, openapi, operations)
    if "BR-012" in rules and not re.search(r"citation|statement", schema_text(dossier, openapi, "Review"), re.I):
        dossier.notes.append("The Review schema holds one confirmation and two dispositions for the whole version. Citation.supportReview gives a "
                             "state per citation, but no reason, reviewer or date: a flag on one citation has no reasoned disposition.")
    dossier.sections("docs/contracts/README.md", lambda title, body: title in CONTRACT_SECTIONS
                     or any(names_story(title, name) for name in [ident, *parents]) or any(name in body for name in operations))

    headings = []
    for parent in parents:
        records = sorted(root.glob(f"docs/implementation-artifacts/story-{parent.replace('.', '-')}-*.md"))
        for path in (record.relative_to(root).as_posix() for record in records):
            settled = "outcome" in "\n".join(line for line in dossier.source(path) if line.startswith("## "))
            dossier.sections(path, lambda title, _, settled=settled: PACKET_KEEP.search(title) and not (settled and "requested" in title))
            headings += [f"{path} line {number}: {line.lstrip('# ')}" for number, line in enumerate(dossier.source(path), 1)
                         if line.startswith("## ") and number not in dossier.taken.get(path, ())]
        if not records:
            dossier.notes.append(f"No implementation record found for the dependency {parent}.")
    dossier.index.append(("Other sections of the dependency records", headings))

    index_rest(dossier, root, index, story, families)
    left = []
    listed = subprocess.run(["git", "ls-files", "docs/*.md"], cwd=root, capture_output=True, text=True, check=True).stdout.splitlines()
    for path in listed:
        if path in UNUSED and path != ARCHIVE or path.startswith("docs/design/reviews/"):
            continue
        for number, line in enumerate((root / path).read_text(encoding="utf-8").splitlines(), 1):
            if number not in dossier.taken.get(path, ()) and (names_story(line, ident) or named(line)):
                left.append((path, number))
    return dossier, story, rules, operations, left


def render(dossier, story, revision):
    out = [f"# Sources of story {story['id']} at {revision}", "", "Generated by tools/story_sources.py. Quote a source by its path and line.", ""]
    for path in sorted(dossier.taken, key=lambda name: (name != story["path"], name)):
        out.append(f"## {path}")
        previous = None
        for number in sorted(dossier.taken[path]):
            if previous is not None and number != previous + 1:
                out.append("[...]")
            if previous is None or number != previous + 1 or number % 20 == 0:
                out.append(f"<!-- line {number} -->")
            line = dossier.source(path)[number - 1]
            out.append(re.sub(r"^ +", lambda gap: gap[0][::2], line) if path.endswith(".yaml") else line)
            previous = number
        out.append("")
    out.append("## Index of what is not extracted")
    for label, entries in dossier.index:
        out += [f"### {label}", *(f"- {entry}" for entry in entries), ""]
    return "\n".join(out)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("story")
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    args = parser.parse_args(argv)
    root = args.root.resolve()
    try:
        dossier, story, rules, operations, left = collect(root, args.story)
    except (OSError, ValueError) as exc:
        print(f"FAIL story sources: {exc}", file=sys.stderr)
        return 2
    revision = subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=root, capture_output=True, text=True, check=True).stdout.strip()
    target = root / f"reports/story-{args.story}-sources.md"
    target.parent.mkdir(exist_ok=True)
    text = render(dossier, story, revision)
    target.write_text(text, encoding="utf-8")
    size = len(text.encode())
    print(f"Story {story['id']}: {story['title']}. Rules {', '.join(rules)}. Operations {', '.join(sorted(operations)) or 'none'}.")
    print(f"Read {target.relative_to(root)} in full: {size // 1000} KB, about {int(size / BYTES_PER_TOKEN / 1000)}k tokens.")
    for path in sorted(dossier.taken, key=dossier.size, reverse=True):
        full = len(dossier.taken[path]) == len(dossier.source(path))
        print(f"  {'whole  ' if full else 'section'} {dossier.size(path) / 1000:6.1f} KB  {path}")
    for path, reason in UNUSED.items():
        print(f"  not read           {path}: {reason}")
    for note in dossier.notes:
        print(f"NOTE {note}")
    if left:
        grouped = {}
        for path, number in left:
            grouped.setdefault(path, []).append(str(number))
        print("Left out although they name the story or one of its families:")
        for path, numbers in grouped.items():
            print(f"  {path}: {', '.join(numbers)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
