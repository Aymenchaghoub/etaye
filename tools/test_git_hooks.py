"""Run the Git hooks in throwaway repositories: main follows origin/main, every other branch is free."""
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

HOOKS = Path(__file__).resolve().parents[1] / ".githooks"


class ReferenceTransactionTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name).resolve() / "repository"
        self.root.mkdir()
        self.git("init", "-q", "-b", "main")
        self.commit("first")
        self.git("update-ref", "refs/remotes/origin/main", "HEAD")
        self.hooks = self.root.parent / "hooks"
        self.hooks.mkdir()
        (self.hooks / "reference-transaction").symlink_to(HOOKS / "reference-transaction")
        self.git("config", "core.hooksPath", str(self.hooks))

    def git(self, *args, cwd=None, ok=True):
        # A hook that runs these tests exports GIT_* variables that would redirect the commands to the real repository.
        env = {key: value for key, value in os.environ.items() if not key.startswith("GIT_")}
        done = subprocess.run(["git", "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false",
                               *args], cwd=cwd or self.root, env=env, capture_output=True, text=True, check=False)
        self.assertEqual(done.returncode == 0, ok, f"git {' '.join(args)}: {done.stdout}{done.stderr}")
        return done.stdout.strip() if ok else done.stderr

    def commit(self, message, *options, ok=True, cwd=None):
        return self.git("commit", "-q", "--allow-empty", "-m", message, *options, ok=ok, cwd=cwd)

    def test_commit_on_main_is_refused_and_keeps_the_changes(self):
        before = self.git("rev-parse", "main")
        (self.root / "note.md").write_text("kept", encoding="utf-8")
        self.git("add", "note.md")
        self.assertIn("main only follows origin/main", self.commit("direct", ok=False))
        self.assertIn("main only follows origin/main", self.commit("direct", "--no-verify", ok=False))
        self.assertEqual(self.git("rev-parse", "main"), before)
        self.assertEqual(self.git("diff", "--cached", "--name-only"), "note.md")
        self.git("switch", "-q", "-c", "fix/note")
        self.commit("on a branch")

    def test_merge_cherry_pick_and_reset_cannot_put_local_work_on_main(self):
        self.git("switch", "-q", "-c", "fix/work")
        (self.root / "work.txt").write_text("x", encoding="utf-8")
        self.git("add", "work.txt")
        self.commit("work")
        self.git("switch", "-q", "main")
        self.git("merge", "--no-ff", "-m", "merge", "fix/work", ok=False)
        self.git("reset", "-q", "--hard", "main")
        self.git("merge", "--ff-only", "fix/work", ok=False)
        self.git("reset", "-q", "--hard", "main")
        self.git("cherry-pick", "fix/work", ok=False)
        self.git("reset", "-q", "--hard", "main")
        self.git("branch", "-f", "unrelated", "fix/work")
        self.assertEqual(self.git("rev-parse", "main"), self.git("rev-parse", "origin/main"))

    def test_main_follows_origin_main(self):
        self.git("switch", "-q", "-c", "remote-side")
        self.commit("merged on GitHub")
        self.git("update-ref", "refs/remotes/origin/main", "HEAD")
        self.git("switch", "-q", "main")
        self.git("merge", "-q", "--ff-only", "origin/main")
        self.assertEqual(self.git("rev-parse", "main"), self.git("rev-parse", "remote-side"))

    def test_linked_worktree_on_another_branch_is_free_and_on_main_is_refused(self):
        other = self.root.parent / "other"
        self.git("switch", "-q", "-c", "fix/here")
        self.git("worktree", "add", "-q", str(other), "main")
        self.commit("free")
        self.assertIn("main only follows", self.commit("refused", cwd=other, ok=False))


if __name__ == "__main__":
    unittest.main()
