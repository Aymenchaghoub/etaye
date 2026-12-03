"""Unit tests for tools/staging_ingress.py."""

import io
import json
import unittest
from unittest.mock import patch

from staging_ingress import OPERATOR_RULE_NAMES, assert_staging_app, main, operator_rules


HOME = {"name": "demo-operator", "action": "Allow", "ipAddressRange": "192.0.2.10/32"}
UNIVERSITY = {"name": "operator-university", "action": "Allow", "ipAddressRange": "198.51.100.20/32"}
RUNNER = {"name": "ci-runner-42-1", "action": "Allow", "ipAddressRange": "203.0.113.30/32"}


class OperatorRulesTest(unittest.TestCase):
    def test_accepts_both_permanent_rules_and_sorts_deterministically(self):
        self.assertEqual(operator_rules([UNIVERSITY, HOME]), [HOME, UNIVERSITY])
        self.assertEqual(set(OPERATOR_RULE_NAMES), {"demo-operator", "operator-university"})

    def test_rejects_empty_missing_duplicate_or_unknown_rules(self):
        bad_sets = (
            [],
            [HOME],
            [UNIVERSITY],
            [HOME, HOME],
            [HOME, UNIVERSITY, {"name": "extra", "action": "Allow", "ipAddressRange": "203.0.113.40/32"}],
            [{"name": "other", "action": "Allow", "ipAddressRange": "192.0.2.10/32"}, UNIVERSITY],
            "not-a-list",
            [HOME, "not-a-dict"],
        )
        for rules in bad_sets:
            with self.subTest(rules=rules):
                with self.assertRaises(ValueError):
                    operator_rules(rules)

    def test_rejects_duplicate_ip_across_both_operator_rules(self):
        duplicate = {"name": "operator-university", "action": "Allow", "ipAddressRange": HOME["ipAddressRange"]}
        with self.assertRaisesRegex(ValueError, "distinct"):
            operator_rules([HOME, duplicate])

    def test_rejects_deny_wide_unspecified_or_malformed_ranges(self):
        bad_university = (
            {"name": "operator-university", "action": "Deny", "ipAddressRange": "198.51.100.20/32"},
            {"name": "operator-university", "action": "Allow", "ipAddressRange": "198.51.100.0/24"},
            {"name": "operator-university", "action": "Allow", "ipAddressRange": "0.0.0.0/0"},
            {"name": "operator-university", "action": "Allow", "ipAddressRange": "0.0.0.0/32"},
            {"name": "operator-university", "action": "Allow", "ipAddressRange": "198.51.100.20"},
            {"name": "operator-university", "action": "Allow", "ipAddressRange": "2001:db8::1/128"},
            {"name": "operator-university", "action": "Allow", "ipAddressRange": "invalid/32"},
        )
        for bad in bad_university:
            with self.subTest(bad=bad):
                with self.assertRaises(ValueError):
                    operator_rules([HOME, bad])

    def test_runner_rules_are_rejected_unless_explicitly_tolerated(self):
        with self.assertRaisesRegex(ValueError, "both permanent operator rules"):
            operator_rules([HOME, UNIVERSITY, RUNNER], allow_runner_rules=False)
        self.assertEqual(operator_rules([UNIVERSITY, RUNNER, HOME], allow_runner_rules=True), [HOME, UNIVERSITY])
        with self.assertRaisesRegex(ValueError, "both permanent operator rules"):
            operator_rules([HOME, RUNNER], allow_runner_rules=True)
        with self.assertRaisesRegex(ValueError, "both permanent operator rules"):
            operator_rules(
                [HOME, UNIVERSITY, RUNNER, {"name": "extra", "action": "Allow", "ipAddressRange": "203.0.113.99/32"}],
                allow_runner_rules=True,
            )


class MainCliTest(unittest.TestCase):
    def test_cli_outputs_sorted_compact_json_and_supports_runner_flag(self):
        payload = {"properties": {"configuration": {"ingress": {"ipSecurityRestrictions": [UNIVERSITY, RUNNER, HOME]}}}}
        with patch("sys.stdin", io.StringIO(json.dumps(payload))), patch("sys.stdout", new_callable=io.StringIO) as out:
            code = main(["--allow-runner-rules"])
        self.assertEqual(code, 0)
        self.assertEqual(json.loads(out.getvalue()), [HOME, UNIVERSITY])

    def test_cli_fails_closed_without_leaking_addresses_on_invalid_json_or_rules(self):
        for raw in ("{bad json 192.0.2.10/32", json.dumps({"properties": {"configuration": {"ingress": {"ipSecurityRestrictions": [HOME]}}}})):
            with self.subTest(raw=raw):
                with patch("sys.stdin", io.StringIO(raw)), patch("sys.stderr", new_callable=io.StringIO) as err:
                    code = main([])
                self.assertEqual(code, 1)
                self.assertNotIn("192.0.2.10", err.getvalue())
                self.assertTrue(err.getvalue().strip())

    def _valid_app(self):
        return {
            "name": "ca-etaye-demo",
            "location": "Belgium Central",
            "properties": {
                "workloadProfileName": "Consumption",
                "template": {"scale": {"minReplicas": 0, "maxReplicas": 1}},
                "configuration": {"ingress": {"allowInsecure": False, "ipSecurityRestrictions": [UNIVERSITY, HOME]}},
            },
        }

    def test_assert_staging_app_accepts_valid_document_and_cli_flag(self):
        app = self._valid_app()
        self.assertEqual(assert_staging_app(app), [HOME, UNIVERSITY])
        with patch("sys.stdin", io.StringIO(json.dumps(app))), patch("sys.stdout", new_callable=io.StringIO) as out:
            code = main(["--assert-app"])
        self.assertEqual(code, 0)
        self.assertEqual(json.loads(out.getvalue()), [HOME, UNIVERSITY])

    def test_assert_staging_app_rejects_app_or_ingress_drift_without_leaking_ips(self):
        bad_docs = []
        for mutator in (
            lambda d: "not-a-dict",
            lambda d: {**d, "name": "ca-other"},
            lambda d: {**d, "location": "West Europe"},
            lambda d: {**d, "properties": {**d["properties"], "workloadProfileName": "Dedicated"}},
            lambda d: {**d, "properties": {**d["properties"], "template": ["not-a-dict"]}},
            lambda d: {**d, "properties": {**d["properties"], "template": {"scale": {"minReplicas": 1, "maxReplicas": 1}}}},
            lambda d: {**d, "properties": {**d["properties"], "configuration": "not-a-dict"}},
            lambda d: {**d, "properties": {**d["properties"], "template": {"scale": {"minReplicas": 0, "maxReplicas": 2}}}},
            lambda d: {**d, "properties": {**d["properties"], "template": {"scale": {"minReplicas": False, "maxReplicas": True}}}},
            lambda d: {**d, "properties": {**d["properties"], "configuration": {"ingress": {"allowInsecure": True, "ipSecurityRestrictions": [HOME, UNIVERSITY]}}}},
            lambda d: {**d, "properties": {**d["properties"], "configuration": {"ingress": {"allowInsecure": False, "ipSecurityRestrictions": [HOME, UNIVERSITY, RUNNER]}}}},
            lambda d: {**d, "properties": {**d["properties"], "configuration": {"ingress": {"allowInsecure": False, "ipSecurityRestrictions": [HOME]}}}},
        ):
            bad_docs.append(mutator(self._valid_app()))
        for bad in bad_docs:
            with self.subTest(bad=bad):
                with patch("sys.stdin", io.StringIO(json.dumps(bad))), patch("sys.stderr", new_callable=io.StringIO) as err:
                    code = main(["--assert-app"])
                self.assertEqual(code, 1)
                self.assertNotIn("192.0.2.10", err.getvalue())
                self.assertNotIn("198.51.100.20", err.getvalue())
                self.assertTrue(err.getvalue().strip())


if __name__ == "__main__":
    unittest.main()
