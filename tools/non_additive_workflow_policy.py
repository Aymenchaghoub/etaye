"""Rules for .github/workflows/stage-staging-non-additive.yml (D-84 step 4 / Option 2, UD-143).

The workflow stages and optionally promotes a non-additive staging release only with:
- manual `workflow_dispatch` on protected `main`, serialized on `etaye-staging-delivery`;
- minimal `staging` identity and read-only verification before signing in;
- zero DB write URLs (only `STAGING_SMOKE_PASSWORD` is read in `secrets`);
- every step pinned by exact structure and script SHA-256.
"""

from delivery_workflow_policy import step_record

NON_ADDITIVE_WORKFLOW = "stage-staging-non-additive.yml"
NON_ADDITIVE_CONCURRENCY = {"group": "etaye-staging-delivery", "cancel-in-progress": "false"}
NON_ADDITIVE_WORKFLOW_KEYS = {"name", "on", "permissions", "concurrency", "jobs"}
NON_ADDITIVE_JOB_KEYS = {"name", "if", "needs", "environment", "permissions", "runs-on", "timeout-minutes", "steps"}
REF_GUARD = "github.ref == 'refs/heads/main' && github.ref_protected"
NON_ADDITIVE_INPUTS = {
    "release_run": {"type": "string", "required": "true"},
    "source_sha": {"type": "string", "required": "true"},
    "migration_receipt": {"type": "string", "required": "true"},
    "promote": {"type": "boolean", "required": "false", "default": "false"},
}
NON_ADDITIVE_JOBS = {
    "verify": (REF_GUARD, None, None, {"contents": "read", "actions": "read", "attestations": "read"}),
    "stage": (REF_GUARD, "verify", "staging", {"contents": "read", "id-token": "write"}),
}
NON_ADDITIVE_RUNNER = "ubuntu-24.04"
NON_ADDITIVE_TIMEOUTS = {"verify": "15", "stage": "15"}
ALLOWED_SECRET_REFS = {"STAGING_SMOKE_PASSWORD"}

NON_ADDITIVE_STEPS = {
    "verify": [
        {"with": {"persist-credentials": "false"}, "uses": "actions/checkout"},
        {
            "name": "Check publication workflow identity and verify release attestations",
            "env": {
                "GH_TOKEN": "${{ github.token }}",
                "RELEASE_RUN": "${{ inputs.release_run }}",
                "RELEASE_SHA": "${{ inputs.source_sha }}",
            },
            "run": "8a168335380badac8afadd317536fdb63c9b71a1888f43047e36df0062db37df",
        },
        {
            "name": "Retain the verified staging input",
            "with": {
                "name": "non-additive-deployment-input",
                "path": "${{ runner.temp }}/release/published-manifest.json",
                "retention-days": "1",
                "if-no-files-found": "error",
            },
            "uses": "actions/upload-artifact",
        },
    ],
    "stage": [
        {"with": {"persist-credentials": "false", "fetch-depth": "0"}, "uses": "actions/checkout"},
        {
            "with": {
                "name": "non-additive-deployment-input",
                "path": "${{ runner.temp }}/release",
                "digest-mismatch": "error",
            },
            "uses": "actions/download-artifact",
        },
        {
            "name": "Verify signed v2 receipt, stage candidate and run authenticated smoke",
            "env": {
                "AZURE_CLIENT_ID": "${{ vars.AZURE_CLIENT_ID }}",
                "AZURE_TENANT_ID": "${{ vars.AZURE_TENANT_ID }}",
                "AZURE_SUBSCRIPTION_ID": "${{ vars.AZURE_SUBSCRIPTION_ID }}",
                "AZURE_CONFIG_DIR": "${{ runner.temp }}/azure",
                "RELEASE_SHA": "${{ inputs.source_sha }}",
                "ETAYE_MIGRATION_RECEIPT": "${{ inputs.migration_receipt }}",
                "ETAYE_STAGING_MIGRATION_PUBLIC_KEY": "${{ vars.STAGING_MIGRATION_PUBLIC_KEY }}",
                "ETAYE_STAGING_DELIVERY_LOCK": "${{ vars.STAGING_DELIVERY_LOCK }}",
                "ETAYE_NON_ADDITIVE_PROMOTE": "${{ inputs.promote }}",
                "ETAYE_SMOKE_USER": "${{ vars.STAGING_SMOKE_USER }}",
                "ETAYE_SMOKE_PASSWORD": "${{ secrets.STAGING_SMOKE_PASSWORD }}",
            },
            "run": "942f1e9d99b6e0c729ba3a6a11901b7e23776806a3f3af7da878815ef1af901b",
        },
        {
            "name": "Record a failed outcome when the wrapper did not run",
            "if": "always()",
            "env": {"RELEASE_SHA": "${{ inputs.source_sha }}"},
            "run": "a6aad85bc6690356afccf39807bd1689482bfa56e5c72a62e096e6a8937cf89b",
        },
        {
            "name": "Retain the non-additive staging evidence",
            "if": "always()",
            "with": {
                "name": "staging-non-additive-evidence-${{ github.run_attempt }}",
                "path": (
                    "${{ runner.temp }}/non-additive-delivery-evidence.json\n"
                    "${{ runner.temp }}/demo-revision-evidence.json\n"
                    "${{ runner.temp }}/smoke-evidence.json\n"
                ),
                "retention-days": "7",
                "if-no-files-found": "warn",
            },
            "uses": "actions/upload-artifact",
        },
    ],
}


def _check_inputs(dispatch):
    if not isinstance(dispatch, dict) or set(dispatch) != {"inputs"} or not isinstance(dispatch["inputs"], dict):
        return False
    contract = {
        key: {field: str(value) for field, value in spec.items() if field != "description"}
        for key, spec in dispatch["inputs"].items() if isinstance(spec, dict)
    }
    return contract == NON_ADDITIVE_INPUTS


def check_non_additive_workflow(fail, workflow, triggers, declared_refs):
    """Rules of the Option 2 manual non-additive staging workflow, reported through `fail`."""
    if set(triggers) != {"workflow_dispatch"} or not _check_inputs(triggers.get("workflow_dispatch")):
        fail("non-additive staging must be manual workflow_dispatch only with release_run, source_sha, migration_receipt and promote (default false)")
    if workflow.get("permissions") != {"contents": "read"}:
        fail("non-additive staging requires top-level contents read")
    if set(workflow) - NON_ADDITIVE_WORKFLOW_KEYS:
        fail(f"non-additive staging uses a top-level key outside the approved ones: {sorted(set(workflow) - NON_ADDITIVE_WORKFLOW_KEYS)}")
    if workflow.get("concurrency") != NON_ADDITIVE_CONCURRENCY:
        fail("non-additive staging must share the etaye-staging-delivery concurrency group without cancellation")
    if set(workflow["jobs"]) != set(NON_ADDITIVE_JOBS):
        fail("non-additive staging must have exactly the verify and stage jobs")
    if declared_refs - ALLOWED_SECRET_REFS:
        fail(f"non-additive staging may read only {sorted(ALLOWED_SECRET_REFS)}, found {sorted(declared_refs - ALLOWED_SECRET_REFS)}")
    for job_id, job in workflow["jobs"].items():
        if job_id not in NON_ADDITIVE_JOBS or not isinstance(job, dict):
            continue
        where = f"job {job_id}"
        condition, needs, environment, permissions = NON_ADDITIVE_JOBS[job_id]
        if set(job) - NON_ADDITIVE_JOB_KEYS:
            fail(f"{where} uses a key outside the approved ones: {sorted(set(job) - NON_ADDITIVE_JOB_KEYS)}")
        if job.get("if") != condition:
            fail(f"{where} must run only on protected main")
        if job.get("needs") != needs:
            fail(f"{where} must keep its approved dependencies")
        if job.get("environment") != environment:
            fail(f"{where} must be bound to {environment or 'no environment'}")
        if job.get("permissions") != permissions:
            fail(f"{where} must request exactly its approved permissions")
        if job.get("runs-on") != NON_ADDITIVE_RUNNER or str(job.get("timeout-minutes")) != NON_ADDITIVE_TIMEOUTS[job_id]:
            fail(f"{where} must keep its approved runner and timeout")
        steps = [step_record(step) if isinstance(step, dict) else step for step in job.get("steps") or []]
        if steps != NON_ADDITIVE_STEPS[job_id]:
            fail(f"{where} steps differ from the approved records: no step may be added, removed, moved or edited")
