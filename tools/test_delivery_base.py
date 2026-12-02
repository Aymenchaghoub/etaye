import json
import unittest
from unittest.mock import patch

import delivery_base as base

A, B, C = "a" * 40, "b" * 40, "c" * 40


class SelectBaseTest(unittest.TestCase):
    def test_the_newest_evaluated_run_is_the_base(self):
        runs = [{"headSha": A, "conclusion": "success"}, {"headSha": B, "conclusion": "failure"}]
        self.assertEqual(base.select_base(runs), A)

    def test_a_cancelled_run_was_never_evaluated(self):
        runs = [{"headSha": A, "conclusion": "cancelled"}, {"headSha": B, "conclusion": "failure"}]
        self.assertEqual(base.select_base(runs), B)

    def test_a_run_in_progress_or_skipped_is_not_a_base(self):
        runs = [{"headSha": A, "conclusion": ""}, {"headSha": B, "conclusion": "skipped"},
                {"headSha": C, "conclusion": "success"}]
        self.assertEqual(base.select_base(runs), C)

    def test_no_run_at_all_means_the_default_base(self):
        self.assertIsNone(base.select_base([]))

    def test_runs_without_an_evaluated_one_fail_closed_instead_of_falling_back_to_the_push(self):
        self.assertEqual(base.select_base([{"headSha": A, "conclusion": "cancelled"}]), base.UNEVALUATED)
        # No git revision can have this name, so the classifier cannot diff and delivers.
        self.assertFalse(base.SHA.fullmatch(base.UNEVALUATED))

    def test_a_malformed_sha_is_never_returned(self):
        for sha in ("--upload-pack=x", A[:7], A.upper(), None):
            self.assertEqual(base.select_base([{"headSha": sha, "conclusion": "success"}]), base.UNEVALUATED)

    def test_the_command_asks_for_pushes_to_main_of_the_delivery_workflow(self):
        listing = json.dumps([{"headSha": B, "conclusion": "failure"}])
        with patch("delivery_base.subprocess.check_output", return_value=listing) as call, \
                patch("builtins.print") as shown:
            self.assertEqual(base.main(), 0)
        command = call.call_args.args[0]
        for expected in ("deliver-staging.yml", "main", "push"):
            self.assertIn(expected, command)
        shown.assert_called_once_with(B)

    def test_nothing_is_printed_without_a_base(self):
        with patch("delivery_base.subprocess.check_output", return_value="[]"), patch("builtins.print") as shown:
            base.main()
        shown.assert_not_called()


if __name__ == "__main__":
    unittest.main()
