"""The identity proof script against stand-ins for `az` and `curl`: every outcome it must refuse or accept."""

import json
import os
import stat
import subprocess
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "tools" / "verify_staging_identity.sh"
STAGING = "abcdef01-1111-1111-1111-11111111abcd"  # hexadecimal letters, so that the case-insensitive test is real
DEMO = "22222222-2222-2222-2222-222222222222"
TENANT = "33333333-3333-3333-3333-333333333333"
SUBSCRIPTION = "44444444-4444-4444-4444-444444444444"
REFUSAL = "AADSTS700213: No matching federated identity record found for presented assertion subject"
APPROVED = [
    "Microsoft.App/containerApps/read",
    "Microsoft.App/containerApps/revisions/read",
    "Microsoft.App/containerApps/write",
]

# `curl` returns a token; `az` answers from the scenario in the environment: a sign-in per client identifier, the
# permissions document, and whether the resource group can be read.
FAKE_CURL = """#!/usr/bin/env bash
[ "$CURL_FAILS" = 1 ] && { echo "curl: (22) 403" >&2; exit 22; }
echo "{\\"value\\":\\"$OIDC_TOKEN\\"}"
"""
FAKE_AZ = r"""#!/usr/bin/env bash
case "$1 $2" in
  "login --service-principal")
    client=$4
    behavior=$STAGING_LOGIN
    [ "$client" = "$DEMO_CLIENT_ID" ] && behavior=$DEMO_LOGIN
    if [ "$behavior" = refused ]; then echo "$REFUSAL" >&2; exit 1; fi
    if [ "$behavior" = broken ]; then echo "AADSTS90002: tenant not found" >&2; exit 1; fi
    exit 0 ;;
  "rest --method")
    url=""
    while [ $# -gt 0 ]; do [ "$1" = --url ] && url=$2; shift; done
    case "$url" in
      *page2*) printf '%s' "$PERMISSIONS_2" ;;
      */Microsoft.Authorization/permissions*) printf '%s' "$PERMISSIONS" ;;
      */containerApps/ca-etaye-demo\?*) echo '{}' ;;
      */resourceGroups/rg-etaye-demo\?*)
        if [ "$RESOURCE_GROUP" = denied ]; then echo "AuthorizationFailed: no access" >&2; exit 1; fi
        if [ "$RESOURCE_GROUP" = broken ]; then echo "ResourceNotFound" >&2; exit 1; fi ;;
    esac
    exit 0 ;;
esac
exit 0
"""


NEXT_PAGE = "https://management.azure.com/x/providers/Microsoft.Authorization/permissions?api-version=2022-04-01&page2=1"


def permissions(actions=None, not_actions=None, data_actions=None, next_link=None):
    document = {"value": [{"actions": APPROVED if actions is None else actions, "notActions": not_actions or [],
                           "dataActions": data_actions or [], "notDataActions": []}]}
    if next_link:
        document["nextLink"] = next_link
    return json.dumps(document)


def run(mode, **scenario):
    with tempfile.TemporaryDirectory() as directory:
        for name, body in (("curl", FAKE_CURL), ("az", FAKE_AZ)):
            path = Path(directory, name)
            path.write_text(body, encoding="utf-8")
            path.chmod(path.stat().st_mode | stat.S_IXUSR)
        env = {
            "PATH": f"{directory}:{os.environ['PATH']}", "HOME": directory,
            "ACTIONS_ID_TOKEN_REQUEST_TOKEN": "request", "ACTIONS_ID_TOKEN_REQUEST_URL": "https://token.invalid/?x=1",
            "AZURE_CLIENT_ID": STAGING, "AZURE_TENANT_ID": TENANT, "AZURE_SUBSCRIPTION_ID": SUBSCRIPTION,
            "DEMO_CLIENT_ID": DEMO, "REFUSAL": REFUSAL, "PERMISSIONS": permissions(),
            "STAGING_LOGIN": "ok", "DEMO_LOGIN": "refused", "RESOURCE_GROUP": "denied", "CURL_FAILS": "0", "OIDC_TOKEN": "token",
            "INPUT_CLIENT_ID": STAGING, "INPUT_TENANT_ID": TENANT, "PERMISSIONS_2": "{}",
        }
        env.update(scenario)
        return subprocess.run(["bash", str(SCRIPT), mode], env=env, capture_output=True, text=True, check=False)


class RefusedModeTest(unittest.TestCase):
    def test_a_refused_sign_in_passes(self):
        self.assertEqual(run("refused", STAGING_LOGIN="refused").returncode, 0)

    def test_a_sign_in_that_succeeds_fails(self):
        result = run("refused", STAGING_LOGIN="ok")
        self.assertEqual(result.returncode, 1)
        self.assertIn("must have been refused", result.stderr)

    def test_a_sign_in_that_fails_for_another_reason_fails(self):
        result = run("refused", STAGING_LOGIN="broken")
        self.assertEqual(result.returncode, 1)
        self.assertIn("not because no federated credential matches", result.stderr)

    def test_a_refusal_names_the_client_and_the_subject_it_was_refused_for(self):
        result = run("refused", STAGING_LOGIN="refused")
        self.assertIn(STAGING, result.stdout)
        self.assertIn("AADSTS700213", result.stdout)

    def test_a_missing_or_empty_job_token_stops_the_proof_instead_of_counting_as_a_refusal(self):
        failed = run("refused", STAGING_LOGIN="refused", CURL_FAILS="1")
        self.assertEqual(failed.returncode, 1)
        self.assertIn("no OIDC token", failed.stderr)
        empty = run("refused", STAGING_LOGIN="refused", OIDC_TOKEN="")
        self.assertEqual(empty.returncode, 1)
        self.assertIn("empty", empty.stderr)

    def test_an_identifier_that_is_not_a_guid_is_rejected(self):
        self.assertNotEqual(run("refused", AZURE_CLIENT_ID="not-a-guid").returncode, 0)

    def test_an_unknown_mode_is_rejected_with_a_message(self):
        result = run("negative")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("unknown mode", result.stderr)


class PositiveModeTest(unittest.TestCase):
    def test_the_approved_identity_passes_every_step(self):
        result = run("positive")
        self.assertEqual(result.returncode, 0, result.stderr)
        for expected in ("demo identity refused", "signed in", "exactly the approved actions",
                         "can be read", "cannot be read"):
            self.assertIn(expected, result.stdout)

    def test_the_demo_identity_signing_in_fails(self):
        self.assertEqual(run("positive", DEMO_LOGIN="ok").returncode, 1)

    def test_the_staging_identity_failing_to_sign_in_fails(self):
        self.assertEqual(run("positive", STAGING_LOGIN="refused").returncode, 1)

    def test_a_missing_action_fails(self):
        self.assertEqual(run("positive", PERMISSIONS=permissions(APPROVED[:2])).returncode, 1)

    def test_an_extra_action_fails(self):
        extra = APPROVED + ["Microsoft.App/containerApps/delete"]
        self.assertEqual(run("positive", PERMISSIONS=permissions(extra)).returncode, 1)

    def test_a_permissions_document_without_the_optional_keys_still_passes(self):
        bare = json.dumps({"value": [{"actions": APPROVED}]})
        self.assertEqual(run("positive", PERMISSIONS=bare).returncode, 0)

    def test_a_not_data_action_fails(self):
        document = json.dumps({"value": [{"actions": APPROVED, "notDataActions": ["Microsoft.App/z"]}]})
        self.assertEqual(run("positive", PERMISSIONS=document).returncode, 1)

    def test_an_exclusion_or_a_data_action_fails(self):
        self.assertEqual(run("positive", PERMISSIONS=permissions(not_actions=["Microsoft.App/x"])).returncode, 1)
        self.assertEqual(run("positive", PERMISSIONS=permissions(data_actions=["Microsoft.App/y"])).returncode, 1)

    def test_a_readable_resource_group_fails(self):
        result = run("positive", RESOURCE_GROUP="open")
        self.assertEqual(result.returncode, 1)
        self.assertIn("wider than the app", result.stderr)

    def test_a_resource_group_read_that_fails_for_another_reason_fails(self):
        self.assertEqual(run("positive", RESOURCE_GROUP="broken").returncode, 1)

    def test_identifiers_given_at_dispatch_must_be_the_ones_of_the_environment(self):
        for scenario in ({"INPUT_CLIENT_ID": DEMO}, {"INPUT_TENANT_ID": SUBSCRIPTION}):
            with self.subTest(scenario=list(scenario)):
                result = run("positive", **scenario)
                self.assertEqual(result.returncode, 1)
                self.assertIn("not the one of the environment", result.stderr)
        # The comparison ignores case, since GUIDs are written both ways.
        self.assertNotEqual(STAGING, STAGING.upper())
        self.assertEqual(run("positive", INPUT_CLIENT_ID=STAGING.upper()).returncode, 0)

    def test_every_page_of_the_permissions_list_is_read(self):
        first = permissions(APPROVED[:2], next_link=NEXT_PAGE)
        complete = run("positive", PERMISSIONS=first, PERMISSIONS_2=permissions(APPROVED[2:]))
        self.assertEqual(complete.returncode, 0, complete.stderr)
        extra = run("positive", PERMISSIONS=first,
                    PERMISSIONS_2=permissions(APPROVED[2:] + ["Microsoft.App/containerApps/delete"]))
        self.assertEqual(extra.returncode, 1)

    def test_a_permissions_list_that_never_ends_fails_instead_of_passing(self):
        endless = permissions(APPROVED, next_link=NEXT_PAGE)
        result = run("positive", PERMISSIONS=endless, PERMISSIONS_2=endless)
        self.assertEqual(result.returncode, 1)
        self.assertIn("more than five pages", result.stderr)

    def test_a_missing_demo_identifier_is_rejected(self):
        self.assertNotEqual(run("positive", DEMO_CLIENT_ID="").returncode, 0)


if __name__ == "__main__":
    unittest.main()
