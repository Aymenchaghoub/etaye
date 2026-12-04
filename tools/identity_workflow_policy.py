"""Rules for .github/workflows/verify-staging-identity.yml (story 11.2, AT-047).

The workflow signs in to Azure with the OIDC token of its job, so the policy fixes what can ask for that token: three
jobs of known shape, `id-token` only on them, the environment of each, and the exact `run` text of each step pinned by digest.
The script file those steps call is reviewed as code and tested with stand-ins (tools/test_verify_staging_identity.py).
"""

from database_verify_policy import DATABASE_VERIFY_WORKFLOW
from delivery_workflow_policy import DELIVERY_WORKFLOW
from non_additive_workflow_policy import NON_ADDITIVE_WORKFLOW
from workflow_pinned_steps import check_pinned_steps

IDENTITY_WORKFLOW = "verify-staging-identity.yml"
IDENTITY_INPUTS = {
    "tenant_id": {"type": "string", "required": "true"},
    "staging_client_id": {"type": "string", "required": "true"},
    "demo_client_id": {"type": "string", "required": "true"},
    "include_other_environment": {"type": "boolean", "default": "false"},
}
# The environment `staging` signs in to Azure and `ghcr-staging` publishes images. The federated credential binds the
# environment, not a workflow, so no other workflow may use them until its story adds it here, in the same reviewed
# commit as its own rules.
RESERVED_ENVIRONMENTS = {
    "staging": {IDENTITY_WORKFLOW, DELIVERY_WORKFLOW, DATABASE_VERIFY_WORKFLOW, NON_ADDITIVE_WORKFLOW},
    "ghcr-staging": {DELIVERY_WORKFLOW},
}
IDENTITY_WORKFLOW_KEYS = {"name", "on", "permissions", "concurrency", "jobs"}
IDENTITY_JOB_KEYS = {"name", "if", "environment", "permissions", "runs-on", "timeout-minutes", "steps"}
# job id -> (environment or None, expected condition or None)
IDENTITY_JOBS = {
    "staging": ("staging", None),
    "no_environment": (None, None),
    "other_environment": ("ghcr-release", "inputs.include_other_environment"),
}
IDENTITY_PERMISSIONS = {"contents": "read", "id-token": "write"}
# Pinned run steps (see workflow_pinned_steps): the approved environment and digest of each.
_REFUSED_ENV = {
    "AZURE_CLIENT_ID": "${{ inputs.staging_client_id }}",
    "AZURE_TENANT_ID": "${{ inputs.tenant_id }}",
    "AZURE_CONFIG_DIR": "${{ runner.temp }}/azure",
}
_REFUSED_DIGEST = "d2065a15a3f07847f5846feefcf88858cbce8afd38ef14b47ca65ac416586939"
IDENTITY_PINNED_STEPS = {
    "staging": ({
        "name": "Verify the staging identity and refuse the demo identity",
        "env": {
            "AZURE_CLIENT_ID": "${{ vars.AZURE_CLIENT_ID }}",
            "AZURE_TENANT_ID": "${{ vars.AZURE_TENANT_ID }}",
            "AZURE_SUBSCRIPTION_ID": "${{ vars.AZURE_SUBSCRIPTION_ID }}",
            "DEMO_CLIENT_ID": "${{ inputs.demo_client_id }}",
            "INPUT_CLIENT_ID": "${{ inputs.staging_client_id }}",
            "INPUT_TENANT_ID": "${{ inputs.tenant_id }}",
            "AZURE_CONFIG_DIR": "${{ runner.temp }}/azure",
        },
        "digest": "3c3eee63a651b8d9bbb7fb189f2fac7c90a8ed1ae58322ba9805c19b673fa829",
    },),
    "no_environment": ({"name": "Refuse the staging identity", "env": _REFUSED_ENV, "digest": _REFUSED_DIGEST},),
    "other_environment": ({"name": "Refuse the staging identity", "env": _REFUSED_ENV, "digest": _REFUSED_DIGEST},),
}


def _check_checkout(fail, where, step):
    expected = {"uses", "with"}
    if (not isinstance(step, dict) or set(step) != expected or not str(step["uses"]).startswith("actions/checkout@")
            or step["with"] != {"persist-credentials": "false"}):
        fail(f"{where} must start with the pinned checkout that does not persist credentials, and nothing else before "
             "the pinned step")


def _check_job(fail, job_id, job):
    where = f"job {job_id}"
    environment, condition = IDENTITY_JOBS[job_id]
    if set(job) - IDENTITY_JOB_KEYS:
        fail(f"{where} uses a key outside the approved ones: {sorted(set(job) - IDENTITY_JOB_KEYS)}")
    if job.get("permissions") != IDENTITY_PERMISSIONS:
        fail(f"{where} must request exactly contents: read and id-token: write, the token of its own job")
    if job.get("environment") != environment:
        fail(f"{where} must be bound to {environment or 'no environment'}: that is what the proof tests")
    if job.get("if") != condition:
        fail(f"{where} has an unexpected condition: only other_environment is opt-in")
    steps = job.get("steps") if isinstance(job.get("steps"), list) else []
    _check_checkout(fail, where, steps[0] if steps else None)
    check_pinned_steps(
        fail, where, steps[1:], IDENTITY_PINNED_STEPS[job_id],
        "must keep the approved environment: the identifiers it signs in with",
    )


def check_staging_reserved(fail, name, workflow):
    for job_id, job in workflow["jobs"].items():
        environment = job.get("environment") if isinstance(job, dict) else None
        environment = environment.get("name") if isinstance(environment, dict) else environment
        if environment is not None and not isinstance(environment, str):
            fail(f"job {job_id} has an environment that is not a name: the reservation of the staging environments cannot be checked")
            continue
        # GitHub treats environment names as case-insensitive: `GHCR-Staging` is the same environment.
        allowed = RESERVED_ENVIRONMENTS.get(environment.lower()) if isinstance(environment, str) else None
        if allowed is not None and name not in allowed:
            fail(f"job {job_id} uses the environment {environment}, which is reserved for {sorted(allowed)}")


def check_identity_workflow(fail, workflow, triggers, declared_refs):
    """Rules of the identity verification workflow, reported through `fail`."""
    dispatch = triggers.get("workflow_dispatch") or {}
    inputs = dispatch.get("inputs", {}) if isinstance(dispatch, dict) else {}
    contract = {
        key: {field: value for field, value in spec.items() if field != "description"}
        for key, spec in inputs.items() if isinstance(spec, dict)
    }
    if set(triggers) != {"workflow_dispatch"} or contract != IDENTITY_INPUTS:
        fail("identity verification must be manual with the approved identifier inputs")
    if workflow.get("permissions") != {"contents": "read"}:
        fail("identity verification requires top-level contents read")
    if set(workflow) - IDENTITY_WORKFLOW_KEYS:
        fail(f"identity verification uses a top-level key outside the approved ones: "
             f"{sorted(set(workflow) - IDENTITY_WORKFLOW_KEYS)}")
    if workflow.get("concurrency") != {"group": "etaye-staging-identity", "cancel-in-progress": "false"}:
        fail("identity verification must be serialized without cancelling a running proof")
    if set(workflow["jobs"]) != set(IDENTITY_JOBS):
        fail("identity verification must have exactly the staging, no_environment and other_environment jobs")
    if declared_refs:
        fail("identity verification must not read repository secrets")
    for job_id, job in workflow["jobs"].items():
        if job_id in IDENTITY_JOBS and isinstance(job, dict):
            _check_job(fail, job_id, job)
