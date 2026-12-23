"""Exercise the guard rails: grants, refusals, several worktrees and internal errors, through the real entry points."""
import contextlib
import io
import json
import os
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import guard
import story_registry

ROOT = Path(__file__).resolve().parents[1]
MIGRATION = "apps/api/src/main/resources/db/migration/V1__first.sql"
JAVA = "apps/api/src/main/java/dev/aymen/etaye/brief/SupportCheck.java"
WEB = "apps/web/src/brief/support.ts"
OLD = "apps/web/src/brief/old.ts"
# A Git hook that runs these tests exports GIT_* variables that would redirect the commands to the real repository.
CLEAN = {key: value for key, value in os.environ.items() if not key.startswith("GIT_")}


class GuardTests(unittest.TestCase):
    def setUp(self):
        environment = patch.dict(os.environ, CLEAN, clear=True)
        environment.start()
        self.addCleanup(environment.stop)
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name).resolve() / "repository"
        self.root.mkdir()
        self.git("init", "-q", "-b", "main")
        self.write(story_registry.INDEX, json.dumps([{"id": story} for story in ("5.2", "5.3")]))
        self.write(story_registry.REGISTER, "| UD-10 | Development is authorized for **story 5.2 only**. |\n")
        self.write(story_registry.GATE, '[etaye]\ndevelopment_authorized = false\n[[story]]\nid = "5.2"\ndecision = "UD-10"\n')
        self.write(MIGRATION, "create table a (id int);\n")
        self.write(OLD, "export {};\n")
        self.write(".gitignore", "*.env\n")
        self.commit("base")
        self.git("update-ref", "refs/remotes/origin/main", "HEAD")

    def git(self, *args, ok=True, cwd=None):
        done = subprocess.run(["git", "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false",
                               *args], cwd=cwd or self.root, capture_output=True, text=True, check=False)
        self.assertEqual(done.returncode == 0, ok, f"git {' '.join(args)}: {done.stdout}{done.stderr}")
        return done.stdout.strip() if ok else done.stderr

    def write(self, name, text="x\n", root=None):
        path = (root or self.root) / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")

    def commit(self, message, ok=True, cwd=None):
        self.git("add", "-A", cwd=cwd)
        return self.git("commit", "-q", "-m", message, ok=ok, cwd=cwd)

    def branch(self, name):
        self.git("switch", "-q", "-c", name, "main")

    def run_guard(self, *args, stdin="", cwd=None):
        out, err = io.StringIO(), io.StringIO()
        before = Path.cwd()
        os.chdir(cwd or self.root)
        try:
            with patch("sys.stdin", io.StringIO(stdin)), contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                code = guard.main(list(args))
        finally:
            os.chdir(before)
        return code, out.getvalue() + err.getvalue()

    def ci(self, branch, title="feat: change"):
        """Merge the current commit into main as GitHub does, then run the pull request check on the result."""
        head = self.git("rev-parse", "HEAD")
        self.git("switch", "-q", "--detach", "main")
        self.git("merge", "-q", "--no-ff", "-m", "merge", head)
        return self.run_guard("ci", "--base", "HEAD^1", "--branch", branch, "--title", title)

    def claude(self, path, cwd=None, tool="Write", key="file_path"):
        call = {"tool_name": tool, "tool_input": {key: str(path)}, "cwd": str(cwd or self.root)}
        return self.run_guard("claude", stdin=json.dumps(call), cwd=ROOT)

    def test_ci_refuses_the_code_of_an_unauthorized_story(self):
        for branch, title in (("feat/5.3-support", "feat: support"), ("feat/5-3-support", "feat: support"),
                              ("fix/support", "feat(brief): inspect support (story 5.3)"), ("chore/x", "stories 5.2 and 5.3")):
            with self.subTest(branch=branch, title=title):
                self.git("switch", "-q", "main")
                self.git("switch", "-q", "-C", "work")
                self.write(JAVA)
                self.commit("work")
                code, text = self.ci(branch, title)
                self.assertEqual(code, 2)
                self.assertIn("::error::Story 5.3 is not authorized", text)

    def test_ci_accepts_authorized_code_documents_and_tests(self):
        for branch, name in (("feat/5.2-brief", JAVA), ("docs/story-5-3", "docs/story-5-3.md"), ("feat/5.3-x", "docs/x.md"),
                             ("test/web", "apps/web/src/brief/support.test.tsx"),
                             ("dependabot/npm/x", "apps/web/package.json")):
            with self.subTest(branch=branch):
                self.git("switch", "-q", "main")
                self.git("switch", "-q", "-C", "work")
                self.write(name, "changed\n")
                self.commit("work")
                code, text = self.ci(branch)
                self.assertEqual((code, text.count("::")), (0, 0), text)
                self.assertIn("PASS", text)

    def test_code_without_a_story_is_a_warning_in_the_three_modes(self):
        for branch in ("chore/tidy", "refactor/brief", "fix/label"):
            with self.subTest(branch=branch):
                self.git("switch", "-q", "main")
                self.git("switch", "-q", "-C", branch)
                self.write(OLD, "changed\n")
                expected = f"{branch} names no story and changes 1 production file(s), such as {OLD}, 0 new. Check that"
                code, text = self.claude(self.root / OLD, tool="Edit")
                answer = json.loads(text)
                self.assertEqual((code, set(answer), set(answer["hookSpecificOutput"])),
                                 (0, {"systemMessage", "hookSpecificOutput"}, {"hookEventName", "additionalContext"}))
                self.assertIn(expected, answer["systemMessage"])
                self.git("add", "-A")
                code, text = self.run_guard("pre-commit")
                self.assertEqual((code, expected in text), (0, True), text)
                self.commit("work")
                code, text = self.ci(branch)
                self.assertEqual((code, f"::warning::{expected}" in text), (0, True), text)

    def record_the_merge(self):
        """Main records the merge of story 5.2 and authorizes story 5.3."""
        with (self.root / story_registry.GATE).open("a", encoding="utf-8") as gate:
            gate.write('pr = 7\nmerged = 2026-12-09\n[[story]]\nid = "5.3"\ndecision = "UD-11"\n')
        with (self.root / story_registry.REGISTER).open("a", encoding="utf-8") as register:
            register.write("| UD-11 | Development is authorized for **story 5.3 only**. |\n")
        self.commit("story 5.2 is merged")
        self.git("update-ref", "refs/remotes/origin/main", "HEAD")

    def test_a_merged_story_opens_no_more_code_in_the_three_modes(self):
        self.record_the_merge()
        self.branch("feat/5.2-support")
        expected = "feat/5.2-support belongs to story 5.2, merged by #7"
        self.assertIn(expected, self.claude(self.root / JAVA)[1])
        self.write(JAVA)
        self.git("add", "-A")
        code, text = self.run_guard("pre-commit")
        self.assertEqual((code, expected in text, "Use fix/<slug>" in text), (2, True, True), text)
        self.commit("work")
        for branch, title, status, wording in (
            ("feat/5.2-support", "feat: support", 2, expected),
            ("feat/5.2-support", "feat: support (story 5.3)", 2, expected),
            ("feat/support", "feat: support (story 5.2)", 2, "belongs to story 5.2"),
            ("feat/5.3-support", "feat: extend the brief of story 5.2", 0, "PASS"),
            ("chore/5.2-support", "chore: support", 2, "adds 1 new production file"),
            ("fix/5.2-support", "fix: support", 0, "::warning::fix/5.2-support names only story 5.2, merged by #7 and changes"),
        ):
            with self.subTest(branch=branch, title=title):
                self.git("switch", "-q", "feat/5.2-support")
                code, text = self.ci(branch, title)
                self.assertEqual((code, wording in text), (status, True), text)

    def test_only_the_base_branch_closes_a_story(self):
        self.branch("feat/5.2-brief")
        with (self.root / story_registry.GATE).open("a", encoding="utf-8") as gate:
            gate.write("pr = 7\nmerged = 2026-12-09\n")
        self.write(JAVA)
        self.git("add", "-A")
        self.assertEqual(self.run_guard("pre-commit"), (0, ""))
        self.commit("work")
        self.assertEqual(self.ci("feat/5.2-brief")[0], 0)

    def test_a_named_story_needs_a_readable_base_in_the_three_modes(self):
        self.branch("feat/5.2-brief")
        self.git("update-ref", "-d", "refs/remotes/origin/main")
        self.write(JAVA)
        self.git("add", "-A")
        for code, text in (self.run_guard("pre-commit"), self.claude(self.root / JAVA)):
            self.assertEqual((code, "absent from the base branch" in text), (2, True), text)

    def test_ci_never_passes_the_base_as_a_git_option(self):
        self.branch("work")
        self.write(JAVA)
        self.commit("work")
        target = self.root.parent / "written-by-git"
        for base in (f"--output={target}", "--no-index", "HEAD^1\nHEAD", "HEAD:docs", ""):
            with self.subTest(base=base):
                code, text = self.run_guard("ci", f"--base={base}", "--branch", "feat/5.2-brief", "--title", "x")
                self.assertEqual((code, "is not a commit" in text), (2, True), text)
        self.assertFalse(target.exists())
        self.assertEqual(guard.commit_of(self.root, "main"), self.git("rev-parse", "main"))

    def test_ci_warns_on_an_unnamed_fix_and_on_a_changed_authorization(self):
        self.branch("work")
        self.write(WEB)
        self.write(story_registry.GATE, (self.root / story_registry.GATE).read_text(encoding="utf-8") + "# note\n")
        self.commit("work")
        code, text = self.ci("fix/label")
        self.assertEqual((code, text.count("::warning::")), (0, 2), text)

    def test_ci_refuses_code_that_arrives_with_its_own_authorization(self):
        gate = (self.root / story_registry.GATE).read_text(encoding="utf-8")
        register = (self.root / story_registry.REGISTER).read_text(encoding="utf-8")
        entry = '[[story]]\nid = "5.3"\ndecision = "UD-11"\n'
        mandate = '[[mandate]]\nid = "M3"\ndecision = "UD-11"\nstories = ["5.3"]\n'
        phase_0 = '[[story]]\nid = "5.3"\nmandate = "M3"\nphase_0 = "UD-12"\n'
        rows = {entry: "| UD-11 | Development is authorized for **story 5.3 only**. |\n",
                mandate: "| UD-11 | Mandate for milestone M3 covers story 5.3 only. |\n"}
        rows[mandate + phase_0] = rows[mandate] + "| UD-12 | Phase 0 validated for **story 5.3 only**. |\n"
        merged = 'pr = 7\nmerged = 2026-12-09\n'
        for text, branch, code, expected in (
            (entry, "feat/5.3-support", True, "story 5.3"),
            (mandate + phase_0, "feat/5.3-support", True, "mandate M3, story 5.3"),
            (entry, "fix/unnamed", True, "story 5.3"),
            (mandate, "fix/unnamed", True, "mandate M3"),
            (entry, "docs/authorize", False, None),
            (mandate, "docs/mandate", False, None),
            (entry, "feat/5.2-brief", True, None),
            (merged, "feat/5.2-brief", True, None),
        ):
            with self.subTest(text=text, branch=branch):
                self.git("switch", "-q", "main")
                self.git("switch", "-q", "-C", "work")
                self.write(story_registry.GATE, gate + text)
                self.write(story_registry.REGISTER, register + rows.get(text, ""))
                if code:
                    self.write(JAVA)
                self.commit("work")
                status, output = self.ci(branch)
                self.assertEqual(status, 2 if expected else 0, output)
                if expected:
                    self.assertIn(f"grants an authorization ({expected}) and holds application code", output)

    def test_ci_accepts_the_code_once_the_authorization_is_on_main(self):
        with (self.root / story_registry.GATE).open("a", encoding="utf-8") as gate:
            gate.write('[[story]]\nid = "5.3"\ndecision = "UD-11"\n')
        with (self.root / story_registry.REGISTER).open("a", encoding="utf-8") as register:
            register.write("| UD-11 | Development is authorized for **story 5.3 only**. |\n")
        self.commit("authorization merged alone")
        self.branch("work")
        self.write(JAVA)
        self.commit("work")
        self.assertEqual(self.ci("feat/5.3-support")[0], 0)

    def test_ci_refuses_code_when_the_base_registry_is_unreadable(self):
        self.write(story_registry.GATE, "[etaye\n")
        self.commit("broken main")
        self.branch("work")
        self.write(story_registry.GATE, '[etaye]\ndevelopment_authorized = false\n[[story]]\nid = "5.2"\ndecision = "UD-10"\n')
        self.write(JAVA)
        self.commit("work")
        self.assertIn("refused by default", self.ci("feat/5.2-brief")[1])
        self.git("switch", "-q", "main")
        self.git("rm", "-q", story_registry.GATE)
        self.git("commit", "-q", "-m", "no registry on main")
        self.git("switch", "-q", "-c", "other")
        self.write(story_registry.GATE, '[etaye]\ndevelopment_authorized = false\n[[story]]\nid = "5.2"\ndecision = "UD-10"\n')
        self.write(JAVA)
        self.commit("work")
        self.assertIn("absent from the base branch", self.ci("feat/5.2-brief")[1])

    def test_ci_refuses_unnamed_feature_and_new_production_file_on_another_branch(self):
        self.branch("work")
        self.write(WEB)
        self.commit("work")
        self.assertIn("must name its story", self.ci("feat/support")[1])
        self.git("switch", "-q", "work")
        self.assertIn("adds 1 new production file", self.ci("chore/support")[1])

    def test_ci_refuses_a_changed_deleted_or_renamed_merged_migration(self):
        def change():
            self.write(MIGRATION, "create table b (id int);\n")

        for action in (change, (self.root / MIGRATION).unlink, lambda: self.git("mv", MIGRATION, MIGRATION.replace("V1", "V2"))):
            self.git("switch", "-q", "main")
            self.git("switch", "-q", "-C", "work")
            action()
            self.commit("work")
            code, text = self.ci("fix/migration")
            self.assertEqual(code, 2)
            self.assertIn("V1__first.sql is already merged", text)

    def test_ci_accepts_a_new_migration_and_an_old_branch(self):
        self.branch("work")
        self.write(MIGRATION.replace("V1__first", "V3__third"))
        self.commit("work")
        self.git("switch", "-q", "main")
        self.write(MIGRATION.replace("V1__first", "V2__second"))
        self.commit("merged meanwhile")
        self.git("switch", "-q", "work")
        self.assertEqual(self.ci("feat/5.2-brief")[0], 0)

    def test_unreadable_or_unsupported_registry_authorizes_nothing(self):
        self.branch("work")
        self.write(JAVA)
        self.write(story_registry.REGISTER, "| UD-10 | Pending. |\n")
        self.commit("work")
        self.assertIn("not supported by the decision register", self.ci("feat/5.2-brief")[1])
        self.git("switch", "-q", "work")
        self.write(story_registry.GATE, "[etaye\n")
        self.commit("broken")
        code, text = self.ci("feat/5.2-brief")
        self.assertEqual(code, 2)
        self.assertIn("registry is unreadable", text)

    def test_pre_commit_checks_the_staged_files_of_each_worktree(self):
        self.git("config", "core.hooksPath", str(ROOT / ".githooks"))
        self.branch("feat/5.3-older-than-the-guard")
        self.write(JAVA)
        self.commit("the pull request check judges it")
        self.git("switch", "-q", "main")
        self.git("switch", "-q", "-c", "chore/guard")
        (self.root / "tools").mkdir()
        (self.root / "tools/guard.py").symlink_to(ROOT / "tools/guard.py")
        self.commit("guard")
        self.git("switch", "-q", "-c", "feat/5.3-support")
        self.write(JAVA)
        self.assertIn("Story 5.3 is not authorized", self.commit("work", ok=False))
        other = self.root.parent / "other"
        self.git("worktree", "add", "-q", "-b", "feat/5.2-brief", str(other), "chore/guard")
        self.write(JAVA, root=other)
        self.commit("work", cwd=other)
        self.write(MIGRATION, "changed\n", root=other)
        self.assertIn("already merged", self.commit("work", ok=False, cwd=other))
        self.write(MIGRATION, "create table a (id int);\n", root=other)
        self.write("notes.md", root=other)
        self.commit("restored", cwd=other)

    def test_pre_commit_refuses_main_and_accepts_the_merge_of_main_into_a_branch(self):
        self.assertIn("only follows origin/main", self.run_guard("pre-commit")[1])
        self.branch("docs/note")
        self.write("note.md")
        self.commit("note")
        self.git("switch", "-q", "main")
        self.write(JAVA)
        self.write(MIGRATION.replace("V1__first", "V2__second"))
        self.commit("merged meanwhile")
        self.git("update-ref", "refs/remotes/origin/main", "HEAD")
        self.git("switch", "-q", "docs/note")
        self.git("merge", "-q", "--no-commit", "--no-ff", "main")
        self.assertEqual(self.run_guard("pre-commit"), (0, ""))

    def test_rebase_keeps_the_name_of_the_branch(self):
        self.branch("feat/5.3-support")
        self.git("switch", "-q", "--detach")
        self.assertEqual(guard.current_branch(self.root), "")
        self.write(".git/rebase-merge/head-name", "refs/heads/feat/5.3-support\n")
        self.assertEqual(guard.current_branch(self.root), "feat/5.3-support")

    def test_claude_hook_judges_the_worktree_of_the_file(self):
        self.branch("feat/5.3-support")
        other = self.root.parent / "other"
        self.git("worktree", "add", "-q", "-b", "feat/5.2-brief", str(other), "main")
        code, text = self.claude(self.root / JAVA, cwd=other)
        self.assertEqual(code, 2)
        self.assertIn("Story 5.3 is not authorized", text)
        self.assertEqual(self.claude(other / JAVA), (0, ""))
        self.assertEqual(self.claude(JAVA, cwd=other), (0, ""))
        self.assertIn("already merged", self.claude(other / MIGRATION, tool="Edit")[1])
        self.assertEqual(self.claude(other / MIGRATION.replace("V1", "V2")), (0, ""))
        self.assertEqual(self.claude(self.root / "docs/x.ipynb", tool="NotebookEdit", key="notebook_path"), (0, ""))

    def test_claude_hook_on_main_refuses_code_only(self):
        for name in (JAVA, "tools/new/deep/x.py", ".github/workflows/x.yml"):
            self.assertIn("only follows origin/main", self.claude(self.root / name)[1])
        for name in ("docs/continuation.md", "infra/local.env", "README.md"):
            self.assertEqual(self.claude(self.root / name), (0, ""), name)

    def test_claude_hook_ignores_files_outside_the_project(self):
        self.assertEqual(self.claude(self.root.parent / "elsewhere.py"), (0, ""))
        (self.root / story_registry.GATE).unlink()
        self.assertEqual(self.claude(self.root / JAVA), (0, ""))

    def test_internal_errors_refuse(self):
        for stdin in ("", "{}", '{"tool_name": "Write", "tool_input": {}}', "[]"):
            code, text = self.run_guard("claude", stdin=stdin)
            self.assertEqual(code, 2, stdin)
            self.assertIn("refused by default", text)
        self.assertEqual(self.run_guard("ci", "--base", "missing", "--branch", "fix/x", "--title", "x")[0], 2)
        self.assertEqual(self.run_guard("pre-commit", cwd=self.root.parent)[0], 2)

    def test_the_command_runs_as_the_hook_runs_it(self):
        settings = json.loads((ROOT / ".claude/settings.json").read_text(encoding="utf-8"))
        (entry,) = settings["hooks"]["PreToolUse"]
        (hook,) = entry["hooks"]
        self.assertEqual((hook["onFailure"], hook["command"]), ("block", "python3"))
        self.branch("feat/5.3-support")
        call = json.dumps({"tool_name": "Write", "tool_input": {"file_path": str(self.root / JAVA)}, "cwd": str(self.root)})
        done = subprocess.run([sys.executable, *(arg.replace("${CLAUDE_PROJECT_DIR}", str(ROOT)) for arg in hook["args"])],
                              input=call, capture_output=True, text=True, check=False)
        self.assertEqual((done.returncode, done.stdout), (2, ""))
        self.assertIn("Story 5.3 is not authorized", done.stderr)

    def test_names_of_stories(self):
        for branch, title, expected in (("feat/11-6-guard", "", ["11.6"]), ("feat/d-34-booking", "", ["D-34"]),
                                        ("fix/2026-12-01-date", "", []), ("feat/5.3-x", "feat: y (story 5.3)", ["5.3"]),
                                        ("fix/x", "stories 5.3, 5.4 and 6.1", ["5.3", "5.4", "6.1"]), ("fix/x", "bump to 5.3", []),
                                        ("fix/x", "history 5.3, story of 5.4", []), ("fix/x", "story 5.3 on react 6.1", ["5.3"])):
            self.assertEqual(guard.named_stories(branch, title), expected, (branch, title))

    def test_web_tests_are_not_production(self):
        for name, production in (("a.test.ts", False), ("brief/a.spec.tsx", False), ("brief/__tests__/helper.ts", False),
                                 ("__tests__/a/b.css", False), ("a.ts", True), ("brief/test.tsx", True), ("a.test.css", True),
                                 ("brief/a.test.ts/b.ts", True), ("brief/__tests__", True), (".test.ts", True)):
            self.assertEqual(bool(guard.production_files({f"apps/web/src/{name}": "A"})), production, name)
        self.assertTrue(guard.production_files({"apps/api/src/main/java/__tests__/A.java": "A"}))

    def test_long_paths_are_read_in_linear_time(self):
        for tail in ("__tests__/" * 50_000 + "\n", "a.test" * 50_000, "/" * 300_000):
            started = time.process_time()
            guard.production_files({f"apps/web/src/{tail}": "A"})
            self.assertLess(time.process_time() - started, 2, tail[:20])


if __name__ == "__main__":
    unittest.main()
