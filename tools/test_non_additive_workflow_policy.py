import unittest
from pathlib import Path

import check_workflow_policy as policy

ROOT = Path(__file__).resolve().parents[1]
NAME = "stage-staging-non-additive.yml"
WORKFLOW = (ROOT / ".github/workflows" / NAME).read_text(encoding="utf-8")

MUTATIONS = (
    ("on:\n  workflow_dispatch:\n", "on:\n  push:\n    branches: [main]\n  workflow_dispatch:\n", "manual workflow_dispatch only"),
    ("        default: false\n", "        default: true\n", "manual workflow_dispatch only"),
    ("      promote:\n", "      extra:\n        type: string\n      promote:\n", "manual workflow_dispatch only"),
    ("permissions:\n  contents: read\n\nconcurrency:", "permissions:\n  contents: write\n\nconcurrency:", "top-level contents read"),
    ("group: etaye-staging-delivery", "group: other-group", "etaye-staging-delivery concurrency group"),
    ("cancel-in-progress: false", "cancel-in-progress: true", "etaye-staging-delivery concurrency group"),
    ("  verify:\n", "  other:\n", "exactly the verify and stage jobs"),
    ("    environment: staging\n", "    environment: demo\n", "must be bound to staging"),
    ("    name: Verify the published release\n", "    name: Verify the published release\n    environment: staging\n", "must be bound to no environment"),
    ("    if: github.ref == 'refs/heads/main' && github.ref_protected\n    needs: verify\n",
     "    needs: verify\n", "must run only on protected main"),
    ("      id-token: write\n", "      id-token: write\n      packages: write\n", "approved permissions"),
    ("    needs: verify\n", "    needs: []\n", "approved dependencies"),
    ("    timeout-minutes: 15\n    steps:\n      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1\n        with:\n          persist-credentials: false\n          fetch-depth: 0\n",
     "    timeout-minutes: 20\n    steps:\n      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1\n        with:\n          persist-credentials: false\n          fetch-depth: 0\n",
     "approved runner and timeout"),
    ("          ETAYE_SMOKE_PASSWORD: ${{ secrets.STAGING_SMOKE_PASSWORD }}\n",
     "          STAGING_DB_OWNER_URL: ${{ secrets.STAGING_DB_OWNER_URL }}\n          ETAYE_SMOKE_PASSWORD: ${{ secrets.STAGING_SMOKE_PASSWORD }}\n",
     "may read only ['STAGING_SMOKE_PASSWORD']"),
    ("        run: bash tools/stage_non_additive.sh \"$RUNNER_TEMP/release/published-manifest.json\" \"$RELEASE_SHA\"\n",
     "        run: echo bypass\n", "steps differ from the approved records"),
)


class NonAdditiveWorkflowPolicyTest(unittest.TestCase):
    def test_the_option2_workflow_passes_all_policy_checks(self):
        self.assertEqual([], policy.check_workflow(NAME, WORKFLOW))

    def test_every_security_and_structure_mutation_is_rejected(self):
        for target, replacement, fragment in MUTATIONS:
            with self.subTest(fragment=fragment):
                mutated = WORKFLOW.replace(target, replacement, 1)
                self.assertNotEqual(mutated, WORKFLOW)
                problems = policy.check_workflow(NAME, mutated)
                self.assertTrue(any(fragment in p for p in problems), f"{fragment!r} missing in {problems}")

    def test_unapproved_defaults_env_and_extra_job_key_are_rejected(self):
        with_env = WORKFLOW.replace("concurrency:\n", "env:\n  BASH_ENV: /tmp/x\nconcurrency:\n", 1)
        self.assertTrue(any("top-level key outside" in p for p in policy.check_workflow(NAME, with_env)))
        with_wf_defaults = WORKFLOW.replace("concurrency:\n", "defaults:\n  run:\n    shell: bash\nconcurrency:\n", 1)
        self.assertTrue(any("top-level key outside" in p for p in policy.check_workflow(NAME, with_wf_defaults)))
        with_job_env = WORKFLOW.replace("    timeout-minutes: 15\n", "    env:\n      X: 1\n    timeout-minutes: 15\n", 1)
        self.assertTrue(any("key outside the approved" in p for p in policy.check_workflow(NAME, with_job_env)))
        with_job_defaults = WORKFLOW.replace("    timeout-minutes: 15\n", "    defaults:\n      run:\n        shell: bash\n    timeout-minutes: 15\n", 1)
        self.assertTrue(any("key outside the approved" in p for p in policy.check_workflow(NAME, with_job_defaults)))


if __name__ == "__main__":
    unittest.main()
