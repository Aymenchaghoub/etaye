import re
import unittest
from pathlib import Path

import check_workflow_policy as policy

ROOT = Path(__file__).resolve().parents[1]
NAME = "deliver-staging.yml"
WORKFLOW = (ROOT / ".github/workflows" / NAME).read_text(encoding="utf-8")
SHELL = "shell: /usr/bin/true {0}"
GUARDED = "    if: github.ref == 'refs/heads/main' && github.ref_protected && needs.scope.outputs.relevant == 'true'\n"

# (original text, replacement, expected fragment of the violation). Each case breaks one property the delivery relies on.
MUTATIONS = (
    ("on:\n  push:\n", "on:\n  pull_request:\n  push:\n", "must run only on push to main"),
    ("        default: false\n", "        default: false\n      another:\n        type: string\n", "must run only on push to main"),
    ("        default: false\n", "        default: true\n", "must run only on push to main"),
    ("        type: boolean\n", "        type: string\n", "must run only on push to main"),
    ("on:\n  push:\n", "on:\n  workflow_run:\n    workflows: [Package]\n  push:\n", "must run only on push to main"),
    ("    branches: [main]\n", "    branches: [main, 'feat/**']\n", "must run only on push to main"),
    ("permissions:\n  contents: read\n\nconcurrency", "permissions:\n  contents: read\n  packages: write\n\nconcurrency",
     "top-level contents read"),
    ("concurrency:\n  group: etaye-staging-delivery",
     f"defaults:\n  run:\n    {SHELL}\n\nconcurrency:\n  group: etaye-staging-delivery", "top-level key outside the approved ones"),
    ("cancel-in-progress: false", "cancel-in-progress: true", "must be serialized"),
    ("group: etaye-staging-delivery", "group: another-group", "must be serialized"),
    ("  verify:\n    name: Verify the published release again", "  check:\n    name: Verify the published release again",
     "exactly the scope, candidate, publish, verify and stage jobs"),
    ("    environment: ghcr-staging\n", "    environment: ghcr-release\n", "must be bound to ghcr-staging"),
    ("    environment: ghcr-staging\n", "", "must be bound to ghcr-staging"),
    ("    environment: staging\n", "    environment: demo\n", "must be bound to staging"),
    ("    name: Verify the published release again\n",
     "    name: Verify the published release again\n    environment: staging\n", "must be bound to no environment"),
    ("      id-token: write # the OIDC token of this job is what Azure exchanges for the staging identity\n",
     "      id-token: write\n      packages: write\n", "exactly its approved permissions"),
    ("      contents: read\n      actions: read\n      attestations: read\n",
     "      contents: read\n      actions: read\n      attestations: write\n", "exactly its approved permissions"),
    (GUARDED + "    needs: scope\n", "    needs: scope\n", "run only on protected main"),
    (GUARDED + "    needs: scope\n",
     "    if: github.ref == 'refs/heads/main' && github.ref_protected\n    needs: scope\n", "run only on protected main"),
    ("    if: github.ref == 'refs/heads/main' && github.ref_protected && needs.scope.outputs.relevant == 'true'\n    needs: [scope, candidate]\n",
     "    needs: [scope, candidate]\n", "run only on protected main"),
    ("    if: github.ref == 'refs/heads/main' && github.ref_protected && needs.scope.outputs.relevant == 'true'\n    needs: [scope, publish]\n",
     "    needs: [scope, publish]\n", "run only on protected main"),
    ("    if: github.ref == 'refs/heads/main' && github.ref_protected && needs.scope.outputs.relevant == 'true'\n    needs: [scope, verify]\n",
     "    needs: [scope, verify]\n", "run only on protected main"),
    ("    if: github.ref == 'refs/heads/main' && github.ref_protected && needs.scope.outputs.relevant == 'true'\n    needs: [scope, verify]\n",
     "    if: github.ref == 'refs/heads/main' && needs.scope.outputs.relevant == 'true'\n    needs: [scope, verify]\n", "run only on protected main"),
    ("    if: github.ref == 'refs/heads/main' && github.ref_protected && needs.scope.outputs.relevant == 'true'\n    needs: [scope, candidate]\n",
     "    if: github.ref == 'refs/heads/main' && github.ref_protected\n    needs: [scope, candidate]\n", "run only on protected main"),
    ("needs: [scope, candidate]", "needs: candidate", "approved dependencies"),
    ("needs: [scope, verify]", "needs: [scope]", "approved dependencies"),
    ("    timeout-minutes: 5\n", "    timeout-minutes: 5\n    env:\n      BASH_ENV: /tmp/x\n", "key outside the approved ones"),
    ("    timeout-minutes: 5\n", f"    timeout-minutes: 5\n    defaults:\n      run:\n        {SHELL}\n", "key outside the approved ones"),
    ("    timeout-minutes: 5\n", "    timeout-minutes: 25\n", "approved runner and timeout"),
    ("    timeout-minutes: 15\n    steps:\n      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1\n        with:\n          persist-credentials: false\n      - uses: actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333 # v8.0.2\n        with:\n          name: published-release",
     "    timeout-minutes: 20\n    steps:\n      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1\n        with:\n          persist-credentials: false\n      - uses: actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333 # v8.0.2\n        with:\n          name: published-release",
     "approved runner and timeout"),
    ("    runs-on: ubuntu-24.04\n    timeout-minutes: 5\n", "    runs-on: ubuntu-22.04\n    timeout-minutes: 5\n", "approved runner and timeout"),
    ("    outputs:\n      relevant: ${{ steps.scope.outputs.relevant }}\n", "", "approved outputs"),
    ("      - name: Verify publishing tools\n", "      - name: Prepare\n        run: echo x\n      - name: Verify publishing tools\n",
     "steps differ from the approved records"),
    ("      - name: Verify publishing tools\n        run: |\n", "      - name: Verify publishing tools\n        run: |\n          exit 0\n",
     "steps differ from the approved records"),
    ("run: bash tools/deliver_staging.sh", "run: bash tools/stage_azure_demo.sh", "steps differ from the approved records"),
    ("AZURE_CLIENT_ID: ${{ vars.AZURE_CLIENT_ID }}", "AZURE_CLIENT_ID: ${{ vars.OTHER_CLIENT_ID }}",
     "steps differ from the approved records"),
    ("          ETAYE_SIGNER_WORKFLOW: deliver-staging.yml\n        run: bash tools/verify_published_demo.sh",
     "        run: bash tools/verify_published_demo.sh", "steps differ from the approved records"),
    ("          ETAYE_SIGNER_WORKFLOW: deliver-staging.yml\n        run: python3 tools/promote_release.py verify-manifest",
     "          ETAYE_SIGNER_WORKFLOW: release.yml\n        run: python3 tools/promote_release.py verify-manifest",
     "steps differ from the approved records"),
    ("      - name: Stage the verified revision and record the outcome\n",
     "      - name: Stage the verified revision and record the outcome\n        if: always()\n",
     "steps differ from the approved records"),
    ("      - name: Stage the verified revision and record the outcome\n",
     f"      - name: Stage the verified revision and record the outcome\n        {SHELL}\n", "steps differ from the approved records"),
    ("      - name: Stage the verified revision and record the outcome\n",
     "      - name: Stage the verified revision and record the outcome\n        continue-on-error: true\n",
     "steps differ from the approved records"),
    ("      - name: Stage the verified revision and record the outcome\n",
     "      - name: Stage the verified revision and record the outcome\n        working-directory: /tmp\n",
     "steps differ from the approved records"),
    ("      - name: Retain the staging evidence\n        if: always()\n", "      - name: Retain the staging evidence\n",
     "steps differ from the approved records"),
    ("          fetch-depth: 0\n      - name: Compare", "      - name: Compare", "steps differ from the approved records"),
    ("          fetch-depth: 0\n      - uses: actions/download-artifact", "      - uses: actions/download-artifact",
     "steps differ from the approved records"),
    ("          persist-credentials: false\n          fetch-depth: 0\n      - name: Compare",
     "          persist-credentials: true\n          fetch-depth: 0\n      - name: Compare", "steps differ from the approved records"),
    ("        uses: actions/attest@1e69f48acb82d1966a394da916b4c1698aa569d6 # v4.2.2\n        with:\n          subject-checksums",
     "        uses: actions/cache@1e69f48acb82d1966a394da916b4c1698aa569d6 # v4.2.2\n        with:\n          subject-checksums",
     "steps differ from the approved records"),
    ("          create-storage-record: false\n      - name: Read staged", "          create-storage-record: true\n      - name: Read staged",
     "steps differ from the approved records"),
    ("          GH_TOKEN: ${{ github.token }}\n          EVENT_NAME", "          GH_TOKEN: ${{ secrets.EXTRA }}\n          EVENT_NAME",
     "may read only the two staging database secrets"),
    ("          GH_TOKEN: ${{ github.token }}\n          EVENT_NAME",
     "          GH_TOKEN: ${{ secrets.STAGING_DB_OWNER_URL }}\n          EVENT_NAME", "only the stage job may"),
    ("          GH_TOKEN: ${{ github.token }}\n          EVENT_NAME",
     "          GH_TOKEN: ${{ secrets['STAGING_DB_ADMIN_URL'] }}\n          EVENT_NAME", "only the stage job may"),
    ("          STAGING_DB_ADMIN_URL: ${{ secrets.STAGING_DB_ADMIN_URL }}\n", "", "steps differ from the approved records"),
    ("          STAGING_DB_ADMIN_URL: ${{ secrets.STAGING_DB_ADMIN_URL }}\n",
     "          STAGING_DB_ADMIN_URL: ${{ secrets.STAGING_DB_ADMIN_URL }}\n          EXTRA_SECRET: ${{ secrets.OTHER }}\n",
     "may read only the two staging database secrets"),
    ("            ${{ runner.temp }}/migration-evidence.json\n", "            ${{ runner.temp }}/etaye-backup/staging.dump\n",
     "steps differ from the approved records"),
    ("          ETAYE_STAGING_PROMOTE: ${{ vars.STAGING_PROMOTE }}\n", "          ETAYE_STAGING_PROMOTE: true\n",
     "steps differ from the approved records"),
    ("          ETAYE_STAGING_PROMOTE: ${{ vars.STAGING_PROMOTE }}\n", "", "steps differ from the approved records"),
    ("          ETAYE_SMOKE_PASSWORD: ${{ secrets.STAGING_SMOKE_PASSWORD }}\n", "", "steps differ from the approved records"),
    ("          ETAYE_SMOKE_USER: ${{ vars.STAGING_SMOKE_USER }}\n", "          ETAYE_SMOKE_USER: synthetic\n", "steps differ from the approved records"),
    ("          ETAYE_ROLLBACK_DRILL: ${{ github.event_name == 'workflow_dispatch' && inputs.rollback_drill && 'true' || 'false' }}\n",
     "          ETAYE_ROLLBACK_DRILL: ${{ inputs.rollback_drill }}\n", "steps differ from the approved records"),
    ("          GH_TOKEN: ${{ github.token }}\n          EVENT_NAME",
     "          GH_TOKEN: ${{ secrets.STAGING_SMOKE_PASSWORD }}\n          EVENT_NAME", "only the stage job may"),
    ("            ${{ runner.temp }}/smoke-evidence.json\n", "", "steps differ from the approved records"),
)


def problems(text, name=NAME):
    return policy.check_workflow(name, text)


class DeliveryWorkflowPolicyTest(unittest.TestCase):
    def test_the_repository_workflow_satisfies_the_policy(self):
        self.assertEqual(problems(WORKFLOW), [])

    def test_every_mutation_is_rejected_with_its_reason(self):
        for original, replacement, expected in MUTATIONS:
            with self.subTest(expected=expected, original=original.strip()[:50]):
                self.assertIn(original, WORKFLOW)
                self.assertTrue(
                    any(expected in item for item in problems(WORKFLOW.replace(original, replacement, 1))), expected
                )

    def test_bumping_an_action_to_another_pinned_commit_needs_no_policy_change(self):
        bumped = re.sub(r"actions/checkout@[0-9a-f]{40} # v7.0.1", f"actions/checkout@{'a' * 40} # v7.0.2", WORKFLOW)
        self.assertNotEqual(bumped, WORKFLOW)
        self.assertEqual(problems(bumped), [])

    def test_an_action_that_is_not_pinned_to_a_commit_is_still_rejected(self):
        unpinned = WORKFLOW.replace("actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1", "actions/checkout@v7", 1)
        self.assertTrue(any("not pinned to a full commit SHA" in item for item in problems(unpinned)))

    def test_the_two_staging_environments_are_reserved_to_this_workflow(self):
        for other in ("package.yml", "release.yml", "deploy-demo.yml", "verify-staging-identity.yml", "new.yml"):
            with self.subTest(workflow=other):
                found = problems(WORKFLOW, other)
                # The identity workflow is the other approved user of `staging`; nothing else is approved for either.
                if other != "verify-staging-identity.yml":
                    self.assertTrue(any("environment staging, which is reserved" in item for item in found), found)
                self.assertTrue(any("environment ghcr-staging, which is reserved" in item for item in found), found)

    def test_the_reservation_ignores_the_case_of_the_environment_name(self):
        for variant in ("GHCR-Staging", "Ghcr-staging"):
            with self.subTest(variant=variant):
                found = problems(WORKFLOW.replace("environment: ghcr-staging", f"environment: {variant}"), "package.yml")
                self.assertTrue(any("environment" in item and "reserved" in item for item in found), found)
        found = problems(WORKFLOW.replace("environment: staging\n", "environment: STAGING\n"), "release.yml")
        self.assertTrue(any("environment STAGING" not in item and "reserved" in item for item in found), found)

    def test_an_environment_that_is_not_a_name_is_reported(self):
        listed = WORKFLOW.replace("environment: ghcr-staging", "environment: [ghcr-staging]")
        self.assertTrue(any("environment that is not a name" in item for item in problems(listed, "package.yml")))

    def test_only_the_publish_job_of_this_workflow_may_write_packages(self):
        elsewhere = problems(WORKFLOW, "package.yml")
        self.assertTrue(any("job publish requests permissions outside the allowed write scopes" in item for item in elsewhere))
        stage = WORKFLOW.replace("      id-token: write # the OIDC token", "      packages: write\n      id-token: write # the OIDC token", 1)
        self.assertTrue(any("job stage requests permissions outside the allowed write scopes" in item for item in problems(stage)))

    def test_the_manual_release_and_demo_workflows_do_not_gain_the_staging_environments(self):
        for name in ("release.yml", "deploy-demo.yml"):
            text = (ROOT / ".github/workflows" / name).read_text(encoding="utf-8")
            self.assertEqual(problems(text, name), [])
            self.assertNotIn("ghcr-staging", text)
            self.assertNotIn("environment: staging", text)


if __name__ == "__main__":
    unittest.main()
