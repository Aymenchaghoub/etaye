"""AGENTS.md settles the two points where karpathy-guidelines and engineering-standards disagree."""
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKILLS = ROOT / ".claude/skills"


class PriorityTests(unittest.TestCase):
    def test_one_rule_gives_the_priority_on_the_two_points(self):
        rules = [line for line in (ROOT / "AGENTS.md").read_text(encoding="utf-8").splitlines() if "karpathy-guidelines" in line]
        self.assertEqual(len(rules), 1)
        self.assertIn("engineering-standards prevails on two points", rules[0])
        self.assertIn("suspends only the decision it affects", rules[0])
        self.assertIn("protects an invariant", rules[0])

    def test_the_two_disagreements_still_exist(self):
        """When one of these texts moves, the priority may have no object any more: read both again."""
        karpathy = (SKILLS / "karpathy-guidelines/SKILL.md").read_text(encoding="utf-8")
        self.assertIn("If something is unclear, stop.", karpathy)
        self.assertIn("No abstractions for single-use code.", karpathy)
        self.assertIn("suspend only", (SKILLS / "engineering-standards/SKILL.md").read_text(encoding="utf-8"))
        design = (SKILLS / "engineering-standards/references/design.md").read_text(encoding="utf-8")
        self.assertIn("extract a function when it carries a concept, protects an invariant", design)


if __name__ == "__main__":
    unittest.main()
