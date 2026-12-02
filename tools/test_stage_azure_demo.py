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
STUB_LIBRARY = """migration_begin() { echo begin >> "$STUB_LOG"; return "${STUB_BEGIN_STATUS:-0}"; }
migration_restore() { echo restore >> "$STUB_LOG"; }
migration_cleanup() { echo cleanup >> "$STUB_LOG"; }
"""
FAKE_AZ = r"""#!/usr/bin/env bash
[ "$1" = login ] && exit 0
method=$3; url=""
while [ $# -gt 0 ]; do [ "$1" = --url ] && url=$2; shift; done
echo "$method $url" >> "$AZ_LOG"
case "$method:$url" in
  patch:*) [ "$PATCH_FAILS" = 1 ] && { echo "refused" >&2; exit 1; }; touch "$AZ_LOG.patched" ;;
  get:*/revisions/*) [ "$REVISION_FAILS" = 1 ] && { echo "404" >&2; exit 1; }; cat "$REVISION_JSON" ;;
  get:*) if [ -e "$AZ_LOG.patched" ] && [ "$READBACK_FAILS" = 1 ]; then echo "503" >&2; exit 1; fi
         if [ -e "$AZ_LOG.patched" ] && [ -s "$AFTER_JSON" ]; then cat "$AFTER_JSON"; else cat "$APP_JSON"; fi ;;
esac
exit 0
"""


def app(ready=REVISION):
    return {
        "name": "ca-etaye-demo", "location": "Belgium Central", "tags": {"SourceSha": ACTIVE},
        "properties": {
            "workloadProfileName": "Consumption", "latestRevisionName": ready, "latestReadyRevisionName": ready,
            "template": {"scale": {"minReplicas": 0, "maxReplicas": 1},
                         "containers": [{"name": "web", "image": WEB}, {"name": "api", "image": API}]},
            "configuration": {
                "activeRevisionsMode": "Multiple",
                "ingress": {"allowInsecure": False, "ipSecurityRestrictions": [{}],
                            "traffic": [{"revisionName": "ca-etaye-demo--old", "weight": 100, "latestRevision": False}]},
            },
        },
    }


def revision(web=WEB, api=API, extra=()):
    containers = [{"name": "web", "image": web}, {"name": "api", "image": api}, *extra]
    return {"properties": {"template": {"containers": containers}}}


def prepare(directory, app_document, revision_document, manifest_web=WEB, after_document=None):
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
        "AFTER_JSON": str(directory / "after.json"), "PATCH_FAILS": "0", "REVISION_FAILS": "0", "READBACK_FAILS": "0",
        "ETAYE_STAGE_POLL_ATTEMPTS": "2", "ETAYE_STAGE_POLL_SECONDS": "0",
        "ETAYE_MIGRATE_LIB": str(directory / "stub-lib.sh"), "STUB_LOG": str(directory / "stub.log"), "ETAYE_EXPAND_GATE": "true",
    }


def stage(app_document=None, revision_document=None, git_diff=0, gate=None, manifest_web=WEB, wrapper=False, after=None, **scenario):
    with tempfile.TemporaryDirectory() as directory:
        manifest = prepare(directory, app_document or app(), revision_document or revision(), manifest_web, after)
        env = environment(directory, git_diff)
        env.update(scenario)
        if gate:
            env["ETAYE_MIGRATION_GATE"] = gate
        script = "deliver_staging.sh" if wrapper else "stage_azure_demo.sh"
        arguments = [str(manifest), SOURCE] if wrapper else [str(manifest), SOURCE, "true"]
        result = subprocess.run(["bash", str(TOOLS / script), *arguments], env=env, capture_output=True, text=True,
                                check=False, cwd=TOOLS.parent)
        files = {}
        for name in ("demo-revision-evidence.json", "staging-delivery-evidence.json"):
            path = Path(directory) / name
            files[name] = json.loads(path.read_text(encoding="utf-8")) if path.exists() else None
        log = Path(directory, "az.log")
        files["calls"] = log.read_text(encoding="utf-8").splitlines() if log.exists() else []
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


class MigrationChainTest(unittest.TestCase):
    """The order of the steps of story 11.4: gate, migration, staging, and the restore when a step after the migration fails."""

    def test_additive_migrations_are_applied_before_the_revision_is_staged(self):
        result, files = stage(git_diff=1, gate="migrate")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(files["stub"], ["begin", "cleanup"])
        self.assertEqual(files["demo-revision-evidence.json"]["mode"], "staged-no-traffic")

    def test_migrations_that_are_not_additive_stop_before_anything_changes(self):
        result, files = stage(git_diff=1, gate="migrate", ETAYE_EXPAND_GATE="false")
        self.assertEqual(result.returncode, 3)
        self.assertEqual(files["demo-revision-evidence.json"]["reason"], "migration-not-additive")
        self.assertEqual(files["stub"], [])  # the migration library is never loaded: no connection to the database is made
        self.assertFalse(any(call.startswith("patch ") for call in files["calls"]))

    def test_missing_database_secrets_stop_with_their_own_reason(self):
        result, files = stage(git_diff=1, gate="migrate", STUB_BEGIN_STATUS="3")
        self.assertEqual(result.returncode, 3)
        self.assertEqual(files["demo-revision-evidence.json"]["reason"], "migration-secrets-missing")
        self.assertFalse(any(call.startswith("patch ") for call in files["calls"]))

    def test_a_failed_migration_restores_and_stages_nothing(self):
        result, files = stage(git_diff=1, gate="migrate", STUB_BEGIN_STATUS="1")
        self.assertEqual(result.returncode, 1)
        self.assertEqual(files["stub"], ["begin", "restore", "cleanup"])
        self.assertFalse(any(call.startswith("patch ") for call in files["calls"]))

    def test_a_staging_that_fails_after_the_migration_restores_the_backup(self):
        result, files = stage(git_diff=1, gate="migrate", revision_document=revision(web=OTHER))
        self.assertEqual(result.returncode, 1)
        self.assertEqual(files["stub"], ["begin", "restore", "cleanup"])
        self.assertTrue(any(call.startswith("patch ") for call in files["calls"]))

    def test_a_candidate_that_never_becomes_ready_restores_the_backup(self):
        result, files = stage(git_diff=1, gate="migrate", app_document=app(ready="ca-etaye-demo--other"))
        self.assertEqual(result.returncode, 1)
        self.assertEqual(files["stub"], ["begin", "restore", "cleanup"])

    def test_a_release_without_database_changes_never_loads_the_migration_library(self):
        result, files = stage(git_diff=0, gate="migrate")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(files["stub"], [])

    def test_only_demonstration_seeds_changing_applies_no_migration(self):
        result, files = stage(git_diff=1, gate="migrate", GIT_DIFF_MIGRATION="0")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(files["stub"], [])

    def test_a_successful_staging_never_restores(self):
        self.assertNotIn("restore", stage(git_diff=1, gate="migrate")[1]["stub"])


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


if __name__ == "__main__":
    unittest.main()
