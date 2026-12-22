"""Exercise the story registry: merges, working order, mandates and the register wording they depend on."""
import json
import tempfile
import unittest
from pathlib import Path

import story_registry

ROOT = Path(__file__).resolve().parents[1]
HEAD = "[etaye]\ndevelopment_authorized = false\n"
STORY = '[[story]]\nid = "5.2"\ndecision = "UD-10"\npr = 7\nmerged = 2026-12-09\n'
MANDATE = '[[mandate]]\nid = "M3"\ndecision = "UD-20"\nstories = ["5.3", "5.4"]\n'
UNDER_MANDATE = '[[story]]\nid = "5.3"\nmandate = "M3"\nphase_0 = "UD-21"\n'
ROWS = {
    "UD-10": "Development is authorized for **story 5.2 only**.",
    "UD-20": "Mandate for milestone M3 covers stories 5.3 and 5.4 only.",
    "UD-21": "Phase 0 validated for **story 5.3 only**.",
}


class StoryRegistryTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        index = self.root / story_registry.INDEX
        index.parent.mkdir(parents=True)
        index.write_text(json.dumps([{"id": story} for story in ("5.2", "5.3", "5.4")]), encoding="utf-8")

    def load(self, text):
        (self.root / story_registry.GATE).write_text(HEAD + text, encoding="utf-8")
        return story_registry.load(self.root)

    def register(self, **changes):
        rows = {**ROWS, **{key.replace("_", "-"): value for key, value in changes.items()}}
        return "".join(f"| {key} | {value} | note |\n" for key, value in rows.items())

    def test_repository_registry_is_consistent_and_grants_no_mandate(self):
        registry = story_registry.load(ROOT)
        self.assertEqual(story_registry.register_errors(registry, story_registry.read_register(ROOT)), [])
        self.assertEqual(sum(len(item["stories"]) for item in registry["milestones"]), 54)
        self.assertGreaterEqual(len([story for story in registry["stories"] if "pr" in story]), 26)

    def test_story_under_a_mandate_requires_its_validated_phase_0(self):
        registry = self.load(STORY + MANDATE + UNDER_MANDATE)
        self.assertEqual([story["id"] for story in registry["stories"]], ["5.2", "5.3"])
        self.assertEqual(story_registry.register_errors(registry, self.register()), [])
        for text, expected in (
            (MANDATE + UNDER_MANDATE.replace('phase_0 = "UD-21"\n', ""), "requires the validation of its phase 0"),
            (UNDER_MANDATE, "not covered by an active mandate"),
            (MANDATE + UNDER_MANDATE.replace("5.3", "5.2"), "not covered by an active mandate"),
            (MANDATE + UNDER_MANDATE.replace("UD-21", "UD-19"), "after its mandate"),
            (MANDATE + UNDER_MANDATE + 'decision = "UD-21"\n', "both a decision and a mandate"),
            (STORY.replace("pr = 7", 'phase_0 = "UD-9"\npr = 7'), "authorizes nothing without a mandate"),
            (MANDATE.replace("5.4", "9.9"), "unknown story in mandate"),
            (MANDATE.replace('"5.4"', '"5.3"'), "lists a story twice"),
            (MANDATE.replace('["5.3", "5.4"]', "[]"), "requires a list"),
        ):
            with self.subTest(expected=expected), self.assertRaisesRegex(ValueError, expected):
                self.load(text)

    def test_mandate_alone_authorizes_no_story(self):
        self.assertEqual(self.load(MANDATE)["stories"], [])

    def test_register_must_state_each_grant_exactly(self):
        registry = self.load(STORY + MANDATE + UNDER_MANDATE)
        for changes in (
            {"UD_20": "Mandate for milestone M3 covers stories 5.3 and 5.5 only."},
            {"UD_20": "Mandate for milestone M4 covers stories 5.3 and 5.4 only."},
            {"UD_20": "Mandate for milestone M3 covers stories 5.3 and 5.4."},
            {"UD_20": "Mandate for milestone M3 covers stories 5.3 and 5.4 only, now withdrawn."},
            {"UD_21": "Phase 0 prepared for story 5.3 only."},
            {"UD_21": "Phase 0 validated for story 5.4 only."},
            {"UD_21": "Phase 0 is not validated. Phase 0 validated for story 5.3 only."},
            {"UD_10": "Development is not authorized for story 5.2 only."},
        ):
            with self.subTest(changes=changes):
                self.assertEqual(len(story_registry.register_errors(registry, self.register(**changes))), 1)
        hidden = self.register().replace("| UD-21", "<!--\n| UD-21") + "-->\n"
        self.assertEqual(len(story_registry.register_errors(registry, story_registry.visible_text(hidden))), 1)

    def test_merges_and_working_order_are_checked(self):
        order = '[[milestone]]\nid = "M3"\ntitle = "Brief"\nstories = ["5.2", "5.3", "5.4"]\n'
        self.assertEqual(len(self.load(order)["milestones"]), 1)
        for text, expected in (
            (STORY.replace("merged = 2026-12-09\n", ""), "pr and merged together"),
            (STORY.replace("2026-12-09", '"2026-12-09"'), "a merge date"),
            (STORY.replace("pr = 7", "pr = true"), "a pull request number"),
            (STORY + STORY.replace("5.2", "5.3").replace("UD-10", "UD-11"), "recorded for two stories"),
            (order.replace(', "5.4"', ""), "exactly once"),
            (order.replace("5.4", "9.9"), "unknown story in milestone"),
        ):
            with self.subTest(expected=expected), self.assertRaisesRegex(ValueError, expected):
                self.load(text)

    def test_missing_sources_fail_closed(self):
        with self.assertRaisesRegex(ValueError, "unreadable registry"):
            story_registry.load(self.root)
        (self.root / story_registry.INDEX).unlink()
        with self.assertRaisesRegex(ValueError, "unreadable story index"):
            self.load(STORY)
        self.assertEqual(story_registry.read_register(self.root), "")


if __name__ == "__main__":
    unittest.main()
