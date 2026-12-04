"""The staging script and its evidence wrapper against stand-ins for `az`, `git` and `curl`."""

import json
import os
import stat
import subprocess
import tempfile
import unittest
from pathlib import Path

TOOLS = Path(__file__).resolve().parent
SOURCE = "b" * 40
ACTIVE = "a" * 40
RUN = "777"
API = "ghcr.io/aymenchaghoub/etaye-api@sha256:" + "1" * 64
WEB = "ghcr.io/aymenchaghoub/etaye-web@sha256:" + "2" * 64
OTHER = "ghcr.io/aymenchaghoub/etaye-web@sha256:" + "3" * 64
REVISION = f"ca-etaye-demo--git-{SOURCE[:12]}-{RUN}-2"
GUID = "11111111-1111-1111-1111-111111111111"

FAKE_CURL = '#!/usr/bin/env bash\necho \'{"value":"token"}\'\n'
FAKE_GIT = """#!/usr/bin/env bash
case "$1" in
  merge-base) exit 0 ;;
  diff) case "$*" in *db/migration*) exit "${GIT_DIFF_MIGRATION:-$GIT_DIFF}" ;; esac; exit "$GIT_DIFF" ;;
esac
exit 0
"""
# A stand-in for tools/migrate_lib.sh: the real functions are exercised against PostgreSQL by tools/rehearse_staging_migration.sh.
STUB_SMOKE = """echo smoke "$@" >> "$STUB_LOG"; exit "${SMOKE_STATUS:-0}"
"""
STUB_LIBRARY = """migration_begin() {
    if [[ "${4:-false}" == true ]]; then
        echo check >> "$STUB_LOG"
        migration_reason="${STUB_CHECK_REASON:-}"
    else
        echo begin >> "$STUB_LOG"
    fi
    return "${STUB_BEGIN_STATUS:-0}"
}
migration_restore() { echo restore >> "$STUB_LOG"; }
migration_cleanup() { echo cleanup >> "$STUB_LOG"; }
"""
FAKE_AZ = r"""#!/usr/bin/env bash
[ "$1" = login ] && exit 0
method=$3; url=""; body=""
while [ $# -gt 0 ]; do case "$1" in --url) url=$2 ;; --body) body=$2 ;; esac; shift; done
echo "$method $url" >> "$AZ_LOG"
case "$method:$url" in
  patch:*) case "$body" in *SourceSha*) [ "$SWITCH_FAILS" = 1 ] && { echo "refused" >&2; exit 1; }
             done_switches=$(wc -l < "$AZ_LOG.switches" 2>/dev/null || echo 0)
             restore_fails=$(cat "$AZ_LOG.restorefails" 2>/dev/null || echo 0)
             if [ "$done_switches" -ge 1 ] && [ "${RESTORE_FAILS_TIMES:-0}" -gt "$restore_fails" ]; then echo $((restore_fails + 1)) > "$AZ_LOG.restorefails"; echo "Conflict ContainerAppOperationInProgress" >&2; exit 1; fi
             echo "$body" >> "$AZ_LOG.switches"; touch "$AZ_LOG.promoted"; exit 0 ;; esac
           case "$body" in @*) cat "${body#@}" > "$AZ_LOG.patchbody" ;; esac
           [ "$PATCH_FAILS" = 1 ] && { echo "refused" >&2; exit 1; }; touch "$AZ_LOG.patched" ;;
  get:*/revisions/*) [ "$REVISION_FAILS" = 1 ] && { echo "404" >&2; exit 1; }; cat "$REVISION_JSON" ;;
  get:*) switches=$(wc -l < "$AZ_LOG.switches" 2>/dev/null || echo 0)
         if [ "$switches" -ge 2 ] && [ "${RESTORE_READ_FAILS:-0}" = 1 ]; then echo "503" >&2; exit 1; fi
         if [ "$switches" -ge 1 ] && [ "${PROMOTED_READ_FAILS:-0}" = 1 ]; then echo "503" >&2; exit 1; fi
         if [ "$switches" -ge 2 ] && [ -s "$RESTORED_JSON" ]; then
           waited=$(cat "$AZ_LOG.inprogress" 2>/dev/null || echo 0)
           if [ "${RESTORE_INPROGRESS_TIMES:-0}" -gt "$waited" ]; then echo $((waited + 1)) > "$AZ_LOG.inprogress"; jq '.properties.provisioningState = "InProgress"' "$PROMOTED_JSON"; exit 0; fi
           if [ -n "${RESTORE_STATE:-}" ]; then jq --arg state "$RESTORE_STATE" '.properties.provisioningState = $state' "$RESTORED_JSON"; exit 0; fi
           if [ "${RESTORE_NO_STATE:-0}" = 1 ]; then jq 'del(.properties.provisioningState)' "$RESTORED_JSON"; exit 0; fi
           cat "$RESTORED_JSON"; exit 0
         fi
         if [ -e "$AZ_LOG.promoted" ] && [ -s "$PROMOTED_JSON" ]; then cat "$PROMOTED_JSON"; exit 0; fi
         if [ -e "$AZ_LOG.patched" ] && [ "$READBACK_FAILS" = 1 ]; then echo "503" >&2; exit 1; fi
         seen=$(cat "$AZ_LOG.reads" 2>/dev/null || echo 0)
         if [ -e "$AZ_LOG.patched" ] && [ "$READBACK_FAILS_TIMES" -gt "$seen" ]; then echo $((seen + 1)) > "$AZ_LOG.reads"; echo "Service Unavailable" >&2; exit 1; fi
         if [ -e "$AZ_LOG.patched" ] && [ -s "$AFTER_JSON" ]; then cat "$AFTER_JSON"; else cat "$APP_JSON"; fi ;;
esac
exit 0
"""


OPERATOR = {"name": "demo-operator", "action": "Allow", "ipAddressRange": "203.0.113.7/32"}
UNIVERSITY = {"name": "operator-university", "action": "Allow", "ipAddressRange": "198.51.100.8/32"}
OPERATORS = [OPERATOR, UNIVERSITY]


def app(ready=REVISION):
    return {
        "name": "ca-etaye-demo", "location": "Belgium Central", "tags": {"SourceSha": ACTIVE},
        "properties": {
            "provisioningState": "Succeeded",
            "workloadProfileName": "Consumption", "latestRevisionName": ready, "latestReadyRevisionName": ready,
            "latestRevisionFqdn": f"{ready}.example.azurecontainerapps.io",
            "template": {"scale": {"minReplicas": 0, "maxReplicas": 1},
                         "containers": [{"name": "web", "image": WEB}, {"name": "api", "image": API}]},
            "configuration": {
                "activeRevisionsMode": "Multiple",
                "ingress": {"allowInsecure": False, "ipSecurityRestrictions": list(OPERATORS),
                            "traffic": [{"revisionName": "ca-etaye-demo--old", "weight": 100, "latestRevision": False}]},
            },
        },
    }


def revision(web=WEB, api=API, extra=()):
    containers = [{"name": "web", "image": web}, {"name": "api", "image": api}, *extra]
    return {"properties": {"template": {"containers": containers}}}


def prepare(directory, app_document, revision_document, manifest_web=WEB, after_document=None, promoted_document=None, restored_document=None):
    directory = Path(directory)
    for name, body in (("curl", FAKE_CURL), ("az", FAKE_AZ), ("git", FAKE_GIT)):
        path = directory / "bin" / name
        path.parent.mkdir(exist_ok=True)
        path.write_text(body, encoding="utf-8")
        path.chmod(path.stat().st_mode | stat.S_IXUSR)
    (directory / "app.json").write_text(json.dumps(app_document), encoding="utf-8")
    (directory / "revision.json").write_text(json.dumps(revision_document), encoding="utf-8")
    (directory / "after.json").write_text(json.dumps(after_document) if after_document else "", encoding="utf-8")
    (directory / "stub-lib.sh").write_text(STUB_LIBRARY, encoding="utf-8")
    (directory / "stub-smoke.sh").write_text(STUB_SMOKE, encoding="utf-8")
    (directory / "promoted.json").write_text(json.dumps(promoted_document) if promoted_document else "", encoding="utf-8")
    (directory / "restored.json").write_text(json.dumps(restored_document) if restored_document else "", encoding="utf-8")
    manifest = directory / "manifest.json"
    manifest.write_text(json.dumps({"gitSha": SOURCE, "images": {"api": {"reference": API},
                                                                  "web": {"reference": manifest_web}}}), encoding="utf-8")
    return manifest


def environment(directory, git_diff):
    directory = Path(directory)
    return {
        "PATH": f"{directory / 'bin'}:{os.environ['PATH']}", "HOME": str(directory), "RUNNER_TEMP": str(directory),
        "ACTIONS_ID_TOKEN_REQUEST_TOKEN": "request", "ACTIONS_ID_TOKEN_REQUEST_URL": "https://token.invalid/?x=1",
        "AZURE_CLIENT_ID": GUID, "AZURE_TENANT_ID": GUID, "AZURE_SUBSCRIPTION_ID": GUID, "GITHUB_RUN_ID": RUN, "GITHUB_RUN_ATTEMPT": "2",
        "GIT_DIFF": str(git_diff), "AZ_LOG": str(directory / "az.log"),
        "APP_JSON": str(directory / "app.json"), "REVISION_JSON": str(directory / "revision.json"),
        "AFTER_JSON": str(directory / "after.json"), "PATCH_FAILS": "0", "REVISION_FAILS": "0", "READBACK_FAILS": "0", "READBACK_FAILS_TIMES": "0",
        "ETAYE_ARM_READ_ATTEMPTS": "3", "ETAYE_ARM_READ_SECONDS": "0", "ETAYE_ARM_WRITE_ATTEMPTS": "3", "ETAYE_ARM_WRITE_SECONDS": "0",
        "ETAYE_STAGE_POLL_ATTEMPTS": "2", "ETAYE_STAGE_POLL_SECONDS": "0",
        "ETAYE_SMOKE_COMMAND": f"bash {directory / 'stub-smoke.sh'}", "PROMOTED_JSON": str(directory / "promoted.json"), "RESTORED_JSON": str(directory / "restored.json"),
        "SWITCH_FAILS": "0", "ETAYE_MIGRATE_LIB": str(directory / "stub-lib.sh"), "STUB_LOG": str(directory / "stub.log"), "ETAYE_EXPAND_GATE": "true",
    }


def stage(app_document=None, revision_document=None, git_diff=0, gate=None, manifest_web=WEB, wrapper=False, after=None, promoted=None, restored=None, mode="true", **scenario):
    with tempfile.TemporaryDirectory() as directory:
        manifest = prepare(directory, app_document or app(), revision_document or revision(), manifest_web, after, promoted, restored)
        env = environment(directory, git_diff)
        env.update(scenario)
        if gate:
            env["ETAYE_MIGRATION_GATE"] = gate
        script = {"deliver": "deliver_staging.sh", "non-additive": "stage_non_additive.sh"}.get(wrapper, "deliver_staging.sh") if wrapper else "stage_azure_demo.sh"
        arguments = [str(manifest), SOURCE] if wrapper else [str(manifest), SOURCE, mode]
        result = subprocess.run(["bash", str(TOOLS / script), *arguments], env=env, capture_output=True, text=True,
                                check=False, cwd=TOOLS.parent)
        files = {}
        for name in ("demo-revision-evidence.json", "staging-delivery-evidence.json", "non-additive-delivery-evidence.json"):
            path = Path(directory) / name
            files[name] = json.loads(path.read_text(encoding="utf-8")) if path.exists() else None
        log = Path(directory, "az.log")
        files["calls"] = log.read_text(encoding="utf-8").splitlines() if log.exists() else []
        switches = Path(directory, "az.log.switches")
        files["switches"] = switches.read_text(encoding="utf-8").splitlines() if switches.exists() else []
        body = Path(directory, "az.log.patchbody")
        files["patch"] = body.read_text(encoding="utf-8") if body.exists() else None
        stub = Path(directory, "stub.log")
        files["stub"] = stub.read_text(encoding="utf-8").splitlines() if stub.exists() else []
        return result, files


class StagingScriptTest(unittest.TestCase):
    def test_a_revision_that_runs_the_manifest_digests_is_staged_with_evidence(self):
        result, files = stage()
        self.assertEqual(result.returncode, 0, result.stderr)
        evidence = files["demo-revision-evidence.json"]
        self.assertEqual(evidence["mode"], "staged-no-traffic")
        self.assertEqual(evidence["revision"], REVISION)
        self.assertEqual(sorted(evidence["images"]), sorted([API, WEB]))
        self.assertTrue(any(call.startswith("patch ") for call in files["calls"]))

    def live_rules(self, *rules):
        document = app()
        document["properties"]["configuration"]["ingress"]["ipSecurityRestrictions"] = list(rules)
        return document

    OPERATOR = {"name": "demo-operator", "action": "Allow", "ipAddressRange": "203.0.113.7/32"}

    def test_the_read_only_check_accepts_an_ingress_with_both_operator_addresses(self):
        result, files = stage(self.live_rules(*OPERATORS), mode="false")
        self.assertEqual(0, result.returncode, result.stderr)
        self.assertEqual("oidc-read-only", files["demo-revision-evidence.json"]["mode"])

    def test_the_read_only_check_fails_on_a_runner_rule_left_open(self):
        left = {"name": "ci-runner-1-1", "action": "Allow", "ipAddressRange": "198.51.100.9/32"}
        result, _ = stage(self.live_rules(*OPERATORS, left), mode="false")
        self.assertNotEqual(0, result.returncode)
        self.assertIn("no other rules outside a CI smoke run", result.stderr)

    def test_the_read_only_check_fails_on_a_missing_wide_duplicate_or_denying_rule(self):
        for bad_rules in (
            [OPERATOR],
            [UNIVERSITY],
            [],
            [{"name": "demo-operator", "action": "Allow", "ipAddressRange": "203.0.113.0/24"}, UNIVERSITY],
            [{"name": "demo-operator", "action": "Deny", "ipAddressRange": "203.0.113.7/32"}, UNIVERSITY],
            [OPERATOR, {"name": "operator-university", "action": "Allow", "ipAddressRange": OPERATOR["ipAddressRange"]}],
            [{"name": "everyone", "action": "Allow", "ipAddressRange": "0.0.0.0/0"}],
        ):
            with self.subTest(bad_rules=bad_rules):
                result, _ = stage(self.live_rules(*bad_rules), mode="false")
                self.assertNotEqual(0, result.returncode, bad_rules)

    def test_permanent_operator_rule_drift_or_uncleaned_runner_rule_stops_staging_and_promotion(self):
        drifted = self.live_rules(OPERATOR)
        evidence, _ = self.evidence_of(after=drifted)
        self.assertEqual(evidence["mode"], "operator-ingress-changed")

        leftover = {"name": "ci-runner-1-1", "action": "Allow", "ipAddressRange": "198.51.100.9/32"}
        result, files = stage(app_document=self.live_rules(*OPERATORS, leftover), after=self.live_rules(*OPERATORS, leftover), gate="migrate")
        self.assertEqual(result.returncode, 1)
        self.assertEqual(files["demo-revision-evidence.json"]["mode"], "operator-ingress-changed")

        drifted_promoted = promoted_state()
        drifted_promoted["properties"]["configuration"]["ingress"]["ipSecurityRestrictions"] = [OPERATOR]
        result, files = stage(gate="migrate", promoted=drifted_promoted, ETAYE_STAGING_PROMOTE="true")
        self.assertEqual(result.returncode, 1)
        self.assertEqual(files["demo-revision-evidence.json"]["mode"], "operator-ingress-changed")
        self.assertEqual(len(files["switches"]), 2, "traffic must be put back when permanent ingress rules drifted during promotion")

        drifted_restored = promoted_state(revision_name="ca-etaye-demo--old", tag=ACTIVE)
        drifted_restored["properties"]["configuration"]["ingress"]["ipSecurityRestrictions"] = [OPERATOR]
        result, files = stage(gate="migrate", promoted=promoted_state(), restored=drifted_restored,
                              ETAYE_ROLLBACK_DRILL="true", GITHUB_EVENT_NAME="workflow_dispatch")
        self.assertEqual(result.returncode, 1)
        self.assertEqual(files["demo-revision-evidence.json"]["mode"], "operator-ingress-changed")

    def test_a_revision_with_another_digest_than_the_manifest_fails(self):
        result, files = stage(revision_document=revision(web=OTHER))
        self.assertEqual(result.returncode, 1)
        self.assertIn("does not run the digests of the published manifest", result.stderr)
        # AC-4: the failure leaves the read-back of what must not have moved.
        evidence = files["demo-revision-evidence.json"]
        self.assertEqual(evidence["mode"], "digest-assertion-failed")
        self.assertEqual(evidence["activeSourceSha"], ACTIVE)
        self.assertEqual([entry["revisionName"] for entry in evidence["traffic"]], ["ca-etaye-demo--old"])
        self.assertIn(OTHER, evidence["createdImages"])

    def test_a_rerun_of_the_same_run_gets_another_revision_suffix(self):
        result, files = stage()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertTrue(files["demo-revision-evidence.json"]["revision"].endswith(f"-{RUN}-2"))

    def evidence_of(self, **scenario):
        result, files = stage(**scenario)
        self.assertEqual(result.returncode, 1, result.stderr)
        return files["demo-revision-evidence.json"], result

    def test_a_candidate_that_never_becomes_ready_leaves_not_ready_evidence(self):
        evidence, result = self.evidence_of(app_document=app(ready="ca-etaye-demo--other"))
        self.assertEqual(evidence["mode"], "not-ready")
        self.assertEqual(evidence["activeSourceSha"], ACTIVE)
        self.assertIn("did not become ready", result.stderr)

    def test_traffic_moved_during_staging_leaves_evidence_of_the_new_traffic(self):
        moved = app()
        moved["properties"]["configuration"]["ingress"]["traffic"] = [
            {"revisionName": "ca-etaye-demo--other", "weight": 100, "latestRevision": False}]
        evidence, _ = self.evidence_of(after=moved)
        self.assertEqual(evidence["mode"], "traffic-pin-changed")
        self.assertEqual(evidence["traffic"][0]["revisionName"], "ca-etaye-demo--other")

    def test_a_readback_that_fails_leaves_evidence(self):
        evidence, result = self.evidence_of(READBACK_FAILS="1")
        self.assertEqual(evidence["mode"], "app-unreadable")
        self.assertIn("could not be read back", result.stderr)

    def test_a_service_unavailable_readback_is_retried_and_the_staging_goes_on(self):
        # The 503 of the first live run after the migration: two failed reads, then the read works.
        result, files = stage(READBACK_FAILS_TIMES="2")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(files["demo-revision-evidence.json"]["mode"], "staged-no-traffic")

    def test_a_readback_that_keeps_failing_still_ends_as_unreadable(self):
        evidence, result = self.evidence_of(READBACK_FAILS_TIMES="9")
        self.assertEqual(evidence["mode"], "app-unreadable")

    def test_a_revision_that_cannot_be_read_leaves_evidence(self):
        evidence, _ = self.evidence_of(REVISION_FAILS="1")
        self.assertEqual(evidence["mode"], "revision-unreadable")

    def test_a_refused_template_update_leaves_evidence(self):
        evidence, result = self.evidence_of(PATCH_FAILS="1")
        self.assertEqual(evidence["mode"], "patch-failed")
        self.assertIn("refused", result.stderr)

    def test_a_revision_with_an_extra_container_fails(self):
        extra = ({"name": "sidecar", "image": "example/sidecar:latest"},)
        self.assertEqual(stage(revision_document=revision(extra=extra))[0].returncode, 1)

    def test_a_migration_change_without_the_gate_flag_still_needs_the_receipt(self):
        result, files = stage(git_diff=1)
        self.assertEqual(result.returncode, 1)
        self.assertIn("A signed migration receipt is required for this release.", result.stderr)
        self.assertFalse(any(call.startswith("patch ") for call in files["calls"]))

    def test_the_gate_flag_stops_a_migration_change_before_anything_is_staged(self):
        result, files = stage(git_diff=1, gate="stop")
        self.assertEqual(result.returncode, 3)
        self.assertIn("signed migration receipt", result.stderr)
        self.assertEqual(files["demo-revision-evidence.json"]["reason"], "migration-receipt-required")
        self.assertFalse(any(call.startswith("patch ") for call in files["calls"]))

    def test_the_gate_flag_does_not_stop_a_release_without_migration_changes(self):
        self.assertEqual(stage(git_diff=0, gate="stop")[0].returncode, 0)

    def test_traffic_that_is_not_pinned_stops_the_staging_before_any_change(self):
        document = app()
        document["properties"]["configuration"]["activeRevisionsMode"] = "Single"
        result, files = stage(app_document=document)
        self.assertEqual(result.returncode, 1)
        self.assertFalse(any(call.startswith("patch ") for call in files["calls"]))

    def test_a_manifest_that_does_not_match_the_source_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            manifest = prepare(directory, app(), revision())
            manifest.write_text(json.dumps({"gitSha": ACTIVE}), encoding="utf-8")
            result = subprocess.run(["bash", str(TOOLS / "stage_azure_demo.sh"), str(manifest), SOURCE, "true"],
                                    env=environment(directory, 0), capture_output=True, text=True, check=False,
                                    cwd=TOOLS.parent)
        self.assertNotEqual(result.returncode, 0)


def migration_calls(files):
    """The calls of the migration library, without the smoke checks that follow a staging in the automatic chain."""
    return [call for call in files["stub"] if not call.startswith("smoke")]


class MigrationChainTest(unittest.TestCase):
    """The order of the steps of story 11.4: gate, migration, staging, and the restore when a step after the migration fails."""

    def test_additive_migrations_are_applied_before_the_revision_is_staged(self):
        result, files = stage(git_diff=1, gate="migrate")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(migration_calls(files), ["begin", "cleanup"])
        self.assertEqual(files["demo-revision-evidence.json"]["mode"], "staged-no-traffic")

    def test_migrations_that_are_not_additive_stop_before_anything_changes(self):
        result, files = stage(git_diff=1, gate="migrate", ETAYE_EXPAND_GATE="false")
        self.assertEqual(result.returncode, 3)
        self.assertEqual(files["demo-revision-evidence.json"]["reason"], "migration-not-additive")
        self.assertEqual(migration_calls(files), [])  # the migration library is never loaded: no connection to the database is made
        self.assertFalse(any(call.startswith("patch ") for call in files["calls"]))

    def test_missing_database_secrets_stop_with_their_own_reason(self):
        result, files = stage(git_diff=1, gate="migrate", STUB_BEGIN_STATUS="3")
        self.assertEqual(result.returncode, 3)
        self.assertEqual(files["demo-revision-evidence.json"]["reason"], "migration-secrets-missing")
        self.assertFalse(any(call.startswith("patch ") for call in files["calls"]))

    def test_a_failed_migration_restores_and_stages_nothing(self):
        result, files = stage(git_diff=1, gate="migrate", STUB_BEGIN_STATUS="1")
        self.assertEqual(result.returncode, 1)
        self.assertEqual(migration_calls(files), ["begin", "restore", "cleanup"])
        self.assertFalse(any(call.startswith("patch ") for call in files["calls"]))

    def test_a_staging_that_fails_after_the_migration_restores_the_backup(self):
        result, files = stage(git_diff=1, gate="migrate", revision_document=revision(web=OTHER))
        self.assertEqual(result.returncode, 1)
        self.assertEqual(migration_calls(files), ["begin", "restore", "cleanup"])
        self.assertTrue(any(call.startswith("patch ") for call in files["calls"]))

    def test_a_candidate_that_never_becomes_ready_restores_the_backup(self):
        result, files = stage(git_diff=1, gate="migrate", app_document=app(ready="ca-etaye-demo--other"))
        self.assertEqual(result.returncode, 1)
        self.assertEqual(migration_calls(files), ["begin", "restore", "cleanup"])

    def test_a_release_without_database_changes_never_loads_the_migration_library(self):
        result, files = stage(git_diff=0, gate="migrate")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(migration_calls(files), [])

    def test_only_demonstration_seeds_changing_applies_no_migration(self):
        result, files = stage(git_diff=1, gate="migrate", GIT_DIFF_MIGRATION="0")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(migration_calls(files), [])

    def test_a_successful_staging_never_restores(self):
        self.assertNotIn("restore", stage(git_diff=1, gate="migrate")[1]["stub"])


def promoted_state(revision_name=REVISION, tag=SOURCE, weight=100):
    document = app()
    document["tags"] = {"SourceSha": tag}
    document["properties"]["configuration"]["ingress"]["traffic"] = [
        {"revisionName": revision_name, "weight": weight, "latestRevision": False}]
    return document


class SmokeAndPromotionTest(unittest.TestCase):
    """Story 11.5: the smoke runs in the automatic chain only; the traffic moves only when promotion is enabled, and moves back on a failure."""

    def test_a_passing_smoke_leaves_the_traffic_where_it_was_when_promotion_is_off(self):
        result, files = stage(gate="migrate")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(files["demo-revision-evidence.json"]["mode"], "staged-no-traffic")
        self.assertEqual(files["switches"], [])
        self.assertEqual(files["stub"], ["smoke " + f"{REVISION}.example.azurecontainerapps.io {REVISION}"])

    def test_the_smoke_does_not_run_outside_the_automatic_chain(self):
        result, files = stage()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(files["stub"], [])

    def test_a_failing_smoke_fails_the_run_restores_the_database_and_moves_no_traffic(self):
        result, files = stage(git_diff=1, gate="migrate", SMOKE_STATUS="1", ETAYE_STAGING_PROMOTE="true")
        self.assertEqual(result.returncode, 1)
        self.assertEqual(files["demo-revision-evidence.json"]["mode"], "smoke-failed")
        self.assertEqual(files["switches"], [])
        self.assertIn("restore", files["stub"])

    def test_a_candidate_without_an_address_fails_before_the_smoke(self):
        document = app()
        del document["properties"]["latestRevisionFqdn"]
        result, files = stage(app_document=document, gate="migrate")
        self.assertEqual(result.returncode, 1)
        self.assertEqual(files["demo-revision-evidence.json"]["mode"], "smoke-address-missing")
        self.assertNotIn("smoke", " ".join(files["stub"]))

    def test_an_enabled_promotion_moves_all_the_traffic_and_the_source_tag_to_the_candidate(self):
        result, files = stage(gate="migrate", promoted=promoted_state(), ETAYE_STAGING_PROMOTE="true")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(files["demo-revision-evidence.json"]["mode"], "promoted")
        self.assertEqual(len(files["switches"]), 1)
        body = json.loads(files["switches"][0])
        self.assertEqual(body["tags"], {"SourceSha": SOURCE})
        self.assertEqual(body["properties"]["configuration"]["ingress"]["traffic"],
                         [{"revisionName": REVISION, "weight": 100, "latestRevision": False}])

    def test_a_promotion_that_does_not_show_in_the_read_back_puts_the_traffic_back(self):
        result, files = stage(git_diff=1, gate="migrate", promoted=promoted_state(revision_name="ca-etaye-demo--old", tag=ACTIVE),
                              ETAYE_STAGING_PROMOTE="true")
        self.assertEqual(result.returncode, 1)
        self.assertEqual(files["demo-revision-evidence.json"]["mode"], "promotion-failed")
        self.assertEqual(len(files["switches"]), 2)
        back = json.loads(files["switches"][1])
        self.assertEqual(back["tags"], {"SourceSha": ACTIVE})
        self.assertEqual(back["properties"]["configuration"]["ingress"]["traffic"][0]["revisionName"], "ca-etaye-demo--old")
        self.assertIn("restore", files["stub"])

    def test_a_refused_switch_fails_the_run_and_restores_the_database(self):
        result, files = stage(git_diff=1, gate="migrate", ETAYE_STAGING_PROMOTE="true", SWITCH_FAILS="1")
        self.assertEqual(result.returncode, 1)
        self.assertEqual(files["demo-revision-evidence.json"]["mode"], "promotion-failed")
        self.assertIn("restore", files["stub"])

    def test_a_promotion_that_is_not_the_word_true_is_ignored(self):
        for value in ("", "false", "1", "TRUE", "yes"):
            with self.subTest(value=value):
                result, files = stage(gate="migrate", ETAYE_STAGING_PROMOTE=value)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(files["switches"], [])


def live_app():
    document = app()
    document["properties"]["configuration"]["ingress"]["fqdn"] = "ca-etaye-demo.jollysky-cdc941d1.belgiumcentral.azurecontainerapps.io"
    document["properties"]["template"]["containers"][0].setdefault("env", [{"name": "ETAYE_INGRESS_HOST", "value": "x"}])
    return document


class CandidateHostTest(unittest.TestCase):
    """Story 11.9: the candidate's edge accepts its own revision label address, in the automatic chain only."""

    def edge_env(self, files):
        patched = json.loads(files["patch"])
        web = [c for c in patched["properties"]["template"]["containers"] if c["name"] == "web"][0]
        return {entry["name"]: entry["value"] for entry in web.get("env", [])}

    def test_the_automatic_chain_gives_the_candidate_edge_exactly_its_label_address(self):
        result, files = stage(app_document=live_app(), gate="migrate")
        self.assertEqual(result.returncode, 0, result.stderr)
        env = self.edge_env(files)
        self.assertEqual(env["ETAYE_CANDIDATE_INGRESS_HOST"], "ca-etaye-demo---candidate.jollysky-cdc941d1.belgiumcentral.azurecontainerapps.io")
        self.assertEqual(env["ETAYE_INGRESS_HOST"], "x", "the other settings of the web container are kept")

    def test_a_stale_candidate_setting_is_replaced_not_duplicated(self):
        document = live_app()
        document["properties"]["template"]["containers"][0]["env"].append({"name": "ETAYE_CANDIDATE_INGRESS_HOST", "value": "old"})
        _, files = stage(app_document=document, gate="migrate")
        web = [c for c in json.loads(files["patch"])["properties"]["template"]["containers"] if c["name"] == "web"][0]
        self.assertEqual([e["name"] for e in web["env"]].count("ETAYE_CANDIDATE_INGRESS_HOST"), 1)

    def test_the_manual_staging_never_adds_the_candidate_address(self):
        _, files = stage(app_document=live_app())
        self.assertNotIn("ETAYE_CANDIDATE_INGRESS_HOST", self.edge_env(files))

    def test_an_app_without_a_readable_hostname_adds_nothing(self):
        _, files = stage(gate="migrate")
        self.assertNotIn("ETAYE_CANDIDATE_INGRESS_HOST", self.edge_env(files))


class RollbackDrillTest(unittest.TestCase):
    """Story 11.9 (UD-128 P1): a deliberate failure after the switch proves the return of the traffic and of the tag."""

    DRILL = {"ETAYE_ROLLBACK_DRILL": "true", "GITHUB_EVENT_NAME": "workflow_dispatch"}

    def drill(self, restored=None, git_diff=0, **extra):
        scenario = dict(self.DRILL, **extra)
        return stage(git_diff=git_diff, gate="migrate", promoted=promoted_state(),
                     restored=restored if restored is not None else promoted_state(revision_name="ca-etaye-demo--old", tag=ACTIVE), **scenario)

    def test_the_switch_is_undone_and_proven_from_a_read_back(self):
        result, files = self.drill()
        self.assertEqual(result.returncode, 4, result.stderr)
        evidence = files["demo-revision-evidence.json"]
        self.assertEqual(evidence["mode"], "rollback-drill")
        self.assertTrue(evidence["switchVerified"], "the switch itself was read back before it was undone")
        self.assertEqual(evidence["activeSourceSha"], ACTIVE)
        self.assertEqual(evidence["traffic"][0]["revisionName"], "ca-etaye-demo--old")
        self.assertEqual(len(files["switches"]), 2)
        back = json.loads(files["switches"][1])
        self.assertEqual(back["tags"], {"SourceSha": ACTIVE})

    def test_the_drill_does_not_need_the_promotion_to_be_enabled(self):
        for promote in ("", "false"):
            result, files = self.drill(ETAYE_STAGING_PROMOTE=promote)
            self.assertEqual(result.returncode, 4, result.stderr)
            self.assertEqual(files["demo-revision-evidence.json"]["mode"], "rollback-drill")
            self.assertEqual(len(files["switches"]), 2, "the switch and its undoing both happened")

    def test_a_drill_never_restores_the_database(self):
        _, files = self.drill()
        self.assertIn("check", files["stub"])
        self.assertNotIn("begin", files["stub"])
        self.assertNotIn("restore", files["stub"])

    def test_a_drill_can_run_when_the_serving_commit_differs_but_the_schema_is_current(self):
        result, files = self.drill(git_diff=1)
        self.assertEqual(result.returncode, 4, result.stderr)
        self.assertEqual(files["demo-revision-evidence.json"]["mode"], "rollback-drill")
        self.assertIn("check", files["stub"])
        self.assertNotIn("begin", files["stub"])
        self.assertNotIn("restore", files["stub"])

    def test_a_drill_is_refused_when_flyway_reports_pending_migrations_before_anything_changes(self):
        for git_diff in (0, 1):
            with self.subTest(git_diff=git_diff):
                result, files = self.drill(git_diff=git_diff, STUB_BEGIN_STATUS="1", STUB_CHECK_REASON="migrations-pending")
                self.assertEqual(result.returncode, 1)
                self.assertIn("without pending migrations", result.stderr)
                self.assertEqual(files["demo-revision-evidence.json"]["mode"], "drill-refused")
                self.assertEqual(files["switches"], [])
                self.assertEqual(files["stub"], ["check", "cleanup"])
                self.assertFalse(any(call.startswith("patch ") for call in files["calls"]))

    def test_a_drill_keeps_the_expand_only_gate_when_migration_files_differ(self):
        result, files = self.drill(git_diff=1, ETAYE_EXPAND_GATE="false")
        self.assertEqual(result.returncode, 3)
        self.assertEqual(files["demo-revision-evidence.json"]["reason"], "migration-not-additive")
        self.assertEqual(files["stub"], [])
        self.assertFalse(any(call.startswith("patch ") for call in files["calls"]))

    def test_a_restore_that_races_with_azure_is_retried_until_it_goes_through(self):
        result, files = self.drill(RESTORE_FAILS_TIMES="2")
        self.assertEqual(result.returncode, 4, result.stderr)
        self.assertEqual(files["demo-revision-evidence.json"]["mode"], "rollback-drill")

    def test_a_restore_that_never_goes_through_is_a_real_failure_with_evidence(self):
        result, files = self.drill(RESTORE_FAILS_TIMES="9")
        self.assertEqual(result.returncode, 1)
        self.assertEqual(files["demo-revision-evidence.json"]["mode"], "drill-restore-refused")

    def test_an_unreadable_read_back_keeps_the_last_good_state_in_the_evidence(self):
        result, files = self.drill(RESTORE_READ_FAILS="1")
        self.assertEqual(result.returncode, 1)
        evidence = files["demo-revision-evidence.json"]
        self.assertEqual(evidence["mode"], "drill-restore-unreadable")
        self.assertTrue(evidence["traffic"], "the evidence is not emptied by the failed read")
        result, files = stage(gate="migrate", promoted=promoted_state(), ETAYE_STAGING_PROMOTE="true", PROMOTED_READ_FAILS="1")
        self.assertEqual(files["demo-revision-evidence.json"]["mode"], "promotion-unreadable")
        self.assertTrue(files["demo-revision-evidence.json"]["traffic"])

    def test_the_restore_is_not_verified_before_azure_has_finished_applying_it(self):
        result, files = self.drill(RESTORE_INPROGRESS_TIMES="1")
        self.assertEqual(result.returncode, 4, result.stderr)
        self.assertTrue(files["demo-revision-evidence.json"]["switchVerified"])
        reads = [call for call in files["calls"] if call.startswith("get ") and "/revisions/" not in call]
        self.assertGreaterEqual(len(reads), 2, "the read-back waited for the provisioning state to settle")

    def test_a_restore_that_never_settles_or_fails_is_never_reported_as_verified(self):
        for scenario in ({"RESTORE_INPROGRESS_TIMES": "9"}, {"RESTORE_STATE": "Failed"}, {"RESTORE_STATE": "Canceled"}, {"RESTORE_NO_STATE": "1"}):
            result, files = self.drill(**scenario)
            self.assertEqual(result.returncode, 1, scenario)
            evidence = files["demo-revision-evidence.json"]
            self.assertEqual(evidence["mode"], "drill-restore-unreadable", scenario)
            self.assertNotIn("switchVerified", evidence)

    def test_a_drill_that_cannot_restore_the_traffic_is_a_real_failure(self):
        result, files = self.drill(restored=promoted_state())
        self.assertEqual(result.returncode, 1)
        self.assertEqual(files["demo-revision-evidence.json"]["mode"], "drill-restore-failed")
        self.assertEqual(len(files["switches"]), 2)

    def test_the_drill_is_refused_outside_a_manual_run_or_without_promotion(self):
        for override in ({"GITHUB_EVENT_NAME": "push"}, {"GITHUB_EVENT_NAME": ""}):
            with self.subTest(override=override):
                result, files = self.drill(**override)
                self.assertEqual(result.returncode, 1)
                self.assertIn("manual run", result.stderr)
                self.assertEqual(files["switches"], [], "nothing is switched when the drill is refused")
                self.assertEqual(files["calls"], [], "no Azure call is made when the drill is refused")

    def test_the_drill_word_must_be_exactly_true(self):
        for value in ("", "false", "1", "TRUE", "yes"):
            with self.subTest(value=value):
                result, files = stage(gate="migrate", promoted=promoted_state(), ETAYE_STAGING_PROMOTE="true",
                                      **dict(self.DRILL, ETAYE_ROLLBACK_DRILL=value))
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(files["demo-revision-evidence.json"]["mode"], "promoted")

    def test_a_half_configured_smoke_account_stops_the_run_before_any_call(self):
        for partial in ({"ETAYE_SMOKE_USER": "synthetic.user@example.test"}, {"ETAYE_SMOKE_PASSWORD": "stand-in-password-value"}):
            result, files = stage(git_diff=1, gate="migrate", **partial)
            self.assertEqual(result.returncode, 1)
            self.assertIn("half configured", result.stderr)
            self.assertEqual(files["calls"], [])
            self.assertEqual(files["stub"], [], "nothing is migrated")
            self.assertNotIn("stand-in-password-value", result.stdout + result.stderr)

    def test_the_wrapper_names_the_outcome_of_a_drill(self):
        result, files = stage(wrapper=True, gate="migrate", promoted=promoted_state(),
                              restored=promoted_state(revision_name="ca-etaye-demo--old", tag=ACTIVE), **self.DRILL)
        self.assertEqual(result.returncode, 4, result.stderr)
        self.assertEqual(files["staging-delivery-evidence.json"]["outcome"], "drilled")


class DeliveryWrapperTest(unittest.TestCase):
    def test_a_staged_release_is_recorded_with_its_detail(self):
        result, files = stage(wrapper=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        evidence = files["staging-delivery-evidence.json"]
        self.assertEqual((evidence["outcome"], evidence["exitStatus"], evidence["sourceSha"], evidence["runId"]),
                         ("staged", 0, SOURCE, RUN))
        self.assertEqual(evidence["detail"]["revision"], REVISION)

    def test_the_stop_at_the_migration_gate_is_recorded_and_keeps_its_exit_status(self):
        result, files = stage(git_diff=1, wrapper=True, ETAYE_EXPAND_GATE="false")
        self.assertEqual(result.returncode, 3)
        evidence = files["staging-delivery-evidence.json"]
        self.assertEqual((evidence["outcome"], evidence["exitStatus"]), ("not-staged", 3))
        self.assertEqual(evidence["detail"]["reason"], "migration-not-additive")

    def test_a_failed_assertion_is_recorded_as_failed_with_its_read_back(self):
        result, files = stage(revision_document=revision(api=OTHER), wrapper=True)
        self.assertEqual(result.returncode, 1)
        evidence = files["staging-delivery-evidence.json"]
        self.assertEqual((evidence["outcome"], evidence["exitStatus"]), ("failed", 1))
        self.assertEqual(evidence["detail"]["mode"], "digest-assertion-failed")


class DeliveryLockAndOption2Test(unittest.TestCase):
    AUTH = {"ETAYE_SMOKE_USER": "practitioner@example.test", "ETAYE_SMOKE_PASSWORD": "synthetic-password-not-printed"}
    VERIFIER_STUB = "#!/usr/bin/env bash\necho aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa nonce-0123456789abcdef\n"

    def run_option2(self, smoke_authenticated="passed", **scenario):
        with tempfile.TemporaryDirectory() as directory:
            d = Path(directory)
            verifier = d / "verifier.sh"
            verifier.write_text(self.VERIFIER_STUB)
            verifier.chmod(verifier.stat().st_mode | stat.S_IXUSR)
            smoke = d / "opt2-smoke.sh"
            smoke.write_text(
                f'echo smoke "$@" >> "$STUB_LOG"\n'
                f'jq -n --arg a {json.dumps(smoke_authenticated)} \'{{mode:"passed",authenticated:$a}}\' > "$RUNNER_TEMP/smoke-evidence.json"\n'
                'exit "${SMOKE_STATUS:-0}"\n'
            )
            smoke.chmod(smoke.stat().st_mode | stat.S_IXUSR)
            env = {
                "ETAYE_STAGING_DELIVERY_LOCK": "true",
                "ETAYE_RECEIPT_VERIFIER": f"bash {verifier}",
                "ETAYE_SMOKE_COMMAND": f"bash {smoke}",
                **self.AUTH,
                **scenario,
            }
            return stage(wrapper="non-additive", **env)

    def test_delivery_lock_blocks_automatic_zero_diff_promotions_drills_and_historical_demo(self):
        # 1. Zero-DB-diff automatic push with STAGING_PROMOTE=true blocked before az login or Neon.
        r1, f1 = stage(wrapper=True, git_diff=0, ETAYE_STAGING_DELIVERY_LOCK="true", ETAYE_STAGING_PROMOTE="true")
        self.assertEqual(r1.returncode, 3)
        self.assertEqual(f1["calls"], [])
        self.assertEqual(f1["stub"], [])
        self.assertEqual(f1["staging-delivery-evidence.json"]["detail"]["reason"], "delivery-locked")

        # 2. Manual rollback_drill=true blocked cleanly under lock.
        r2, f2 = stage(wrapper=True, git_diff=0, GITHUB_EVENT_NAME="workflow_dispatch", ETAYE_ROLLBACK_DRILL="true", ETAYE_STAGING_DELIVERY_LOCK="true")
        self.assertEqual(r2.returncode, 3)
        self.assertEqual(f2["calls"], [])
        self.assertEqual(f2["staging-delivery-evidence.json"]["detail"]["reason"], "delivery-locked")

        # 3. Automatic workflow cannot bypass the lock even if ETAYE_ALLOW_DELIVERY_LOCK=true is injected.
        r3, f3 = stage(wrapper=True, git_diff=0, ETAYE_STAGING_DELIVERY_LOCK="true", ETAYE_ALLOW_DELIVERY_LOCK="true")
        self.assertEqual(r3.returncode, 3)
        self.assertEqual(f3["calls"], [])

        # 4. Historical deploy-demo.yml (no migration gate) blocked by live Azure tags.DeliveryLock="true".
        locked_app = app()
        locked_app["tags"]["DeliveryLock"] = "true"
        r4, f4 = stage(app_document=locked_app, git_diff=1)
        self.assertEqual(r4.returncode, 3)
        self.assertIsNone(f4["patch"])
        self.assertEqual(f4["demo-revision-evidence.json"]["reason"], "delivery-locked")

        # 5. Ambiguous lock values fail closed on both GitHub env and Azure tag.
        r5, f5 = stage(wrapper=True, ETAYE_STAGING_DELIVERY_LOCK="maybe")
        self.assertEqual(r5.returncode, 1)
        self.assertEqual(f5["calls"], [])
        self.assertEqual(f5["staging-delivery-evidence.json"]["detail"]["reason"], "delivery-lock-ambiguous")

        ambig_app = app()
        ambig_app["tags"]["DeliveryLock"] = "invalid"
        r6, f6 = stage(app_document=ambig_app)
        self.assertEqual(r6.returncode, 1)
        self.assertIsNone(f6["patch"])
        self.assertEqual(f6["demo-revision-evidence.json"]["reason"], "delivery-lock-ambiguous")

    def test_real_expand_only_gate_still_refuses_non_additive_sql_in_deliver_staging(self):
        with tempfile.TemporaryDirectory() as directory:
            repo = Path(directory) / "repo"
            repo.mkdir()
            for cmd in (
                ["git", "init", "--quiet"],
                ["git", "config", "user.name", "F"],
                ["git", "config", "user.email", "f@example.test"],
            ):
                subprocess.run(cmd, cwd=repo, check=True)
            mig = repo / "apps/api/src/main/resources/db/migration"
            mig.mkdir(parents=True)
            (mig / "V19__init.sql").write_text("CREATE TABLE t (a INT);\n")
            subprocess.run(["git", "add", "."], cwd=repo, check=True)
            subprocess.run(["git", "commit", "--quiet", "-m", "v19"], cwd=repo, check=True)
            base = subprocess.run(["git", "rev-parse", "HEAD"], cwd=repo, capture_output=True, text=True, check=True).stdout.strip()
            (mig / "V20__drop.sql").write_text("ALTER TABLE t DROP COLUMN a;\n")
            subprocess.run(["git", "add", "."], cwd=repo, check=True)
            subprocess.run(["git", "commit", "--quiet", "-m", "v20"], cwd=repo, check=True)
            cand = subprocess.run(["git", "rev-parse", "HEAD"], cwd=repo, capture_output=True, text=True, check=True).stdout.strip()
            res = subprocess.run(
                ["python3", str(TOOLS / "check_expand_only.py"), base, cand],
                cwd=repo, capture_output=True, text=True, check=False,
            )
            self.assertEqual(res.returncode, 3)
            self.assertIn("a dropped column", res.stdout + res.stderr)

    def test_option2_requires_lock_stages_smoke_and_explicit_promotion(self):
        # Unlocked Option 2 (GitHub lock off) refuses to run.
        r_unlocked, f_unlocked = self.run_option2(ETAYE_STAGING_DELIVERY_LOCK="false")
        self.assertEqual(r_unlocked.returncode, 3)
        self.assertEqual(f_unlocked["non-additive-delivery-evidence.json"]["detail"]["reason"], "delivery-lock-required")

        # Split-brain lock (GitHub=true while Azure tags.DeliveryLock is absent/false) also refuses to run.
        r_split, f_split = self.run_option2(app_document=app())
        self.assertEqual(r_split.returncode, 3)
        self.assertEqual(f_split["non-additive-delivery-evidence.json"]["detail"]["reason"], "delivery-lock-required")
        self.assertIsNone(f_split["patch"])

        # Mid-flight SourceSha mutation between initial read and pre-PATCH check records concurrent-change-before-patch.
        with tempfile.TemporaryDirectory() as d:
            d_path = Path(d)
            raced_app = d_path / "raced_app.json"
            raced = app()
            raced["tags"]["SourceSha"] = "c" * 40
            raced_app.write_text(json.dumps(raced), encoding="utf-8")
            az_wrap = d_path / "az"
            az_wrap.write_text(
                '#!/usr/bin/env bash\n'
                'if [ "${3:-}" = "get" ] && [ -e "$AZ_LOG" ]; then cat "$RACED_APP"; exit 0; fi\n'
                'exec "$REAL_AZ" "$@"\n',
                encoding="utf-8",
            )
            az_wrap.chmod(az_wrap.stat().st_mode | stat.S_IXUSR)
            (d_path / "run").mkdir(exist_ok=True)
            manifest = prepare(d_path / "run", app(), revision())
            real_az = d_path / "run/bin/az"
            env = environment(d_path / "run", 0)
            env.update({"PATH": f"{d_path}:{env['PATH']}", "REAL_AZ": str(real_az), "RACED_APP": str(raced_app)})
            res_race = subprocess.run(["bash", str(TOOLS / "stage_azure_demo.sh"), str(manifest), SOURCE, "true"],
                                      env=env, capture_output=True, text=True, check=False, cwd=TOOLS.parent)
            self.assertEqual(res_race.returncode, 1)
            ev_race = json.loads((d_path / "run/demo-revision-evidence.json").read_text(encoding="utf-8"))
            self.assertEqual(ev_race["mode"], "concurrent-change-before-patch")
            self.assertFalse((d_path / "run/az.log.patchbody").exists())

        # Promote=false stages at 0%, runs authenticated smoke, records receipt SHA + nonce.
        locked = app()
        locked["tags"]["DeliveryLock"] = "true"
        r_staged, f_staged = self.run_option2(app_document=locked, after=locked, ETAYE_NON_ADDITIVE_PROMOTE="false")
        self.assertEqual(r_staged.returncode, 0, r_staged.stderr)
        ev = f_staged["non-additive-delivery-evidence.json"]
        self.assertEqual(ev["outcome"], "staged")
        self.assertEqual(ev["detail"]["mode"], "staged-no-traffic")
        self.assertEqual(ev["detail"]["receiptNonce"], "nonce-0123456789abcdef")
        self.assertEqual(ev["smoke"]["authenticated"], "passed")
        self.assertEqual(f_staged["switches"], [])

        # Promote=true moves 100% traffic when authenticated smoke passed.
        promoted = app()
        promoted["tags"]["SourceSha"] = SOURCE
        promoted["tags"]["DeliveryLock"] = "true"
        promoted["properties"]["configuration"]["ingress"]["traffic"] = [{"revisionName": REVISION, "weight": 100, "latestRevision": False}]
        r_prom, f_prom = self.run_option2(app_document=locked, after=locked, promoted=promoted, ETAYE_NON_ADDITIVE_PROMOTE="true")
        self.assertEqual(r_prom.returncode, 0, r_prom.stderr)
        self.assertEqual(f_prom["non-additive-delivery-evidence.json"]["detail"]["mode"], "promoted")
        self.assertEqual(len(f_prom["switches"]), 1)
        self.assertEqual(json.loads(f_prom["switches"][0])["tags"]["DeliveryLock"], "true")

        # Promote=true refuses when authenticated smoke was skipped (candidate stays at 0%).
        r_skip, f_skip = self.run_option2(smoke_authenticated="skipped", app_document=locked, after=locked, ETAYE_NON_ADDITIVE_PROMOTE="true")
        self.assertEqual(r_skip.returncode, 1)
        self.assertEqual(f_skip["non-additive-delivery-evidence.json"]["detail"]["mode"], "authenticated-smoke-required")
        self.assertEqual(f_skip["switches"], [])

        # Promotion read-back mismatch triggers safe rollback to activeRevision + activeSha.
        bad_prom = app()
        bad_prom["tags"]["SourceSha"] = ACTIVE
        bad_prom["tags"]["DeliveryLock"] = "true"
        r_fail, f_fail = self.run_option2(app_document=locked, after=locked, promoted=bad_prom, restored=locked, ETAYE_NON_ADDITIVE_PROMOTE="true")
        self.assertEqual(r_fail.returncode, 1)
        self.assertEqual(f_fail["non-additive-delivery-evidence.json"]["detail"]["mode"], "promotion-failed")
        self.assertEqual(len(f_fail["switches"]), 2)
        self.assertEqual(json.loads(f_fail["switches"][1])["tags"]["SourceSha"], ACTIVE)


if __name__ == "__main__":
    unittest.main()
