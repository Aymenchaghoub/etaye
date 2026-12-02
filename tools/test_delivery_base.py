import json
import subprocess
import unittest
from unittest.mock import patch

import delivery_base as base

A, B, C, HEAD = "a" * 40, "b" * 40, "c" * 40, "d" * 40


def ancestors(*known):
    return lambda sha: sha in known


class SelectBaseTest(unittest.TestCase):
    def test_the_newest_evaluated_ancestor_is_the_base(self):
        runs = [{"headSha": A, "conclusion": "success"}, {"headSha": B, "conclusion": "failure"}]
        self.assertEqual(base.select_base(runs, ancestors(A, B)), (A, False))

    def test_a_cancelled_run_was_never_evaluated(self):
        runs = [{"headSha": A, "conclusion": "cancelled"}, {"headSha": B, "conclusion": "failure"}]
        self.assertEqual(base.select_base(runs, ancestors(A, B)), (B, False))

    def test_a_run_in_progress_or_skipped_is_not_a_base(self):
        runs = [{"headSha": A, "conclusion": ""}, {"headSha": B, "conclusion": "skipped"},
                {"headSha": C, "conclusion": "success"}]
        self.assertEqual(base.select_base(runs, ancestors(A, B, C)), (C, False))

    def test_a_newer_run_is_not_the_base_of_a_rerun_of_an_older_merge(self):
        # The rerun of B must not take C (a descendant) as its base: its diff would hide B's own changes.
        runs = [{"headSha": C, "conclusion": "success"}, {"headSha": A, "conclusion": "success"}]
        self.assertEqual(base.select_base(runs, ancestors(A)), (A, False))

    def test_no_run_at_all_means_the_default_base(self):
        self.assertEqual(base.select_base([], ancestors()), (None, False))

    def test_runs_without_an_eligible_ancestor_deliver_instead_of_falling_back_to_the_push(self):
        runs = [{"headSha": A, "conclusion": "cancelled"}, {"headSha": C, "conclusion": "success"}]
        self.assertEqual(base.select_base(runs, ancestors(A)), (None, True))

    def test_a_malformed_sha_is_never_returned_or_passed_to_git(self):
        seen = []
        for sha in ("--upload-pack=x", A[:7], A.upper(), None):
            self.assertEqual(base.select_base([{"headSha": sha, "conclusion": "success"}], lambda s: seen.append(s) or True),
                             (None, True))
        self.assertEqual(seen, [])


class AncestryTest(unittest.TestCase):
    def test_a_revision_is_not_its_own_ancestor(self):
        with patch("delivery_base.subprocess.run") as call:
            self.assertFalse(base._is_strict_ancestor(A, A))
        call.assert_not_called()

    def test_git_decides_for_other_revisions(self):
        with patch("delivery_base.subprocess.run", return_value=subprocess.CompletedProcess([], 0)) as call:
            self.assertTrue(base._is_strict_ancestor(A, B))
        self.assertIn("--end-of-options", call.call_args.args[0])
        with patch("delivery_base.subprocess.run", return_value=subprocess.CompletedProcess([], 1)):
            self.assertFalse(base._is_strict_ancestor(A, B))


class MainTest(unittest.TestCase):
    def run_main(self, listing, ancestor=True, head=HEAD):
        def output(command, **_):
            if command[:2] == ["git", "rev-parse"]:
                return head + "\n"
            if isinstance(listing, Exception):
                raise listing
            return listing
        with patch("delivery_base.subprocess.check_output", side_effect=output) as call, \
                patch("delivery_base._is_strict_ancestor", return_value=ancestor), \
                patch("builtins.print") as shown:
            return base.main(), shown, call

    def test_the_command_asks_for_pushes_to_main_of_the_delivery_workflow(self):
        status, shown, call = self.run_main(json.dumps([{"headSha": B, "conclusion": "failure"}]))
        self.assertEqual(status, 0)
        command = next(c.args[0] for c in call.call_args_list if c.args[0][0] == "gh")
        for expected in ("deliver-staging.yml", "main", "push"):
            self.assertIn(expected, command)
        shown.assert_called_once_with(B)

    def test_nothing_is_printed_for_the_first_delivery(self):
        status, shown, _ = self.run_main("[]")
        self.assertEqual(status, 0)
        shown.assert_not_called()

    def test_a_failed_lookup_delivers(self):
        for failure in (subprocess.CalledProcessError(1, "gh"), OSError("no gh"), subprocess.TimeoutExpired("gh", 60)):
            with self.subTest(failure=type(failure).__name__):
                self.assertEqual(self.run_main(failure)[0], base.DELIVER_ALL)

    def test_an_unexpected_listing_delivers(self):
        for listing in ("not json", "{}", json.dumps({"headSha": B})):
            with self.subTest(listing=listing):
                self.assertEqual(self.run_main(listing)[0], base.DELIVER_ALL)

    def test_runs_without_an_eligible_ancestor_deliver(self):
        status, shown, _ = self.run_main(json.dumps([{"headSha": B, "conclusion": "success"}]), ancestor=False)
        self.assertEqual(status, base.DELIVER_ALL)
        shown.assert_called_once()

    def test_an_ancestry_check_that_fails_delivers(self):
        for failure in (subprocess.TimeoutExpired("git", 10), OSError("no git")):
            with self.subTest(failure=type(failure).__name__), patch("delivery_base._is_strict_ancestor", side_effect=failure), \
                    patch("delivery_base.subprocess.check_output", side_effect=lambda c, **_: HEAD + "\n" if c[0] == "git"
                          else json.dumps([{"headSha": B, "conclusion": "success"}])):
                self.assertEqual(base.main(), base.DELIVER_ALL)

    def test_a_malformed_head_delivers(self):
        self.assertEqual(self.run_main("[]", head="not-a-sha")[0], base.DELIVER_ALL)


if __name__ == "__main__":
    unittest.main()
