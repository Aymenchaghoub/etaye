"""Exercise the computed project state on a small repository and on this one."""
import contextlib
import io
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import project_state
import story_registry

ROOT = Path(__file__).resolve().parents[1]
STORIES = [
    {"id": "5.2", "title": "Brief", "screens": "S-18", "interactions": "", "dependsOn": [], "path": "epic-5.md"},
    {"id": "5.3", "title": "Support", "screens": "S-13, S-18", "interactions": "I-09", "dependsOn": ["5.2"], "path": "epic-5.md"},
]
MERGED = '[[story]]\nid = "5.2"\ndecision = "UD-10"\npr = 7\nmerged = 2026-12-09\n'
ORDER = '[[milestone]]\nid = "M3"\ntitle = "Preparation"\nstories = ["5.2", "5.3"]\n'


class ProjectStateTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name).resolve() / "repository"
        self.root.mkdir()
        self.write(story_registry.INDEX, json.dumps(STORIES))
        self.write(project_state.COVERAGE, "id,design_status\nS-18,Approved by Aymen\nS-13,Not approved\nI-09,Approved\n")
        self.write(project_state.DEFERRED, "| D-90 | The check of stories 5.3 and 6.3 | later |\n| D-91 | Story 5.30 | later |\n")
        self.registry(MERGED + ORDER)
        self.git("init", "-q", "-b", "main")
        self.commit("feat(brief): generate briefs (story 5.2) (#7)")
        self.git("update-ref", "refs/remotes/origin/main", "HEAD")

    def write(self, name, text):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")

    def registry(self, text):
        self.write(story_registry.GATE, "[etaye]\ndevelopment_authorized = false\n" + text)

    def git(self, *args):
        subprocess.run(["git", "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false",
                        "-c", "core.hooksPath=/dev/null", *args], cwd=self.root, check=True, capture_output=True)

    def commit(self, message):
        self.git("add", "-A")
        self.git("commit", "-q", "--allow-empty", "-m", message)

    def text(self, **options):
        return "\n".join(project_state.state(self.root, **options))

    def test_next_story_and_its_blockers_are_computed(self):
        text = self.text()
        self.assertIn("Delivered: 1/2 stories; last: 5.2 (#7, 2026-12-09)", text)
        self.assertIn("Next in order: 5.3 Support (M3 Preparation, 1/2 done)", text)
        self.assertIn("Blocked by: design not approved: S-13; no development authorization and no active mandate", text)
        self.assertIn("Deferred items that name it: D-90 (", text)
        self.assertNotIn("Check:", text)

    def test_mandate_names_the_missing_phase_0(self):
        self.registry(MERGED + ORDER + '[[mandate]]\nid = "M3"\ndecision = "UD-20"\nstories = ["5.3"]\n')
        self.assertIn("phase 0 not validated under mandate M3", self.text())

    def test_dependencies_and_missing_sources_are_reported(self):
        self.registry(ORDER.replace('"5.2", "5.3"', '"5.3", "5.2"'))
        (self.root / project_state.COVERAGE).unlink()
        (self.root / project_state.DEFERRED).unlink()
        text = self.text()
        self.assertIn("dependencies not merged: 5.2", text)
        self.assertIn("design status unreadable", text)
        self.assertIn("deferred-work.md is unreadable", text)

    def test_registry_and_history_disagreements_are_reported(self):
        self.registry(MERGED.replace("pr = 7", "pr = 8") + ORDER)
        self.assertIn("5.2 is recorded as merged in #8, absent from origin/main", self.text())
        self.registry(MERGED.replace("pr = 7\nmerged = 2026-12-09\n", "") + ORDER)
        self.assertIn("#7 looks like the merge of 5.2, not recorded", self.text())

    def test_everything_delivered_leaves_no_next_story(self):
        self.registry(MERGED + MERGED.replace("5.2", "5.3").replace("UD-10", "UD-11").replace("7", "9") + ORDER)
        self.assertNotIn("Next in order", self.text())

    def test_invalid_registry_authorizes_nothing(self):
        self.registry("[[story]]\nid = 5\n")
        self.assertIn("Registry unreadable, nothing is authorized", self.text())

    def test_checkout_lines_cover_changes_worktrees_and_missing_remote(self):
        self.git("worktree", "add", "-q", "-b", "fix/other", str(self.root.parent / "other"))
        for number in range(6):
            self.write(f"new-{number}.txt", "x")
        text = self.text()
        self.assertIn("0 ahead, 0 behind (last fetch: never)", text)
        self.assertIn("Uncommitted: 6 path(s): new-0.txt", text)
        self.assertIn("(fix/other)", text)
        self.assertIn("Git guard rails: not active here", text)
        self.git("config", "core.hooksPath", str(ROOT / ".githooks"))
        self.assertNotIn("Git guard rails", self.text())

    def test_vanished_or_disabled_git_hooks_are_reported(self):
        hooks = self.root.parent / "hooks"
        self.git("config", "core.hooksPath", str(hooks))
        self.assertIn("main is NOT protected", self.text())
        hooks.mkdir()
        (hooks / "reference-transaction").write_text("#!/bin/sh\n", encoding="utf-8")
        self.assertIn("main is NOT protected", self.text())
        (hooks / "reference-transaction").chmod(0o755)
        self.assertNotIn("Git guard rails", self.text())
        self.git("update-ref", "-d", "refs/remotes/origin/main")
        text = self.text()
        self.assertIn("origin/main: unknown here", text)
        self.assertIn("Merge check: origin/main is not readable", text)
        with patch("project_state.git", return_value=None):
            self.assertEqual(project_state.git_lines(self.root), ["Git: unreadable"])

    def test_open_pull_requests_are_summarized_or_named_as_unknown(self):
        def pull(number, *results, bot=False, draft=False):
            return {"number": number, "title": f"PR {number}", "author": {"is_bot": bot}, "isDraft": draft,
                    "statusCheckRollup": [{"conclusion": result} for result in results]}

        answer = json.dumps([pull(1, "SUCCESS", "FAILURE"), pull(2, "SUCCESS"), pull(3, draft=True), pull(4, bot=True),
                             {**pull(5), "statusCheckRollup": [{"conclusion": "", "status": "IN_PROGRESS"}]}])
        with patch("project_state.run", return_value=answer):
            text = "\n".join(project_state.github_lines(self.root))
        for expected in ("#1 PR 1 (1 failed)", "#2 PR 2 (checks passed)", "#3 PR 3 (draft, no checks)", "#5 PR 5 (1 running)",
                         "Dependency updates: #4"):
            self.assertIn(expected, text)
        with patch("project_state.run", return_value=None):
            self.assertIn("GitHub did not answer", self.text(github=True).split("\n", 1)[1])

    def test_unavailable_command_is_not_an_answer(self):
        self.assertIsNone(project_state.run(["etaye-command-that-does-not-exist"], self.root))
        self.assertIsNone(project_state.run(["git", "rev-parse", "refs/none"], self.root))

    def test_command_prints_a_short_state_for_this_repository(self):
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            self.assertEqual(project_state.main([]), 0)
        self.assertIn("Delivered: ", output.getvalue())
        self.assertLess(len(output.getvalue().encode()), 4000)


if __name__ == "__main__":
    unittest.main()
