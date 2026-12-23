"""Exercise the source collector on the real documents of story 5.3 and on its own parsing rules."""
import contextlib
import csv
import io
import unittest
from pathlib import Path

import story_sources as sources

ROOT = Path(__file__).resolve().parents[1]
P = "docs/planning-artifacts/"


class CollectTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dossier, cls.story, cls.rules, cls.operations, cls.left = sources.collect(ROOT, "5.3")
        cls.text = sources.render(cls.dossier, cls.story, "test")

    def test_the_rule_missing_from_the_story_index_is_reached_and_announced(self):
        self.assertNotIn("BR-012", self.story["rules"])
        self.assertIn("BR-012", self.rules)
        self.assertIn("## BR-012", self.dossier.text(P + "business-rules.md"))
        self.assertTrue([note for note in self.dossier.notes if "BR-012" in note and "UD-31" in note])

    def test_known_needs_of_the_story_are_extracted(self):
        for path, words in ((P + "deferred-work.md", ("| D-89 |", "| D-90 |", "| D-42 |")),
                            (P + "epics/epic-5.md", ("AT-021-A", "AT-021-B", "AT-021-C")),
                            (P + "business-rules.md", ("## BR-001", "## BR-008", "## BR-010", "## BR-011", "## BR-017")),
                            (P + "decisions-assumptions.md", ("| UD-22 |", "| UD-31 |", "| UD-46 |"))):
            for word in words:
                self.assertIn(word, self.dossier.text(path))

    def test_a_screen_is_announced_only_while_its_design_is_not_approved(self):
        with (ROOT / "docs/design/coverage.csv").open(encoding="utf-8", newline="") as stream:
            status = {row["id"]: row["design_status"] for row in csv.DictReader(stream)}
        for family in ("S-13", "S-18", "S-21", "I-09"):
            announced = any(note.startswith(f"{family} is not an approved design") for note in self.dossier.notes)
            self.assertEqual(not status[family].startswith("Approved"), announced, family)

    def test_schemas_follow_the_operations(self):
        contract = self.dossier.text("docs/contracts/openapi.yaml")
        self.assertIn('"operationId": "getSourceRevision"', contract)
        self.assertIn('"Citation": {', contract)
        self.assertNotIn('"operationId": "publishVersion"', contract)

    def test_needs_that_no_reference_leads_to_are_added(self):
        deferred = self.dossier.text(P + "deferred-work.md")
        for item in ("D-28", "D-45", "D-49", "D-60", "D-62", "D-64", "D-69"):
            self.assertIn(f"| {item} |", deferred)
        self.assertIn("## BR-009", self.dossier.text(P + "business-rules.md"))
        contract = self.dossier.text("docs/contracts/openapi.yaml")
        self.assertIn('"operationId": "validateDocumentVersion"', contract)
        self.assertIn('"confirmedSourceSupport"', contract)

    def test_a_review_without_citation_disposition_is_announced(self):
        review = sources.schema_text(self.dossier, "docs/contracts/openapi.yaml", "Review")
        announced = any(note.startswith("The Review schema") for note in self.dossier.notes)
        self.assertEqual("itation" not in review, announced)

    def test_what_is_not_extracted_stays_visible(self):
        index = self.text.split("## Index of what is not extracted")[1]
        for word in ("- D-08 line", "publishVersion ", "3.5 Upload and inspect authorized documents: S-13, I-09; "):
            self.assertIn(word, index)
        self.assertIn(sources.ARCHIVE, {path for path, _ in self.left})

    def test_each_excerpt_keeps_its_line_number(self):
        path = P + "deferred-work.md"
        number = next(number for number in self.dossier.taken[path] if self.dossier.source(path)[number - 1].startswith("| D-90 |"))
        lines = self.text.split(f"## {path}\n")[1].splitlines()
        position = next(place for place, line in enumerate(lines) if line.startswith("| D-90 |"))
        marker = max(place for place in range(position) if lines[place].startswith("<!-- line "))
        self.assertEqual(number, int(lines[marker].split()[2]) + position - marker - 1)

    def test_unknown_story(self):
        with contextlib.redirect_stderr(io.StringIO()) as printed:
            self.assertEqual(2, sources.main(["99.9", "--root", str(ROOT)]))
        self.assertIn("unknown story: 99.9", printed.getvalue())


class ParsingTests(unittest.TestCase):
    def test_ranges_are_expanded(self):
        self.assertEqual(["BR-008", "BR-010", "BR-011", "BR-012"], sources.identifiers("BR", "BR-008, BR-010–012"))

    def test_a_story_number_is_not_found_inside_another(self):
        self.assertTrue(sources.names_story("see story 5.3.", "5.3"))
        for text in ("15.3", "5.31", "5.3.1", "1.5.3"):
            self.assertFalse(sources.names_story(text, "5.3"), text)


class MainTests(unittest.TestCase):
    def test_the_plan_is_printed_and_the_file_ignored_by_git(self):
        with contextlib.redirect_stdout(io.StringIO()) as printed:
            self.assertEqual(0, sources.main(["5.4", "--root", str(ROOT)]))
        self.assertIn("Read reports/story-5.4-sources.md in full", printed.getvalue())
        self.assertIn("Left out although they name", printed.getvalue())


if __name__ == "__main__":
    unittest.main()
