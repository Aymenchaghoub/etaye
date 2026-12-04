"""Rules for .github/workflows/deliver-staging.yml (story 11.3, AT-048, ADR-016 to ADR-018).

The workflow publishes images and signs in to Azure after a merge, so the policy fixes everything that decides what it can
do: the one trigger, the jobs and their order, the permissions and environment of each, and every step. A step is compared
with its approved record as a whole (name, id, environment, options, condition) with the exact text of its script hashed;
an action is compared by name, not by commit, because the generic rules already require a full commit SHA and a bump of it
must not need a policy change. Editing a step means editing its record here, in the same reviewed commit.
"""

import re

from workflow_pinned_steps import script_digest

DELIVERY_WORKFLOW = "deliver-staging.yml"
DELIVERY_CONCURRENCY = {"group": "etaye-staging-delivery", "cancel-in-progress": "false"}
DELIVERY_WORKFLOW_KEYS = {"name", "on", "permissions", "concurrency", "jobs"}
DELIVERY_JOB_KEYS = {"name", "if", "needs", "environment", "permissions", "runs-on", "timeout-minutes", "steps", "outputs"}
REF_GUARD = "github.ref == 'refs/heads/main' && github.ref_protected"
RELEVANT_GUARD = REF_GUARD + " && needs.scope.outputs.relevant == 'true'"
# job id -> (condition, needs, environment, permissions). The environment `ghcr-staging` publishes, `staging` signs in to Azure.
DELIVERY_JOBS = {
    "scope": (REF_GUARD, None, None, {"contents": "read", "actions": "read"}),
    "candidate": (RELEVANT_GUARD, "scope", None, {"contents": "read", "actions": "read"}),
    "publish": (RELEVANT_GUARD, ["scope", "candidate"], "ghcr-staging",
                {"contents": "read", "packages": "write", "attestations": "write", "id-token": "write"}),
    "verify": (RELEVANT_GUARD, ["scope", "publish"], None,
               {"contents": "read", "actions": "read", "attestations": "read"}),
    "stage": (RELEVANT_GUARD, ["scope", "verify"], "staging", {"contents": "read", "id-token": "write"}),
}
DELIVERY_RUNNER = "ubuntu-24.04"
DELIVERY_TIMEOUTS = {"scope": "5", "candidate": "30", "publish": "30", "verify": "15", "stage": "15"}
# The only secrets the chain reads: environment secrets of `staging`, in the step of the `stage` job that stages (the digest of that
# step pins them with its environment). Anything else, or the same reference in another job, is refused.
ALLOWED_SECRET_REFS = {"STAGING_DB_OWNER_URL", "STAGING_DB_ADMIN_URL", "STAGING_SMOKE_PASSWORD"}
SCOPE_OUTPUTS = {"relevant": "${{ steps.scope.outputs.relevant }}"}

DELIVERY_STEPS = (
    {'scope': [{'with': {'persist-credentials': 'false', 'fetch-depth': '0'}, 'uses': 'actions/checkout'},
               {'name': 'Compare the merge with the last evaluated delivery',
                'id': 'scope',
                'env': {'GH_TOKEN': '${{ github.token }}', 'EVENT_NAME': '${{ github.event_name }}'},
                'run': '275c6012bd0f7b3fd2bcf15f2b8b59fb398ff976ff70413b7dd4abde6bd8ed83'}],
     'candidate': [{'with': {'persist-credentials': 'false'}, 'uses': 'actions/checkout'},
                   {'with': {'node-version': '26'}, 'uses': 'actions/setup-node'},
                   {'name': 'Install Corepack, locked dependencies and Chromium',
                    'run': '577c32108dc81b18e1ad7f5820fc7558bdeb6804b42a1aed254000148ca6f8f8'},
                   {'name': 'Verify the Skopeo copy tool',
                    'run': '441f6542338063ef7f8c67c51cb77015ed4d1196fe6a2810ee40ad6d021bdc98'},
                   {'name': 'Build, test, scan and verify the same candidate',
                    'id': 'rehearsal',
                    'run': 'ea96580830bca250adbfb3fccd6195991fbeb6ff844c6273560545fb91c14fc4'},
                   {'name': 'Retain candidate manifest and reports',
                    'if': "always() && steps.rehearsal.outcome != 'skipped'",
                    'with': {'name': 'release-candidate-evidence-${{ github.sha }}',
                             'path': '${{ runner.temp }}/etaye-release/\n!${{ runner.temp }}/etaye-release/*.tar\n',
                             'if-no-files-found': 'error',
                             'retention-days': '7',
                             'overwrite': 'true'},
                    'uses': 'actions/upload-artifact'},
                   {'name': 'Retain original artifacts for publication',
                    'with': {'name': 'release-candidate-archives-${{ github.sha }}',
                             'path': '${{ runner.temp }}/etaye-release/*.tar',
                             'compression-level': '0',
                             'if-no-files-found': 'error',
                             'retention-days': '1'},
                    'uses': 'actions/upload-artifact'}],
     'publish': [{'with': {'persist-credentials': 'false'}, 'uses': 'actions/checkout'},
                 {'with': {'name': 'release-candidate-evidence-${{ github.sha }}',
                           'path': '${{ runner.temp }}/etaye-release',
                           'digest-mismatch': 'error'},
                  'uses': 'actions/download-artifact'},
                 {'with': {'name': 'release-candidate-archives-${{ github.sha }}',
                           'path': '${{ runner.temp }}/etaye-release',
                           'digest-mismatch': 'error'},
                  'uses': 'actions/download-artifact'},
                 {'name': 'Verify publishing tools',
                  'run': '315cd8734511ac4ff9a41dc16f3df993a73fda334437df3acfe633a5d25163bc'},
                 {'name': 'Reverify and stage the exact OCI manifests at GHCR',
                  'env': {'GH_TOKEN': '${{ github.token }}', 'ETAYE_SIGNER_WORKFLOW': 'deliver-staging.yml'},
                  'run': '7c2bbccbb5dc6f176d55edc03365641f744729470b57b47cf8f7f01b6a2a24f3'},
                 {'name': 'Attest image build provenance',
                  'with': {'subject-checksums': '${{ runner.temp }}/etaye-published/image-checksums.txt',
                           'create-storage-record': 'false'},
                  'uses': 'actions/attest'},
                 {'name': 'Read staged image digests',
                  'id': 'staged',
                  'run': '1f9f5e39d1dc8b9f726297b1d3097f72240343c5801ecbaf3426767bc474fe25'},
                 {'name': 'Attest API CycloneDX SBOM',
                  'with': {'subject-name': 'ghcr.io/aymenchaghoub/etaye-api',
                           'subject-digest': '${{ steps.staged.outputs.api }}',
                           'sbom-path': '${{ runner.temp }}/etaye-published/sbom-api.cdx.json',
                           'create-storage-record': 'false'},
                  'uses': 'actions/attest'},
                 {'name': 'Attest cloud web CycloneDX SBOM',
                  'with': {'subject-name': 'ghcr.io/aymenchaghoub/etaye-web',
                           'subject-digest': '${{ steps.staged.outputs.web }}',
                           'sbom-path': '${{ runner.temp }}/etaye-published/sbom-cloud-web.cdx.json',
                           'create-storage-record': 'false'},
                  'uses': 'actions/attest'},
                 {'name': 'Attest migrator CycloneDX SBOM',
                  'with': {'subject-name': 'ghcr.io/aymenchaghoub/etaye-migrate',
                           'subject-digest': '${{ steps.staged.outputs.migrate }}',
                           'sbom-path': '${{ runner.temp }}/etaye-published/sbom-migrate.cdx.json',
                           'create-storage-record': 'false'},
                  'uses': 'actions/attest'},
                 {'name': 'Verify image attestations and create release record',
                  'env': {'GH_TOKEN': '${{ github.token }}', 'ETAYE_SIGNER_WORKFLOW': 'deliver-staging.yml'},
                  'run': 'a4970a834c338eeca2f37614eda5104646b10a756a344faa99789366143acaf9'},
                 {'name': 'Attest the final release record',
                  'with': {'subject-path': '${{ runner.temp }}/etaye-published/published-manifest.json',
                           'create-storage-record': 'false'},
                  'uses': 'actions/attest'},
                 {'name': 'Verify the release record attestation',
                  'env': {'GH_TOKEN': '${{ github.token }}', 'ETAYE_SIGNER_WORKFLOW': 'deliver-staging.yml'},
                  'run': '9a9eeaf4f7b72e2e85be27cf6d6299801fa70e95d49f37caeff4d0b95f3d51a2'},
                 {'name': 'Retain the verified release record',
                  'with': {'name': 'published-release-${{ github.sha }}',
                           'path': '${{ runner.temp }}/etaye-published/',
                           'if-no-files-found': 'error',
                           'retention-days': '30'},
                  'uses': 'actions/upload-artifact'}],
     'verify': [{'with': {'persist-credentials': 'false'}, 'uses': 'actions/checkout'},
                {'with': {'name': 'published-release-${{ github.sha }}',
                          'path': '${{ runner.temp }}/release',
                          'digest-mismatch': 'error'},
                 'uses': 'actions/download-artifact'},
                {'name': 'Verify release, manifest signature and exact image subjects',
                 'env': {'GH_TOKEN': '${{ github.token }}', 'ETAYE_SIGNER_WORKFLOW': 'deliver-staging.yml'},
                 'run': 'eebe891b7e2b793e2b7e2093dab14ebd7e5ecfbb73144a5ab342baa8c2523f76'},
                {'name': 'Retain the verified staging input',
                 'with': {'name': 'staging-deployment-input',
                          'path': '${{ runner.temp }}/release/published-manifest.json',
                          'retention-days': '7',
                          'overwrite': 'true',
                          'if-no-files-found': 'error'},
                 'uses': 'actions/upload-artifact'}],
     'stage': [{'with': {'persist-credentials': 'false', 'fetch-depth': '0'}, 'uses': 'actions/checkout'},
               {'with': {'name': 'staging-deployment-input',
                         'path': '${{ runner.temp }}/release',
                         'digest-mismatch': 'error'},
                'uses': 'actions/download-artifact'},
               {'name': 'Stage the verified revision and record the outcome',
                'env': {'AZURE_CLIENT_ID': '${{ vars.AZURE_CLIENT_ID }}',
                        'AZURE_TENANT_ID': '${{ vars.AZURE_TENANT_ID }}',
                        'AZURE_SUBSCRIPTION_ID': '${{ vars.AZURE_SUBSCRIPTION_ID }}',
                        'AZURE_CONFIG_DIR': '${{ runner.temp }}/azure',
                        'STAGING_DB_OWNER_URL': '${{ secrets.STAGING_DB_OWNER_URL }}',
                        'STAGING_DB_ADMIN_URL': '${{ secrets.STAGING_DB_ADMIN_URL }}',
                        'ETAYE_STAGING_MIGRATE': '${{ vars.STAGING_MIGRATE }}',
                        'ETAYE_STAGING_DELIVERY_LOCK': '${{ vars.STAGING_DELIVERY_LOCK }}',
                        'ETAYE_STAGING_PROMOTE': '${{ vars.STAGING_PROMOTE }}',
                        'ETAYE_SMOKE_USER': '${{ vars.STAGING_SMOKE_USER }}',
                        'ETAYE_SMOKE_PASSWORD': '${{ secrets.STAGING_SMOKE_PASSWORD }}',
                        'ETAYE_ROLLBACK_DRILL': "${{ github.event_name == 'workflow_dispatch' && inputs.rollback_drill && 'true' || 'false' }}"},
                'run': 'ce32f8aa09dfd153a9f050d5226ce93bdf8ac6bfb31fbe85d3548929bbfd923c'},
               {'name': 'Record a failed outcome when the wrapper did not run',
                'if': 'always()',
                'run': '98fff9bf12e0a1383247e78d611dda21964256430315eb4b1ba6a303f694951a'},
               {'name': 'Retain the staging evidence',
                'if': 'always()',
                'with': {'name': 'staging-delivery-evidence-${{ github.run_attempt }}',
                         'path': '${{ runner.temp }}/staging-delivery-evidence.json\n'
                                 '${{ runner.temp }}/demo-revision-evidence.json\n'
                                 '${{ runner.temp }}/migration-evidence.json\n'
                                 '${{ runner.temp }}/smoke-evidence.json\n',
                         'retention-days': '7',
                         'if-no-files-found': 'warn'},
                'uses': 'actions/upload-artifact'}]}
)


def step_record(step):
    """The comparable form of a step: the action without its commit, the script as its digest."""
    record = {key: value for key, value in step.items() if key not in ("run", "uses")}
    if isinstance(step.get("uses"), str):
        record["uses"] = step["uses"].split("@")[0]
    if isinstance(step.get("run"), str):
        record["run"] = script_digest(step["run"])
    return record


def _check_job(fail, job_id, job):
    where = f"job {job_id}"
    condition, needs, environment, permissions = DELIVERY_JOBS[job_id]
    if set(job) - DELIVERY_JOB_KEYS:
        fail(f"{where} uses a key outside the approved ones: {sorted(set(job) - DELIVERY_JOB_KEYS)}")
    if job.get("if") != condition:
        fail(f"{where} must run only on protected main and, after the scope job, only when the merge is relevant")
    if job.get("needs") != needs:
        fail(f"{where} must keep its approved dependencies: the chain runs in order and each job sees the scope")
    if job.get("environment") != environment:
        fail(f"{where} must be bound to {environment or 'no environment'}: it decides who may publish or sign in")
    if job.get("permissions") != permissions:
        fail(f"{where} must request exactly its approved permissions")
    if job.get("runs-on") != DELIVERY_RUNNER or str(job.get("timeout-minutes")) != DELIVERY_TIMEOUTS[job_id]:
        fail(f"{where} must keep its approved runner and timeout")
    if (job.get("outputs") or None) != (SCOPE_OUTPUTS if job_id == "scope" else None):
        fail(f"{where} must keep its approved outputs")
    steps = [step_record(step) if isinstance(step, dict) else step for step in job.get("steps") or []]
    approved = DELIVERY_STEPS[job_id]
    if steps != list(approved):
        fail(f"{where} steps differ from the approved records: no step may be added, removed, moved or edited")


def _refs_of(value):
    """The allowed secret names that a job mentions, in the dotted or the bracket form."""
    text = str(value)
    return {name for name in ALLOWED_SECRET_REFS if re.search(rf"\bsecrets(?:\.{name}\b|\[['\"]{name}['\"]\])", text)}


def _is_drill_dispatch(dispatch):
    """The manual trigger of the delivery: exactly one boolean input, the rollback drill, off by default (story 11.9)."""
    if not isinstance(dispatch, dict) or set(dispatch) != {"inputs"} or not isinstance(dispatch["inputs"], dict):
        return False
    inputs = dispatch["inputs"]
    drill = inputs.get("rollback_drill")
    return (set(inputs) == {"rollback_drill"} and isinstance(drill, dict) and set(drill) <= {"description", "type", "default"}
            and drill.get("type") == "boolean" and drill.get("default") in (False, "false"))


def check_delivery_workflow(fail, workflow, triggers, declared_refs):
    """Rules of the automatic staging delivery, reported through `fail`."""
    if (set(triggers) != {"push", "workflow_dispatch"} or triggers.get("push") != {"branches": ["main"]}
            or not _is_drill_dispatch(triggers.get("workflow_dispatch"))):
        fail("staging delivery must run only on push to main, or on the manual dispatch whose only input is the boolean rollback drill "
             "(off by default): no pull request, workflow_run or other manual trigger")
    if workflow.get("permissions") != {"contents": "read"}:
        fail("staging delivery requires top-level contents read")
    if set(workflow) - DELIVERY_WORKFLOW_KEYS:
        fail(f"staging delivery uses a top-level key outside the approved ones: "
             f"{sorted(set(workflow) - DELIVERY_WORKFLOW_KEYS)}")
    if workflow.get("concurrency") != DELIVERY_CONCURRENCY:
        fail("staging delivery must be serialized without cancelling a running deployment")
    if set(workflow["jobs"]) != set(DELIVERY_JOBS):
        fail("staging delivery must have exactly the scope, candidate, publish, verify and stage jobs")
    if declared_refs - ALLOWED_SECRET_REFS:
        fail("staging delivery uses OIDC and may read only the two staging database secrets and the smoke password")
    for job_id, job in workflow["jobs"].items():
        if job_id != "stage" and isinstance(job, dict) and ALLOWED_SECRET_REFS & _refs_of(job):
            fail(f"job {job_id} must not read the staging database secrets: only the stage job may")
    for job_id, job in workflow["jobs"].items():
        if job_id in DELIVERY_JOBS and isinstance(job, dict):
            _check_job(fail, job_id, job)
