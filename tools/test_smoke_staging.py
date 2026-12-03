"""The smoke script of story 11.5 against stand-ins for `az` and `curl`: the lifecycle of the runner address rule and every check."""

import json
import os
import stat
import subprocess
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "tools" / "smoke_staging.sh"
FQDN = "ca-etaye-demo--git-abcdef012345-77-1.jollysky-cdc941d1.belgiumcentral.azurecontainerapps.io"
REVISION = "ca-etaye-demo--git-abcdef012345-77-1"
GUID = "11111111-1111-1111-1111-111111111111"
OPERATOR = {"name": "demo-operator", "ipAddressRange": "203.0.113.7/32", "action": "Allow"}
UNIVERSITY = {"name": "operator-university", "ipAddressRange": "198.51.100.8/32", "action": "Allow"}
OPERATORS = [OPERATOR, UNIVERSITY]
LEFTOVER = {"name": "ci-runner-999-1", "ipAddressRange": "198.51.100.9/32", "action": "Allow"}

# The state of the app lives in a file: `az rest patch` merges its body into it, `curl` answers from it like the ingress would.
FAKE_AZ = r"""#!/usr/bin/env bash
method=$3; url=""; body=""
while [ $# -gt 0 ]; do case "$1" in --url) url=$2 ;; --body) body=$2 ;; esac; shift; done
case "$body" in @*) echo "$body" >> "$AZ_LOG.bodyargs"; body=$(cat "${body#@}") ;; "") ;; *) echo "INLINE $body" >> "$AZ_LOG.bodyargs" ;; esac
echo "$method ${url%%\?*}" >> "$AZ_LOG"
case "$method:$url" in
  get:*/revisions/*) cat "$REVISION_JSON" ;;
  get:*) cat "$APP_JSON" ;;
  patch:*)
    # Azure refuses a change while the revision it has just created is still provisioning: the first N patches fail, then it works.
    count=$(cat "$AZ_LOG.patches" 2>/dev/null || echo 0)
    if [ "$PATCH_FAILS_TIMES" -gt "$count" ] && jq -e '[.properties.configuration.ingress.ipSecurityRestrictions[]? | select(.name | startswith("ci-runner-"))] | length > 0' "$APP_JSON" >/dev/null; then
      echo $((count + 1)) > "$AZ_LOG.patches"; echo "ERROR: Conflict ContainerAppOperationInProgress" >&2; exit 1
    fi
    if [ "${PATCH_FAILS_WHEN_LABEL_PRESENT:-0}" = 1 ] && jq -e '[.properties.configuration.ingress.traffic[]? | select(.label == "candidate")] | length > 0' "$APP_JSON" >/dev/null; then
      echo "boom" >&2; exit 1
    fi
    if [ "$PATCH_FAILS_WHEN_RULE_PRESENT" = 1 ] && jq -e '[.properties.configuration.ingress.ipSecurityRestrictions[]? | select(.name | startswith("ci-runner-"))] | length > 0' "$APP_JSON" >/dev/null; then
      echo "boom" >&2; exit 1
    fi
    if [ "${PATCH_DROPS_UNIVERSITY:-0}" = 1 ]; then
      jq -c --argjson body "$body" '(. * $body) | .properties.configuration.ingress.ipSecurityRestrictions |= [.[] | select(.name != "operator-university")]' "$APP_JSON" > "$APP_JSON.new" && mv "$APP_JSON.new" "$APP_JSON"
      exit 0
    fi
    jq -c --argjson body "$body" '. * $body' "$APP_JSON" > "$APP_JSON.new" && mv "$APP_JSON.new" "$APP_JSON" ;;
esac
exit 0
"""
FAKE_CURL = r"""#!/usr/bin/env bash
case "$*" in
  *api.ipify.org*) [ "$IP_FAILS" = 1 ] && exit 22; printf '%s' "$FAKE_IP"; exit 0 ;;
esac
allowed=$(jq -r '[.properties.configuration.ingress.ipSecurityRestrictions[]? | select(.name | startswith("ci-runner-"))] | length' "$APP_JSON")
case "$*" in
  *---candidate.*)
    if jq -e '[.properties.configuration.ingress.traffic[]? | select(.label == "candidate")] | length > 0' "$APP_JSON" >/dev/null; then
      if [ "$allowed" = 0 ]; then printf '%s' "${LABEL_BEFORE:-403}"; else printf '%s' "${LABEL_STATUS:-200}"; fi
    else printf 000; fi
    exit 0 ;;
esac
if [ "$allowed" = 0 ]; then printf '%s' "$EDGE_BEFORE"; exit 0; fi
printf '%s' "$EDGE_AFTER"
"""


PIN = {"revisionName": "ca-etaye-demo--serving", "weight": 100, "latestRevision": False}
AUTH_STUB = """#!/usr/bin/env bash
echo "$1" > "$AUTH_LOG"
[ -n "$ETAYE_SMOKE_USER" ] && [ -n "$ETAYE_SMOKE_PASSWORD" ] || exit 2
if [ "${AUTH_RESULT:-pass}" = pass ]; then
  echo '{"authenticated":"passed","checks":[{"name":"sign-in-succeeds","passed":true}]}' > "$2"; exit 0
fi
echo '{"authenticated":"failed","checks":[{"name":"sign-in-succeeds","passed":false}]}' > "$2"; exit 1
"""
LAST = {}


def app(rules, traffic=None):
    ingress = {"ipSecurityRestrictions": rules}
    if traffic is not None:
        ingress["traffic"] = traffic
    return {"properties": {"configuration": {"ingress": ingress}}}


def run(rules=None, health="Healthy", args=None, traffic=None, **scenario):
    with tempfile.TemporaryDirectory() as directory:
        directory = Path(directory)
        for name, body in (("curl", FAKE_CURL), ("az", FAKE_AZ)):
            path = directory / "bin" / name
            path.parent.mkdir(exist_ok=True)
            path.write_text(body, encoding="utf-8")
            path.chmod(path.stat().st_mode | stat.S_IXUSR)
        (directory / "app.json").write_text(json.dumps(app(OPERATORS if rules is None else rules, traffic)), encoding="utf-8")
        (directory / "auth-stub.sh").write_text(AUTH_STUB, encoding="utf-8")
        (directory / "revision.json").write_text(json.dumps({"properties": {"healthState": health}}), encoding="utf-8")
        env = {
            "PATH": f"{directory / 'bin'}:{os.environ['PATH']}", "HOME": str(directory), "RUNNER_TEMP": str(directory),
            "AZURE_SUBSCRIPTION_ID": GUID, "GITHUB_RUN_ID": "77", "GITHUB_RUN_ATTEMPT": "1",
            "APP_JSON": str(directory / "app.json"), "REVISION_JSON": str(directory / "revision.json"),
            "AZ_LOG": str(directory / "az.log"), "FAKE_IP": "192.0.2.55", "IP_FAILS": "0", "PATCH_FAILS_WHEN_RULE_PRESENT": "0",
            "EDGE_BEFORE": "403", "EDGE_AFTER": "421", "PATCH_FAILS_TIMES": "0",
            "ETAYE_SMOKE_REMOVE_ATTEMPTS": "2", "ETAYE_SMOKE_REMOVE_SECONDS": "0",
            "ETAYE_SMOKE_POLL_ATTEMPTS": "2", "ETAYE_SMOKE_POLL_SECONDS": "0",
            "ETAYE_SMOKE_AUTH_COMMAND": f"bash {directory / 'auth-stub.sh'}", "AUTH_LOG": str(directory / "auth.log"),
        }
        env.update(scenario)
        result = subprocess.run(["bash", str(SCRIPT), *(args if args is not None else [FQDN, REVISION])], env=env, capture_output=True, text=True, check=False)
        evidence = directory / "smoke-evidence.json"
        final = json.loads((directory / "app.json").read_text(encoding="utf-8"))
        names = [rule["name"] for rule in final["properties"]["configuration"]["ingress"]["ipSecurityRestrictions"]]
        bodyargs = directory / "az.log.bodyargs"
        LAST.update(bodyargs=bodyargs.read_text(encoding="utf-8").splitlines() if bodyargs.exists() else [],
                    leftover=[path.name for path in directory.glob("smoke-body.*")], app=final, calls=(directory / "az.log").read_text(encoding="utf-8") if (directory / "az.log").exists() else "",
                    auth=(directory / "auth.log").read_text(encoding="utf-8").strip() if (directory / "auth.log").exists() else None)
        return result, (json.loads(evidence.read_text(encoding="utf-8")) if evidence.exists() else None), names


class SmokePassTest(unittest.TestCase):
    def test_a_candidate_that_refuses_then_answers_with_its_host_guard_passes(self):
        result, evidence, names = run()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(evidence["mode"], "passed")
        self.assertEqual([check["name"] for check in evidence["checks"]],
                         ["forgotten-rules-cleared", "refuses-the-runner-before-allow", "edge-host-guard-answers", "revision-not-unhealthy"])
        self.assertTrue(all(check["passed"] for check in evidence["checks"]))
        self.assertEqual(evidence["authenticated"], "skipped")

    def test_the_rule_is_added_for_the_checks_and_removed_at_the_end(self):
        _, evidence, names = run()
        self.assertEqual(names, ["demo-operator", "operator-university"])
        self.assertEqual((evidence["runnerRule"]["added"], evidence["runnerRule"]["removed"]), (True, True))
        self.assertEqual(evidence["runnerRule"]["name"], "ci-runner-77-1")

    def test_the_operator_rules_are_never_touched_and_unexpected_rules_fail(self):
        result, evidence, names = run(rules=[OPERATOR, UNIVERSITY, {"name": "other", "ipAddressRange": "10.0.0.1/32", "action": "Allow"}])
        self.assertEqual(result.returncode, 1)
        self.assertFalse(evidence["runnerRule"]["added"])
        self.assertEqual(names, ["demo-operator", "operator-university", "other"])

    def test_a_missing_permanent_operator_rule_stops_before_any_change(self):
        for rules in ([OPERATOR], [UNIVERSITY], []):
            with self.subTest(rules=rules):
                result, evidence, names = run(rules=rules)
                self.assertEqual(result.returncode, 1)
                self.assertFalse(evidence["runnerRule"]["added"])
                self.assertEqual(names, [rule["name"] for rule in rules])

    def test_the_evidence_holds_no_address(self):
        _, evidence, _ = run()
        text = json.dumps(evidence)
        for address in ("192.0.2.55", "203.0.113.7", "198.51.100.8"):
            self.assertNotIn(address, text)


class SmokeFailureTest(unittest.TestCase):
    def assert_clean(self, names):
        self.assertEqual(names, ["demo-operator", "operator-university"], "the runner rule must always be gone")

    def test_a_candidate_that_does_not_refuse_the_runner_fails_before_any_rule_is_added(self):
        result, evidence, names = run(EDGE_BEFORE="401")
        self.assertEqual(result.returncode, 1)
        self.assertFalse(evidence["runnerRule"]["added"])
        self.assertEqual(evidence["mode"], "failed")
        self.assert_clean(names)

    def test_an_edge_that_does_not_answer_with_its_host_guard_fails_and_removes_the_rule(self):
        for answer in ("200", "401", "502"):
            with self.subTest(answer=answer):
                result, evidence, names = run(EDGE_AFTER=answer)
                self.assertEqual(result.returncode, 1)
                self.assertEqual(evidence["checks"][-1], {"name": "edge-host-guard-answers", "passed": False})
                self.assertTrue(evidence["runnerRule"]["removed"])
                self.assert_clean(names)

    def test_an_unhealthy_revision_fails_and_removes_the_rule(self):
        result, evidence, names = run(health="Unhealthy")
        self.assertEqual(result.returncode, 1)
        self.assertEqual(evidence["checks"][-1], {"name": "revision-not-unhealthy", "passed": False})
        self.assert_clean(names)

    def test_a_rule_that_never_takes_effect_fails_and_removes_the_rule(self):
        # The ingress keeps refusing after the address was added: the checks never see the edge.
        result, _, names = run(EDGE_AFTER="403")
        self.assertEqual(result.returncode, 1)
        self.assert_clean(names)

    def test_an_address_that_cannot_be_read_stops_before_any_change(self):
        result, evidence, names = run(IP_FAILS="1")
        self.assertEqual(result.returncode, 1)
        self.assertFalse(evidence["runnerRule"]["added"])
        self.assert_clean(names)

    def test_a_removal_refused_while_azure_is_provisioning_is_retried_until_it_works(self):
        result, evidence, names = run(PATCH_FAILS_TIMES="1", ETAYE_SMOKE_REMOVE_ATTEMPTS="3")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIs(evidence["runnerRule"]["removed"], True)
        self.assert_clean(names)

    def test_a_removal_that_fails_is_reported_and_fails_the_run(self):
        result, evidence, _ = run(PATCH_FAILS_WHEN_RULE_PRESENT="1")
        self.assertEqual(result.returncode, 1)
        self.assertIs(evidence["runnerRule"]["removed"], False)
        self.assertIn("next run clears it first", result.stderr)

    def test_a_missing_permanent_operator_rule_after_smoke_fails_cleanup(self):
        result, evidence, names = run(PATCH_DROPS_UNIVERSITY="1")
        self.assertEqual(result.returncode, 1)
        self.assertIs(evidence["runnerRule"]["removed"], True)
        self.assertIs(evidence["operatorRulesPreserved"], False)
        self.assertEqual(names, ["demo-operator"])
        self.assertIn("permanent operator rules changed", result.stderr)


class LeftoverRuleTest(unittest.TestCase):
    def test_a_rule_left_by_a_killed_run_is_cleared_before_the_checks(self):
        result, evidence, names = run(rules=[OPERATOR, UNIVERSITY, LEFTOVER])
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(names, ["demo-operator", "operator-university"])
        self.assertEqual(evidence["checks"][0], {"name": "forgotten-rules-cleared", "passed": True})

    def test_the_leftover_is_gone_even_when_the_checks_fail(self):
        result, _, names = run(rules=[OPERATOR, UNIVERSITY, LEFTOVER], EDGE_AFTER="200")
        self.assertEqual(result.returncode, 1)
        self.assertEqual(names, ["demo-operator", "operator-university"])


class InputTest(unittest.TestCase):
    def test_a_candidate_address_or_revision_of_another_shape_is_refused(self):
        for args in (["evil.example.com", REVISION], [FQDN, "other-app--x"], [FQDN], [], ["a b.azurecontainerapps.io", REVISION]):
            with self.subTest(args=args):
                result, _, _ = run(args=args)
                self.assertNotEqual(result.returncode, 0)


class StaticGuardTest(unittest.TestCase):
    TEXT = SCRIPT.read_text(encoding="utf-8")
    CODE = "\n".join(line for line in TEXT.splitlines() if not line.lstrip().startswith("#"))

    def test_the_rule_is_removed_by_an_exit_trap_registered_before_it_is_added(self):
        self.assertIn("trap cleanup EXIT", self.CODE)
        self.assertLess(self.CODE.index("trap cleanup EXIT"), self.CODE.index("rule_added=true"))

    def test_the_address_of_the_runner_is_never_printed(self):
        for number, line in enumerate(self.CODE.splitlines(), 1):
            self.assertNotRegex(line, r"\b(echo|printf)\b[^;|&]*\$\{?address\b", f"line {number} prints the address")

    def test_only_ci_runner_rules_are_ever_removed(self):
        self.assertIn('select((.name // "") | test("^ci-runner-") | not)', self.CODE)
        self.assertNotIn('test("^ci-runner-") | not)]', self.CODE.replace('select((.name // "") | test("^ci-runner-") | not)', ""))




ACCOUNT = {"ETAYE_SMOKE_USER": "synthetic.user@example.test", "ETAYE_SMOKE_PASSWORD": "stand-in-password-value"}
LABEL_HOST = "ca-etaye-demo---candidate.jollysky-cdc941d1.belgiumcentral.azurecontainerapps.io"


class SmokeAuthenticatedTest(unittest.TestCase):
    def labels(self):
        traffic = LAST["app"]["properties"]["configuration"]["ingress"].get("traffic", [])
        return [entry for entry in traffic if entry.get("label")]

    def traffic(self):
        return LAST["app"]["properties"]["configuration"]["ingress"].get("traffic", [])

    def test_with_the_account_the_candidate_is_checked_through_its_label_and_the_label_is_removed(self):
        result, evidence, names = run(traffic=[PIN], **ACCOUNT)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(evidence["authenticated"], "passed")
        self.assertEqual([check["name"] for check in evidence["checks"]][-2:], ["candidate-label-reachable", "sign-in-succeeds"])
        self.assertEqual(LAST["auth"], f"https://{LABEL_HOST}")
        self.assertEqual((evidence["candidateLabel"]["added"], evidence["candidateLabel"]["removed"]), (True, True))
        self.assertEqual(self.traffic(), [PIN], "the traffic is exactly as before the checks")
        self.assertEqual(names, ["demo-operator", "operator-university"])

    def test_the_label_is_set_before_the_runner_is_allowed_with_no_traffic_on_the_candidate(self):
        result, evidence, _ = run(traffic=[PIN], **ACCOUNT)
        self.assertEqual(result.returncode, 0, result.stderr)
        names = [check["name"] for check in evidence["checks"]]
        self.assertLess(names.index("label-refuses-the-runner-before-allow"), names.index("refuses-the-runner-before-allow") + 1)
        self.assertEqual(names[:3], ["forgotten-rules-cleared", "label-refuses-the-runner-before-allow", "refuses-the-runner-before-allow"])

    def test_a_label_address_that_does_not_refuse_the_runner_ends_the_run_before_any_rule_or_credential(self):
        for status in ("200", "401", "421", "000"):
            result, evidence, names = run(traffic=[PIN], LABEL_BEFORE=status, **ACCOUNT)
            self.assertEqual(result.returncode, 1, status)
            self.assertEqual(evidence["checks"][-1]["name"], "label-refuses-the-runner-before-allow")
            self.assertFalse(evidence["checks"][-1]["passed"])
            self.assertFalse(evidence["runnerRule"]["added"], "no address rule is ever added after that failure")
            self.assertEqual(self.labels(), [], "the label is removed again")
            self.assertEqual(self.traffic(), [PIN])
            self.assertIsNone(LAST["auth"])

    def test_the_patch_bodies_go_through_a_private_file_not_the_command_line(self):
        run(traffic=[PIN], **ACCOUNT)
        args = LAST["bodyargs"]
        self.assertTrue(args)
        self.assertTrue(all(line.startswith("@") for line in args), args)
        self.assertEqual(LAST["leftover"], [], "the body files are removed")

    def test_the_rule_and_the_label_are_removed_by_one_change(self):
        run(traffic=[PIN], **ACCOUNT)
        patches = [line for line in LAST["calls"].splitlines() if line.startswith("patch ")]
        self.assertEqual(len(patches), 3, "the label, the rule, then one change for both")

    def test_another_weightless_entry_is_not_deleted_by_the_label_clean_up(self):
        preview = {"revisionName": "ca-etaye-demo--preview", "weight": 0, "label": "preview"}
        run(traffic=[PIN, preview], **ACCOUNT)
        self.assertEqual(self.traffic(), [PIN, preview])

    def test_without_the_account_the_label_is_never_set_and_the_checks_are_skipped(self):
        result, evidence, _ = run(traffic=[PIN])
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(evidence["authenticated"], "skipped")
        self.assertFalse(evidence["candidateLabel"]["added"])
        self.assertIsNone(LAST["auth"])
        self.assertEqual(self.traffic(), [PIN])

    def test_a_half_configured_account_fails_before_anything_changes(self):
        for partial in ({"ETAYE_SMOKE_USER": "synthetic.user@example.test"}, {"ETAYE_SMOKE_PASSWORD": "stand-in-password-value"}):
            result, evidence, _ = run(traffic=[PIN], **partial)
            self.assertEqual(result.returncode, 1)
            self.assertIn("half configured", result.stderr)
            self.assertNotIn("patch", LAST["calls"])

    def test_failing_authenticated_checks_fail_the_smoke_and_still_remove_the_label_and_the_rule(self):
        result, evidence, names = run(traffic=[PIN], AUTH_RESULT="fail", **ACCOUNT)
        self.assertEqual(result.returncode, 1)
        self.assertEqual(evidence["authenticated"], "failed")
        self.assertEqual(evidence["mode"], "failed")
        self.assertEqual(self.labels(), [])
        self.assertEqual(self.traffic(), [PIN])
        self.assertEqual(names, ["demo-operator", "operator-university"])

    def test_a_label_address_that_never_answers_fails_and_removes_the_label(self):
        for status in ("000", "404", "421"):
            result, evidence, names = run(traffic=[PIN], LABEL_STATUS=status, **ACCOUNT)
            self.assertEqual(result.returncode, 1, status)
            self.assertFalse(evidence["checks"][-1]["passed"])
            self.assertEqual(evidence["checks"][-1]["name"], "candidate-label-reachable")
            self.assertEqual(self.labels(), [], status)
            self.assertEqual(names, ["demo-operator", "operator-university"], status)
            self.assertIsNone(LAST["auth"], "no credentials are sent to an address that did not answer")

    def test_a_label_left_by_a_killed_run_is_cleared_first_even_without_the_account(self):
        left = {"revisionName": "ca-etaye-demo--old-candidate", "weight": 0, "label": "candidate"}
        result, _, _ = run(traffic=[PIN, left])
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.traffic(), [PIN])

    def test_a_label_on_the_serving_revision_is_stripped_but_its_entry_kept(self):
        labelled = dict(PIN, label="candidate")
        run(traffic=[labelled])
        self.assertEqual(self.traffic(), [PIN])

    def test_a_label_that_cannot_be_removed_is_reported_and_fails_the_run(self):
        result, evidence, _ = run(traffic=[PIN], PATCH_FAILS_WHEN_LABEL_PRESENT="1", **ACCOUNT)
        self.assertEqual(result.returncode, 1)
        self.assertFalse(evidence["candidateLabel"]["removed"])
        self.assertIn("could not be removed", result.stderr)

    def test_the_account_never_appears_in_the_output_or_the_evidence(self):
        result, evidence, _ = run(traffic=[PIN], AUTH_RESULT="fail", **ACCOUNT)
        text = result.stdout + result.stderr + json.dumps(evidence)
        for value in ACCOUNT.values():
            self.assertNotIn(value, text)


if __name__ == "__main__":
    unittest.main()
