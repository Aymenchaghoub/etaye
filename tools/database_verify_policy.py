"""Rules for .github/workflows/verify-staging-database.yml (story 11.4).

The workflow holds the two database secrets of the environment `staging` and runs a read-only verification, so the policy fixes what
can read them: one manual trigger without input, one job bound to `staging` with a read-only token, and every step compared with its
approved record (the whole step, with the digest of the exact script text, as for the delivery chain).
"""

from delivery_workflow_policy import step_record

DATABASE_VERIFY_WORKFLOW = "verify-staging-database.yml"
VERIFY_CONCURRENCY = {"group": "etaye-staging-delivery", "cancel-in-progress": "false"}
VERIFY_WORKFLOW_KEYS = {"name", "on", "permissions", "concurrency", "jobs"}
VERIFY_JOB_KEYS = {"name", "environment", "permissions", "runs-on", "timeout-minutes", "steps"}
ALLOWED_SECRET_REFS = {"STAGING_DB_OWNER_URL", "STAGING_DB_ADMIN_URL"}
VERIFY_STEPS = (
    [{'with': {'persist-credentials': 'false'}, 'uses': 'actions/checkout'},
     {'name': 'Verify both connections, the privileges and the Flyway history (read-only)',
      'env': {'STAGING_DB_OWNER_URL': '${{ secrets.STAGING_DB_OWNER_URL }}',
              'STAGING_DB_ADMIN_URL': '${{ secrets.STAGING_DB_ADMIN_URL }}'},
      'run': '9fb7b1c0672bddf04b2227aa82e39a46255e2d94777e035c03018711ee529009'},
     {'name': 'Retain the verification evidence',
      'if': 'always()',
      'with': {'name': 'staging-database-verification-${{ github.run_attempt }}',
               'path': '${{ runner.temp }}/preflight-evidence.json',
               'retention-days': '7',
               'if-no-files-found': 'warn'},
      'uses': 'actions/upload-artifact'}]
)


def check_database_verify_workflow(fail, workflow, triggers, declared_refs):
    """Rules of the read-only database verification, reported through `fail`."""
    if set(triggers) != {"workflow_dispatch"} or triggers.get("workflow_dispatch") not in (None, {}, ""):
        fail("database verification must be manual dispatch only, without input")
    if workflow.get("permissions") != {"contents": "read"}:
        fail("database verification requires top-level contents read")
    if set(workflow) - VERIFY_WORKFLOW_KEYS:
        fail(f"database verification uses a top-level key outside the approved ones: {sorted(set(workflow) - VERIFY_WORKFLOW_KEYS)}")
    if workflow.get("concurrency") != VERIFY_CONCURRENCY:
        fail("database verification must share the serialization of the delivery chain without cancelling a run")
    if set(workflow["jobs"]) != {"verify"}:
        fail("database verification must have exactly one job, verify")
    if declared_refs - ALLOWED_SECRET_REFS:
        fail("database verification may read only the two staging database secrets")
    job = workflow["jobs"].get("verify")
    if not isinstance(job, dict):
        return
    if set(job) - VERIFY_JOB_KEYS:
        fail(f"job verify uses a key outside the approved ones: {sorted(set(job) - VERIFY_JOB_KEYS)}")
    if job.get("environment") != "staging":
        fail("job verify must be bound to the environment staging")
    if job.get("permissions") != {"contents": "read"}:
        fail("job verify must request exactly contents: read: it needs no OIDC token and writes nothing")
    if job.get("runs-on") != "ubuntu-24.04" or str(job.get("timeout-minutes")) != "10":
        fail("job verify must keep its approved runner and timeout")
    steps = [step_record(step) if isinstance(step, dict) else step for step in job.get("steps") or []]
    if steps != list(VERIFY_STEPS):
        fail("job verify steps differ from the approved records: no step may be added, removed, moved or edited")
