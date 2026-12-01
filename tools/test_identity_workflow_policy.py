import unittest
from pathlib import Path

import check_workflow_policy as policy

ROOT = Path(__file__).resolve().parents[1]
NAME = "verify-staging-identity.yml"
WORKFLOW = (ROOT / ".github/workflows" / NAME).read_text(encoding="utf-8")
SHELL = "shell: /usr/bin/true {0}"

# (original text, replacement, expected fragment of the violation). Each case breaks one property the proof relies on.
MUTATIONS = (
    ("  workflow_dispatch:\n", "  push:\n  workflow_dispatch:\n", "must be manual"),
    ("          INPUT_CLIENT_ID: ${{ inputs.staging_client_id }}\n", "", "must keep the approved environment"),
    ("      tenant_id:\n        description: Azure tenant identifier\n        required: true",
     "      tenant_id:\n        description: Azure tenant identifier\n        required: false", "must be manual"),
    ("concurrency:\n  group: etaye-staging-identity", f"defaults:\n  run:\n    {SHELL}\n\nconcurrency:\n  group: etaye-staging-identity",
     "top-level key outside the approved ones"),
    ("permissions:\n  contents: read\n\nconcurrency", "permissions:\n  contents: read\n  id-token: write\n\nconcurrency",
     "top-level contents read"),
    ("cancel-in-progress: false", "cancel-in-progress: true", "must be serialized"),
    ("  other_environment:\n", "  other:\n", "exactly the staging, no_environment and other_environment jobs"),
    ("    environment: staging\n", "    environment: ghcr-release\n", "must be bound to staging"),
    ("    name: Refuse a job without an environment\n", "    name: Refuse a job without an environment\n    environment: staging\n",
     "must be bound to no environment"),
    ("      contents: read\n      id-token: write # the OIDC token of this job is what the proof exchanges with Azure\n",
     "      contents: write\n      id-token: write\n", "must request exactly"),
    ("    name: Federate as the staging identity\n", "    name: Federate as the staging identity\n    if: github.ref == 'refs/heads/main'\n",
     "unexpected condition"),
    ("    if: inputs.include_other_environment\n", "", "unexpected condition"),
    ("    name: Refuse a job without an environment\n", "    name: Refuse a job without an environment\n    needs: staging\n",
     "key outside the approved ones"),
    ("    name: Refuse a job without an environment\n", f"    name: Refuse a job without an environment\n    defaults:\n      run:\n        {SHELL}\n",
     "key outside the approved ones"),
    ("      - name: Refuse the staging identity\n", f"      - name: Refuse the staging identity\n        {SHELL}\n",
     "outside the approved ones"),
    ("      - name: Verify the staging identity and refuse the demo identity\n",
     "      - name: Verify the staging identity and refuse the demo identity\n        if: always()\n", "must not be conditional"),
    ("      - name: Refuse the staging identity\n", "      - name: Refuse the staging identity\n        working-directory: /tmp\n",
     "outside the approved ones"),
    ("      - name: Refuse the staging identity\n", "      - name: Refuse the staging identity\n        continue-on-error: true\n",
     "outside the approved ones"),
    ("      - name: Refuse the staging identity\n",
     "      - name: Refuse the staging identity\n        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1\n",
     "outside the approved ones"),
    ("    name: Refuse a job without an environment\n", "    name: Refuse a job without an environment\n    env:\n      BASH_ENV: /tmp/x\n",
     "key outside the approved ones"),
    ("        run: bash tools/verify_staging_identity.sh refused\n",
     "        run: |\n          # \\\n          bash tools/verify_staging_identity.sh refused\n", "script differs from the approved script"),
    ("      - name: Refuse the staging identity\n", "      - name: Prepare\n        run: echo x\n      - name: Refuse the staging identity\n",
     "exactly the approved steps"),
    ("run: bash tools/verify_staging_identity.sh refused", "run: bash tools/verify_staging_identity.sh positive",
     "script differs from the approved script"),
    ("run: bash tools/verify_staging_identity.sh positive", "run: bash tools/verify_staging_identity.sh refused",
     "script differs from the approved script"),
    ("AZURE_CLIENT_ID: ${{ inputs.staging_client_id }}", "AZURE_CLIENT_ID: ${{ inputs.demo_client_id }}",
     "must keep the approved environment"),
    ("          persist-credentials: false", "          persist-credentials: true", "must start with the pinned checkout"),
    ("AZURE_TENANT_ID: ${{ inputs.tenant_id }}", "AZURE_TENANT_ID: ${{ secrets.TENANT }}", "must not read repository secrets"),
)


def problems(text):
    return policy.check_workflow(NAME, text)


class IdentityWorkflowPolicyTest(unittest.TestCase):
    def test_the_repository_workflow_satisfies_the_policy(self):
        self.assertEqual(problems(WORKFLOW), [])

    def test_every_mutation_is_rejected_with_its_reason(self):
        for original, replacement, expected in MUTATIONS:
            with self.subTest(expected=expected, original=original.strip()[:40]):
                self.assertIn(original, WORKFLOW)
                self.assertTrue(
                    any(expected in item for item in problems(WORKFLOW.replace(original, replacement, 1))), expected
                )

    def test_the_environment_staging_is_reserved_to_the_listed_workflows(self):
        # The credential binds the environment, not a workflow: another workflow must not be able to request it.
        for text in (WORKFLOW, WORKFLOW.replace("    environment: staging\n", "    environment:\n      name: staging\n", 1)):
            found = policy.check_workflow("another-deployment.yml", text)
            self.assertTrue(any("reserved for" in item for item in found), found)

    def test_a_listed_workflow_may_use_the_environment_staging(self):
        self.assertFalse(any("reserved for" in item for item in problems(WORKFLOW)))

    def test_a_duplicated_key_is_rejected_instead_of_keeping_the_last_value(self):
        doubled = WORKFLOW.replace("permissions:\n  contents: read\n\nconcurrency",
                                   "permissions:\n  contents: write\npermissions:\n  contents: read\n\nconcurrency", 1)
        self.assertNotEqual(doubled, WORKFLOW)
        self.assertTrue(any("not valid YAML" in item for item in problems(doubled)))

    def test_a_second_run_step_in_any_job_is_rejected(self):
        # The same step twice must not pass because each copy matches an approved record.
        doubled = WORKFLOW.replace("        run: bash tools/verify_staging_identity.sh refused\n",
                                   "        run: bash tools/verify_staging_identity.sh refused\n"
                                   "      - name: Refuse the staging identity\n        run: bash tools/verify_staging_identity.sh refused\n", 1)
        self.assertNotEqual(doubled, WORKFLOW)
        self.assertTrue(any("exactly the approved steps" in item for item in problems(doubled)))


if __name__ == "__main__":
    unittest.main()
