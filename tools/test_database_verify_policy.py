import unittest
from pathlib import Path

import check_workflow_policy as policy

ROOT = Path(__file__).resolve().parents[1]
NAME = "verify-staging-database.yml"
WORKFLOW = (ROOT / ".github/workflows" / NAME).read_text(encoding="utf-8")

# (original text, replacement, expected fragment of the violation). Each case breaks one property of the read-only verification.
MUTATIONS = (
    ("on:\n  workflow_dispatch:\n", "on:\n  workflow_dispatch:\n  push:\n", "manual dispatch only"),
    ("on:\n  workflow_dispatch:\n", "on:\n  pull_request:\n", "manual dispatch only"),
    ("on:\n  workflow_dispatch:\n", "on:\n  workflow_dispatch:\n    inputs:\n      url:\n        type: string\n", "without input"),
    ("permissions:\n  contents: read\n\nconcurrency", "permissions:\n  contents: read\n  id-token: write\n\nconcurrency",
     "top-level contents read"),
    ("cancel-in-progress: false", "cancel-in-progress: true", "serialization of the delivery chain"),
    ("group: etaye-staging-delivery", "group: another", "serialization of the delivery chain"),
    ("    environment: staging\n", "    environment: production\n", "bound to the environment staging"),
    ("    environment: staging\n", "", "bound to the environment staging"),
    ("    permissions:\n      contents: read\n    runs-on", "    permissions:\n      contents: read\n      id-token: write\n    runs-on",
     "exactly contents: read"),
    ("    timeout-minutes: 10\n", "    timeout-minutes: 60\n", "approved runner and timeout"),
    ("    runs-on: ubuntu-24.04\n", "    runs-on: self-hosted\n", "approved runner and timeout"),
    ("        run: bash tools/verify_staging_database.sh\n", "        run: bash tools/verify_staging_database.sh; env\n",
     "steps differ from the approved records"),
    ("          STAGING_DB_ADMIN_URL: ${{ secrets.STAGING_DB_ADMIN_URL }}\n",
     "          STAGING_DB_ADMIN_URL: ${{ secrets.STAGING_DB_ADMIN_URL }}\n          OTHER: ${{ secrets.STAGING_DB_ADMIN_URL }}\n",
     "steps differ from the approved records"),
    ("          STAGING_DB_ADMIN_URL: ${{ secrets.STAGING_DB_ADMIN_URL }}\n",
     "          STAGING_DB_ADMIN_URL: ${{ secrets.STAGING_DB_ADMIN_URL }}\n          EXTRA: ${{ secrets.AZURE_CLIENT_SECRET }}\n",
     "may read only the two staging database secrets"),
    ("          path: ${{ runner.temp }}/preflight-evidence.json\n", "          path: ${{ runner.temp }}\n",
     "steps differ from the approved records"),
    ("  verify:\n    name:", "  other:\n    name:", "exactly one job, verify"),
)


def problems(text, name=NAME):
    return policy.check_workflow(name, text)


class DatabaseVerifyPolicyTest(unittest.TestCase):
    def test_the_repository_workflow_satisfies_the_policy(self):
        self.assertEqual(problems(WORKFLOW), [])

    def test_every_mutation_is_rejected_with_its_reason(self):
        for original, replacement, expected in MUTATIONS:
            with self.subTest(expected=expected, original=original.strip()[:50]):
                self.assertIn(original, WORKFLOW)
                self.assertTrue(
                    any(expected in item for item in problems(WORKFLOW.replace(original, replacement, 1))), expected
                )

    def test_the_staging_environment_stays_reserved_to_its_approved_workflows(self):
        found = problems(WORKFLOW, "package.yml")
        self.assertTrue(any("environment staging, which is reserved" in item for item in found), found)

    def test_the_other_staging_workflows_do_not_gain_the_database_secrets_by_accident(self):
        for name in ("verify-staging-identity.yml", "deliver-staging.yml"):
            text = (ROOT / ".github/workflows" / name).read_text(encoding="utf-8")
            self.assertEqual(problems(text, name), [])


if __name__ == "__main__":
    unittest.main()
