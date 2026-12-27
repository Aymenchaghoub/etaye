"""The engineering-standards skill stays portable and reaches the BMAD skills that change or review code."""
import json
import re
import subprocess
import sys
import tomllib
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKILLS = ROOT / ".claude/skills"
SKILL = SKILLS / "engineering-standards"
SKILL_PATH = ".claude/skills/engineering-standards/SKILL.md"
SKILL_FACT = "file:{project-root}/" + SKILL_PATH
CODE_WORKFLOWS = ("bmad-build", "bmad-build-auto", "bmad-code-review", "bmad-qa-generate-e2e-tests")
# These two hand the implementation and the quick review to subagents, which read the plan's `context:` list.
PLAN_WRITERS = ("bmad-build", "bmad-build-auto")
# Loaded only when the work is technical: the skill they invoke, or a prose review, must not receive the whole file.
CONDITIONAL_AGENTS = ("bmad-agent-dev", "bmad-agent-architect")
WITNESSES = ("bmad-walkthrough", "bmad-agent-ux-designer", "bmad-agent-po", "bmad-deep-recon", "bmad-facilitate")
HOST_WORDS = re.compile(r"[ée]taye|bmad|aymen|_bmad|docs/planning", re.IGNORECASE)


def effective(skill):
    """The merged customization, from the resolver the skills themselves run."""
    result = subprocess.run(
        [sys.executable, str(ROOT / "_bmad/scripts/resolve_customization.py"), "--skill", str(SKILLS / skill),
         "--project-root", str(ROOT)],
        capture_output=True, text=True, check=True)
    return json.loads(result.stdout)


class PortableSkillTests(unittest.TestCase):
    def files(self):
        return sorted(path for path in SKILL.rglob("*") if path.is_file())

    def test_the_frontmatter_holds_only_a_name_and_a_description(self):
        head = (SKILL / "SKILL.md").read_text(encoding="utf-8").split("---\n")[1]
        self.assertEqual(re.findall(r"^([\w-]+):", head, re.MULTILINE), ["name", "description"])
        self.assertIn("name: engineering-standards\n", head)

    def test_every_reference_is_linked_and_every_link_exists(self):
        links = set(re.findall(r"\]\((references/[^)]+)\)", (SKILL / "SKILL.md").read_text(encoding="utf-8")))
        found = {path.relative_to(SKILL).as_posix() for path in self.files()} - {"SKILL.md"}
        self.assertEqual(links, found)

    def test_the_folder_names_nothing_from_this_repository(self):
        for path in self.files():
            self.assertEqual(HOST_WORDS.findall(path.read_text(encoding="utf-8")), [], path.name)

    def test_codex_reads_the_same_folder(self):
        self.assertTrue((ROOT / ".agents/skills/engineering-standards/SKILL.md").samefile(SKILL / "SKILL.md"))


class EffectiveCustomizationTests(unittest.TestCase):
    def test_code_workflows_load_the_skill_once(self):
        for skill in CODE_WORKFLOWS:
            with self.subTest(skill):
                self.assertEqual(effective(skill)["workflow"]["persistent_facts"].count(SKILL_FACT), 1)

    def test_plan_writers_pass_the_skill_to_their_subagents(self):
        for skill in PLAN_WRITERS:
            with self.subTest(skill):
                facts = effective(skill)["workflow"]["persistent_facts"]
                self.assertTrue(any("`context:`" in fact and SKILL_PATH in fact for fact in facts))

    def test_agents_get_a_condition_instead_of_the_file(self):
        for skill in CONDITIONAL_AGENTS:
            with self.subTest(skill):
                facts = effective(skill)["agent"]["persistent_facts"]
                self.assertNotIn(SKILL_FACT, facts)
                self.assertEqual(len([fact for fact in facts if SKILL_PATH in fact and fact.startswith("Only when")]), 1)

    def test_review_lenses_get_a_condition_and_prose_reviews_stay_free(self):
        workflow = effective("bmad-review")["workflow"]
        self.assertNotIn(SKILL_FACT, workflow["persistent_facts"] + workflow["review_guidance"])
        guidance = [entry for entry in workflow["review_guidance"] if SKILL_PATH in entry]
        self.assertEqual(len(guidance), 1)
        self.assertTrue(guidance[0].startswith("Only when"))

    def test_other_skills_receive_nothing(self):
        for skill in WITNESSES:
            with self.subTest(skill):
                self.assertNotIn("engineering-standards", json.dumps(effective(skill)))

    def test_the_facts_of_each_override_survive_the_merge_in_order(self):
        for path in sorted((ROOT / "_bmad/custom").glob("bmad-*.toml")):
            if path.name.endswith(".user.toml"):
                continue
            with self.subTest(path.name):
                ((surface, table),) = tomllib.loads(path.read_text(encoding="utf-8")).items()
                merged = effective(path.stem)[surface]["persistent_facts"]
                kept = [fact for fact in merged if fact in table["persistent_facts"]]
                self.assertEqual(kept, table["persistent_facts"])


if __name__ == "__main__":
    unittest.main()
