import tempfile
import textwrap
import unittest
from pathlib import Path

import check_workflow_policy as policy

ROOT = Path(__file__).resolve().parents[1]
SHA = "3d3c42e5aac5ba805825da76410c181273ba90b1"

GOOD = f"""\
name: Example
on:
  pull_request:
  push:
    branches: [main]
permissions:
  contents: read
concurrency:
  group: example-${{{{ github.ref }}}}
  cancel-in-progress: ${{{{ github.event_name == 'pull_request' }}}}
jobs:
  verify:
    name: API verify
    runs-on: ubuntu-24.04
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@{SHA} # v7.0.1
        with:
          persist-credentials: false
      - name: Run
        env:
          EVENT: ${{{{ github.event_name }}}}
        run: echo "$EVENT"
      - uses: actions/upload-artifact@{SHA} # v7.0.2
        with:
          name: evidence
          path: out
          retention-days: 7
"""


def problems(text, name="example.yml"):
    return policy.check_workflow(name, textwrap.dedent(text) if text.startswith("\n") else text)


def mutate(old, new):
    assert old in GOOD, old
    return GOOD.replace(old, new)


class WorkflowInvariantTest(unittest.TestCase):
    def assert_flags(self, text, fragment):
        found = problems(text)
        self.assertTrue(any(fragment in line for line in found), f"expected {fragment!r} in {found}")

    def test_valid_workflow_passes(self):
        self.assertEqual(problems(GOOD), [])

    def test_unpinned_action_is_rejected(self):
        self.assert_flags(mutate(f"actions/checkout@{SHA} # v7.0.1", "actions/checkout@v4"),
                          "not pinned to a full commit SHA")
        self.assert_flags(mutate(f"actions/checkout@{SHA} # v7.0.1", f"actions/checkout@{SHA[:39]}"),
                          "not pinned to a full commit SHA")

    def test_pin_without_a_version_comment_is_rejected(self):
        self.assert_flags(mutate(f"actions/checkout@{SHA} # v7.0.1", f"actions/checkout@{SHA}"),
                          "no version comment")
        self.assert_flags(mutate(f"actions/checkout@{SHA} # v7.0.1", f"actions/checkout@{SHA} # latest"),
                          "no version comment")

    def test_flow_mapping_action_reference_keeps_the_same_pin_rules(self):
        account = "example/sample-action"
        replace_step = f"      - {{uses: '{account}@v1'}}"
        text = mutate("      - name: Run", replace_step + "\n      - name: Run")
        self.assert_flags(text, "not pinned to a full commit SHA")
        pinned = text.replace(f"{account}@v1", f"{account}@{SHA}")
        self.assert_flags(pinned, "no version comment")
        pinned = pinned.replace(f"{account}@{SHA}'}}", f"{account}@{SHA}'}} # v1.2.3")
        self.assertEqual(problems(pinned), [])

    def test_scope_reference_is_checked_when_the_shell_call_continues_on_another_line(self):
        script = '        run: |\n          python3 tools/ci_scope.py \\\n            --event pull_request --scope sandbox\n'
        self.assert_flags(mutate('        run: echo "$EVENT"\n', script), "unknown scope 'sandbox'")

    def test_local_actions_need_no_pin(self):
        text = mutate("      - name: Run", "      - uses: ./.github/actions/local\n      - name: Run")
        self.assertEqual(problems(text), [])

    def test_dangerous_triggers_are_rejected(self):
        self.assert_flags(mutate("  pull_request:\n", "  pull_request_target:\n"), "pull_request_target")
        self.assert_flags(mutate("  pull_request:\n", "  workflow_run:\n"), "workflow_run")

    def test_missing_or_broad_top_level_permissions_are_rejected(self):
        self.assert_flags(mutate("permissions:\n  contents: read\n", ""), "missing top-level permissions")
        self.assert_flags(mutate("  contents: read\n", "  contents: write\n"), "top-level permissions grant more")
        self.assert_flags(mutate("permissions:\n  contents: read\n", "permissions: write-all\n"),
                          "top-level permissions grant more")

    def test_empty_top_level_permissions_are_valid(self):
        self.assertEqual(problems(mutate("permissions:\n  contents: read\n", "permissions: {}\n")), [])

    def test_invalid_permission_shape_reports_a_policy_failure(self):
        self.assert_flags(mutate("permissions:\n  contents: read\n", "permissions: [read]\n"),
                          "top-level permissions grant more")

    def test_job_write_scopes_are_limited(self):
        allowed = mutate("    timeout-minutes: 20\n",
                         "    timeout-minutes: 20\n    permissions:\n      contents: read\n      security-events: write\n")
        self.assertEqual(problems(allowed), [])
        for scope in ("contents", "pull-requests", "actions", "packages"):
            denied = mutate("    timeout-minutes: 20\n",
                            f"    timeout-minutes: 20\n    permissions:\n      {scope}: write\n")
            with self.subTest(scope=scope):
                self.assert_flags(denied, "outside the allowed write scopes")

    def test_release_requires_manual_opt_in_and_isolated_publication_permissions(self):
        workflow = (ROOT / ".github/workflows/release.yml").read_text(encoding="utf-8")
        self.assertEqual(problems(workflow, name="release.yml"), [])
        cases = [
            ("  workflow_dispatch:", "  push:\n  workflow_dispatch:", "only manual workflow_dispatch"),
            ("default: false", "default: true", "opt-in publication"),
            (policy.RELEASE_REF_GUARD, "github.ref == 'refs/heads/main'", "only run on protected main"),
            (" && inputs.publish", "", "expected publication gate"),
            ("environment: ghcr-release", "environment: other", "protected publishing environment"),
            ("needs: candidate", "needs: preflight", "verified candidate"),
            ("packages: write", "packages: read", "publishing permissions"),
            ("actions: read", "packages: write", "outside the allowed write scopes"),
            ("  contents: read", "  contents: write", "at workflow level"),
        ]
        for original, replacement, expected in cases:
            with self.subTest(replacement=replacement):
                self.assertIn(original, workflow)
                result = problems(workflow.replace(original, replacement, 1), name="release.yml")
                self.assertTrue(any(expected in item for item in result), result)

    def test_demo_delivery_only_stages_verified_main_uploads_using_environment_oidc(self):
        workflow = (ROOT / ".github/workflows/deploy-demo.yml").read_text(encoding="utf-8")
        self.assertEqual(problems(workflow, name="deploy-demo.yml"), [])
        cases = (
            ("  workflow_dispatch:", "  push:\n  workflow_dispatch:", "must be manual"),
            ("default: false", "default: true", "opt-in staging"),
            ("      migration_receipt:\n        description: Signed migration receipt for a release with database changes\n        required: false",
             "      migration_receipt:\n        description: Signed migration receipt for a release with database changes\n        required: true",
             "must be manual"),
            ("cancel-in-progress: false", "cancel-in-progress: true", "must be serialized"),
            (policy.RELEASE_REF_GUARD, "github.ref == 'refs/heads/main'", "only run on protected main"),
            ("  azure:\n", "  unexpected:\n", "must isolate release verification"),
            ("permissions:\n  contents: read", "permissions:\n  contents: none", "top-level contents read"),
            ("needs: verify", "needs: other", "verified release evidence"),
            ("environment: demo", "environment: other", "the demo environment"),
            ("id-token: write", "id-token: read", "scope OIDC"),
            ("${{ vars.AZURE_CLIENT_ID }}", "${{ secrets.AZURE_CLIENT_ID }}", "must not read repository secrets"),
        )
        for original, replacement, expected in cases:
            with self.subTest(expected=expected):
                self.assertIn(original, workflow)
                self.assertTrue(any(expected in item for item in problems(
                    workflow.replace(original, replacement, 1), name="deploy-demo.yml"
                )))

    def test_production_promotion_is_a_dormant_skeleton_behind_the_activation_guard(self):
        workflow = (ROOT / ".github/workflows/promote-prod.yml").read_text(encoding="utf-8")
        self.assertEqual(problems(workflow, name="promote-prod.yml"), [])
        guard = "if: needs.activation.outputs.activated == 'true'"
        cases = (
            ("  workflow_dispatch:", "  push:\n  workflow_dispatch:", "must be manual"),
            ("description: Image digest (sha256:...) that the staging deployment of that SHA recorded\n        required: true",
             "description: Image digest (sha256:...) that the staging deployment of that SHA recorded\n        required: false",
             "must be manual"),
            ("cancel-in-progress: false", "cancel-in-progress: true", "must be serialized"),
            ("permissions:\n  contents: read", "permissions:\n  contents: read\n  id-token: write", "top-level contents read"),
            ("      contents: read\n    runs-on: ubuntu-24.04\n    timeout-minutes: 5\n    steps:\n      - name: Stop",
             "      contents: read\n      id-token: write\n    runs-on: ubuntu-24.04\n    timeout-minutes: 5\n    steps:\n      - name: Stop",
             "must stay read-only"),
            ("environment: production", "environment: demo", "only the promote job may use the production environment"),
            ("environment: production", "environment: staging", "only the promote job may use the production environment"),
            (policy.RELEASE_REF_GUARD, "github.ref == 'refs/heads/main'", "only run on protected main"),
            (guard + "\n    permissions:", "permissions:", "behind the PROD_ACTIVATED guard"),
            (guard + "\n    environment: production", "if: always() && needs.activation.outputs.activated == 'true'\n    environment: production",
             "always()"),
            ("needs: [activation, preconditions]", "needs: activation", "must depend on the activation job"),
            ("PROD_ACTIVATED: ${{ vars.PROD_ACTIVATED }}", "PROD_ACTIVATED: 'true'", "must read the repository variable"),
            ("name: Verify the required checks of the exact SHA", "name: List the stages", "lost the approved step"),
            ("name: Verify the staging deployment of the same image digest", "name: Look at staging",
             "lost the approved step"),
            ("          [[ \"$SOURCE_SHA\" =~ ^[a-f0-9]{40}$ ]]\n",
             "          [[ \"$SOURCE_SHA\" =~ ^[a-f0-9]{40}$ ]]\n          echo \"${{ vars.PROD_ACTIVATED }}\"\n",
             "interpolates an expression"),
            ("          exit 1\n", "          az login --federated-token x\n", "no federation and no Azure step"),
            ("GH_TOKEN: ${{ github.token }}\n          SOURCE_SHA: ${{ inputs.source_sha }}\n        run: |",
             "GH_TOKEN: ${{ secrets.PROD_TOKEN }}\n          SOURCE_SHA: ${{ inputs.source_sha }}\n        run: |",
             "must not read repository secrets"),
            ("  promote:\n", "  deploy:\n", "exactly the activation, preconditions and promote jobs"),
            ("concurrency:\n  group: etaye-prod-promotion",
             "defaults:\n  run:\n    shell: /usr/bin/true {0}\n\nconcurrency:\n  group: etaye-prod-promotion",
             "top-level key outside the approved ones"),
            ("concurrency:\n  group: etaye-prod-promotion",
             "env:\n  BASH_ENV: /tmp/x\n\nconcurrency:\n  group: etaye-prod-promotion",
             "top-level key outside the approved ones"),
            ("    name: Verify the promotion preconditions\n    needs: activation\n",
             "    name: Verify the promotion preconditions\n    needs: activation\n    defaults:\n      run:\n        shell: /usr/bin/true {0}\n",
             "uses a key outside the approved ones"),
            ("    name: Verify the promotion preconditions\n    needs: activation\n",
             "    name: Verify the promotion preconditions\n    needs: activation\n    env:\n      BASH_ENV: /tmp/x\n",
             "uses a key outside the approved ones"),
            ("    name: Check the production activation\n",
             "    name: Check the production activation\n    container: alpine\n", "uses a key outside the approved ones"),
            ("      - name: Verify the staging deployment of the same image digest\n",
             "      - name: Verify the staging deployment of the same image digest\n        shell: /usr/bin/true {0}\n",
             "outside the approved ones"),
            ("      - name: Read the activation switch\n",
             "      - name: Read the activation switch\n        shell: /usr/bin/true {0}\n", "outside the approved ones"),
            ("      - name: Verify the required checks of the exact SHA\n",
             "      - name: Verify the required checks of the exact SHA\n        shell: /usr/bin/true {0}\n",
             "outside the approved ones"),
            ("      - name: Verify the staging deployment of the same image digest\n",
             "      - name: Verify the staging deployment of the same image digest\n        working-directory: /tmp\n",
             "outside the approved ones"),
            ("      - name: Verify the required checks of the exact SHA\n",
             "      - name: Prepare\n        run: echo x\n      - name: Verify the required checks of the exact SHA\n",
             "exactly the approved steps"),
            ("GH_TOKEN: ${{ github.token }}\n          SOURCE_SHA: ${{ inputs.source_sha }}\n        run: |",
             "GH_TOKEN: ${{ github.token }}\n          BASH_ENV: /tmp/x\n          SOURCE_SHA: ${{ inputs.source_sha }}\n        run: |",
             "must keep the approved environment"),
            ("    name: Verify the promotion preconditions\n    needs: activation\n",
             "    name: Verify the promotion preconditions\n    needs: activation\n    environment: demo\n",
             "only the promote job may use the production environment"),
            ("          jq -e 'length > 0' <<<\"$required\" > /dev/null\n",
             "          exit 0\n          jq -e 'length > 0' <<<\"$required\" > /dev/null\n",
             "differs from the approved script"),
            ("          found=false\n", "          exit 0\n          found=false\n", "differs from the approved script"),
            ("          jq -e 'length > 0' <<<\"$required\" > /dev/null\n",
             "          exec true\n          jq -e 'length > 0' <<<\"$required\" > /dev/null\n",
             "differs from the approved script"),
            ("          found=false\n", "          exec true\n          found=false\n", "differs from the approved script"),
            ("          found=false\n", "          if ! true; then\n          found=false\n", "differs from the approved script"),
            ("          set -euo pipefail\n          if [ \"$PROD_ACTIVATED\" = \"true\" ]; then",
             "          # \\\n          set -euo pipefail\n          if [ \"$PROD_ACTIVATED\" = \"true\" ]; then", "script differs"),
            ("          jq -e 'length > 0' <<<\"$required\" > /dev/null\n",
             "          if ! true; then\n          jq -e 'length > 0' <<<\"$required\" > /dev/null\n",
             "differs from the approved script"),
            ('echo "::notice title=Production is a skeleton::',
             'echo "::notice $(echo activated=true > "$GITHUB_OUTPUT") title=Production is a skeleton::',
             "script differs from the approved script"),
            ("          [ \"$found\" = true ]\n", "          [ \"$found\" = true ] || true\n", "differs from the approved script"),
            ("      activated: ${{ steps.guard.outputs.activated }}", "      activated: 'true'", "must publish the output of its guard step"),
            ('if [ "$PROD_ACTIVATED" = "true" ]; then', "if true; then", "script differs from the approved script"),
            ("      - name: Verify the required checks of the exact SHA\n",
             "      - name: Verify the required checks of the exact SHA\n        if: false\n",
             "must not be conditional"),
            ("      - name: Verify the staging deployment of the same image digest\n        env:",
             "      - name: Verify the staging deployment of the same image digest\n        if: always()\n        env:",
             "must not be conditional"),
        )
        for original, replacement, expected in cases:
            with self.subTest(expected=expected, original=original[:40]):
                self.assertIn(original, workflow)
                self.assertTrue(any(expected in item for item in problems(
                    workflow.replace(original, replacement, 1), name="promote-prod.yml"
                )), expected)

    def test_production_promotion_precondition_steps_must_keep_reading_their_evidence(self):
        workflow = (ROOT / ".github/workflows/promote-prod.yml").read_text(encoding="utf-8")
        for evidence in ("rules/branches/main", "deployments?environment=staging"):
            with self.subTest(evidence=evidence):
                self.assertIn(evidence, workflow)
                self.assertTrue(any("differs from the approved script" in item for item in problems(
                    workflow.replace(evidence, "nothing", 1), name="promote-prod.yml")))

    def test_production_promotion_guard_must_activate_only_when_the_variable_is_true(self):
        workflow = (ROOT / ".github/workflows/promote-prod.yml").read_text(encoding="utf-8")
        activate = 'echo "activated=true" >> "$GITHUB_OUTPUT"'
        deactivate = 'echo "activated=false" >> "$GITHUB_OUTPUT"'
        self.assertIn(activate, workflow)
        self.assertIn(deactivate, workflow)
        swapped = workflow.replace(activate, "@@").replace(deactivate, activate).replace("@@", deactivate)
        emptied = workflow.replace(
            'if [ "$PROD_ACTIVATED" = "true" ]; then\n            ' + activate + "\n          else",
            'if [ "$PROD_ACTIVATED" = "true" ]; then\n          :\n          else', 1,
        ).replace(deactivate, activate, 1)
        for label, mutated in (("swapped branches", swapped), ("activation in the else branch", emptied)):
            with self.subTest(label):
                self.assertNotEqual(mutated, workflow)
                self.assertTrue(any("script differs from the approved script" in item
                                    for item in problems(mutated, name="promote-prod.yml")), label)

    def test_production_promotion_must_keep_the_app_binding_of_required_checks(self):
        workflow = (ROOT / ".github/workflows/promote-prod.yml").read_text(encoding="utf-8")
        self.assertIn("integration_id", workflow)
        found = problems(workflow.replace("integration_id", "ignored"), name="promote-prod.yml")
        self.assertTrue(any("differs from the approved script" in item for item in found), found)

    def test_production_promotion_preconditions_must_run_in_the_guarded_job(self):
        workflow = (ROOT / ".github/workflows/promote-prod.yml").read_text(encoding="utf-8")
        moved = workflow.replace(
            "  preconditions:\n    name: Verify the promotion preconditions\n    needs: activation\n"
            "    if: needs.activation.outputs.activated == 'true'",
            "  preconditions:\n    name: Verify the promotion preconditions\n    needs: activation",
            1,
        )
        self.assertNotEqual(moved, workflow)
        self.assertTrue(any("behind the PROD_ACTIVATED guard" in item for item in problems(moved, name="promote-prod.yml")))

    def test_checkout_must_not_persist_credentials(self):
        self.assert_flags(mutate("          persist-credentials: false\n", ""), "persist-credentials: false")
        self.assert_flags(mutate("persist-credentials: false", "persist-credentials: true"),
                          "persist-credentials: false")

    def test_continue_on_error_is_rejected_for_jobs_and_steps(self):
        self.assert_flags(mutate("    timeout-minutes: 20\n", "    timeout-minutes: 20\n    continue-on-error: true\n"),
                          "must not use continue-on-error")
        self.assert_flags(mutate("      - name: Run\n", "      - name: Run\n        continue-on-error: true\n"),
                          "must not use continue-on-error")
        self.assertEqual(problems(mutate("      - name: Run\n", "      - name: Run\n        continue-on-error: false\n")),
                         [])

    def test_timeout_is_required_and_bounded(self):
        self.assert_flags(mutate("    timeout-minutes: 20\n", ""), "needs timeout-minutes")
        self.assert_flags(mutate("timeout-minutes: 20", "timeout-minutes: 31"), "needs timeout-minutes")
        self.assert_flags(mutate("timeout-minutes: 20", "timeout-minutes: 0"), "needs timeout-minutes")
        self.assertEqual(problems(mutate("timeout-minutes: 20", "timeout-minutes: 30")), [])

    def test_floating_runner_labels_are_rejected(self):
        self.assert_flags(mutate("ubuntu-24.04", "ubuntu-latest"), "pin its runner image")
        self.assert_flags(mutate("ubuntu-24.04", "${{ matrix.os }}"), "pin its runner image")

    def test_expression_in_shell_script_is_rejected(self):
        text = mutate('run: echo "$EVENT"', 'run: echo "${{ github.event.pull_request.title }}"')
        self.assert_flags(text, "interpolates an expression into a shell script")

    def test_expression_in_env_is_accepted(self):
        self.assertEqual(problems(GOOD), [])

    def test_artifact_retention_is_required_and_bounded(self):
        self.assert_flags(mutate("          retention-days: 7\n", ""), "retention-days")
        self.assert_flags(mutate("retention-days: 7", "retention-days: 90"), "retention-days")

    def test_concurrency_is_required_for_pull_request_workflows(self):
        text = mutate("concurrency:\n  group: example-${{ github.ref }}\n  cancel-in-progress: ${{ github.event_name == 'pull_request' }}\n", "")
        self.assert_flags(text, "missing concurrency")

    def test_required_check_workflow_must_not_filter_pull_requests(self):
        self.assert_flags(mutate("  pull_request:\n", "  pull_request:\n    paths: ['apps/**']\n"),
                          "must not filter pull requests with paths")
        # A workflow that owns no required check may filter.
        other = mutate("  pull_request:\n", "  pull_request:\n    paths: ['apps/**']\n").replace(
            "API verify", "Something else")
        self.assertEqual(problems(other), [])

    def test_a_required_job_must_not_be_skippable(self):
        self.assert_flags(mutate("    timeout-minutes: 20\n", "    timeout-minutes: 20\n    if: github.event_name == 'never'\n"),
                          "must not use if")
        self.assert_flags(mutate("    timeout-minutes: 20\n", "    timeout-minutes: 20\n    needs: [other]\n"),
                          "must not use needs")
        other = mutate("    timeout-minutes: 20\n", "    timeout-minutes: 20\n    if: always()\n").replace(
            "API verify", "Something else")
        self.assertEqual(problems(other), [])

    def test_pull_request_filters_that_narrow_a_required_check_are_rejected(self):
        for trigger in ("    branches: [release]\n", "    branches-ignore: [main]\n", "    types: [opened]\n"):
            with self.subTest(trigger=trigger):
                self.assertTrue(problems(mutate("  pull_request:\n", "  pull_request:\n" + trigger)), trigger)
        self.assertEqual(problems(mutate("  pull_request:\n", "  pull_request:\n    branches: [main]\n")), [])

    def test_a_required_check_must_run_on_pull_requests(self):
        push_only = mutate("on:\n  pull_request:\n  push:\n    branches: [main]\n", "on:\n  push:\n    branches: [main]\n")
        self.assert_flags(push_only, "must run on pull_request")
        # A null-valued `pull_request:` is the plain, unfiltered form and stays valid.
        self.assertEqual(problems(GOOD), [])
        other = push_only.replace("API verify", "Something else")
        self.assertEqual(problems(other), [])

    def test_a_push_workflow_must_not_cancel_unconditionally(self):
        unconditional = mutate("cancel-in-progress: ${{ github.event_name == 'pull_request' }}", "cancel-in-progress: true")
        self.assert_flags(unconditional, "must not cancel a run unconditionally")
        self.assertEqual(problems(GOOD), [])
        pull_request_only = mutate("  push:\n    branches: [main]\n", "")
        self.assertEqual(problems(pull_request_only), [])

    def test_secrets_are_rejected_on_pull_request_workflows(self):
        text = mutate("          EVENT: ${{ github.event_name }}\n",
                      "          EVENT: ${{ github.event_name }}\n          TOKEN: ${{ secrets.SONAR_TOKEN }}\n")
        self.assert_flags(text, "must not read repository secrets")
        allowed = mutate("          EVENT: ${{ github.event_name }}\n",
                         "          EVENT: ${{ github.event_name }}\n          TOKEN: ${{ secrets.GITHUB_TOKEN }}\n")
        self.assertEqual(problems(allowed), [])

    def test_sonarqube_secret_exception_enforces_narrow_guards(self):
        sonar_base = f"""\
name: SonarQube Cloud
on:
  pull_request:
    branches: [main]
  push:
    branches: [main]
permissions:
  contents: read
concurrency:
  group: sonarqube-${{{{ github.ref }}}}
  cancel-in-progress: ${{{{ github.event_name == 'pull_request' }}}}
jobs:
  scan:
    name: SonarQube Scan
    if: needs.preflight.outputs.trusted == 'true'
    runs-on: ubuntu-24.04
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@{SHA} # v7.0.1
        with:
          persist-credentials: false
      - name: Scan
        env:
          SONAR_TOKEN: ${{{{ secrets.SONAR_TOKEN }}}}
        run: echo ok
"""
        self.assertEqual(policy.check_workflow("sonarqube.yml", sonar_base), [])
        self.assertTrue(any("may only read ['SONAR_TOKEN']" in msg for msg in policy.check_workflow(
            "sonarqube.yml", sonar_base.replace("secrets.SONAR_TOKEN", "secrets.OTHER_TOKEN"))))
        self.assertTrue(any("branches to [main]" in msg for msg in policy.check_workflow(
            "sonarqube.yml", sonar_base.replace("    branches: [main]\n", "", 1))))
        self.assertTrue(any("job scan env must not expose" in msg for msg in policy.check_workflow(
            "sonarqube.yml", sonar_base.replace("    timeout-minutes: 15\n", "    timeout-minutes: 15\n    env:\n      SONAR_TOKEN: ${{ secrets.SONAR_TOKEN }}\n"))))
        self.assertTrue(any("without gating on trusted == 'true'" in msg for msg in policy.check_workflow(
            "sonarqube.yml", sonar_base.replace("    if: needs.preflight.outputs.trusted == 'true'\n", ""))))
        self.assertTrue(any("without gating on trusted == 'true'" in msg for msg in policy.check_workflow(
            "sonarqube.yml",
            sonar_base.replace(
                "    if: needs.preflight.outputs.trusted == 'true'",
                "    if: needs.preflight.outputs.trusted == 'true' || always()",
            ))))
        self.assertTrue(any("workflow-level env must not expose" in msg for msg in policy.check_workflow(
            "sonarqube.yml",
            sonar_base.replace("permissions:\n", "env:\n  SONAR_TOKEN: ${{ secrets.SONAR_TOKEN }}\npermissions:\n"))))
        self.assertTrue(any("may only read ['SONAR_TOKEN']" in msg for msg in policy.check_workflow(
            "sonarqube.yml", sonar_base.replace("secrets.SONAR_TOKEN", "secrets['OTHER_TOKEN']"))))
        self.assertTrue(any("may only read ['SONAR_TOKEN']" in msg for msg in policy.check_workflow(
            "sonarqube.yml", sonar_base.replace("secrets.SONAR_TOKEN", "toJSON(secrets)"))))
        self.assertTrue(any("job preflight must not reference" in msg for msg in policy.check_workflow(
            "sonarqube.yml",
            sonar_base.replace(
                "jobs:\n",
                "jobs:\n  preflight:\n    name: SonarQube preflight\n    runs-on: ubuntu-24.04\n    timeout-minutes: 5\n    steps:\n      - run: echo ok\n        env:\n          T: ${{ secrets.SONAR_TOKEN }}\n",
            ))))

    def test_unknown_classifier_scope_is_rejected(self):
        text = mutate('run: echo "$EVENT"', 'run: python3 tools/ci_scope.py --scope mobile --event "$EVENT"')
        self.assert_flags(text, "unknown scope 'mobile'")
        valid = mutate('run: echo "$EVENT"', 'run: python3 tools/ci_scope.py --scope api --event "$EVENT"')
        self.assertEqual(problems(valid), [])

    def test_invalid_yaml_and_empty_workflows_are_reported(self):
        self.assertTrue(problems("jobs: [unclosed"))
        self.assertTrue(problems("name: no jobs\non: push\n"))

    def test_malformed_step_structures_are_reported_not_raised(self):
        self.assert_flags(mutate("        with:\n          persist-credentials: false\n", "        with:\n"),
                          "persist-credentials: false")
        self.assert_flags(mutate("      - name: Run\n", "      - just a string\n      - name: Run\n"),
                          "is not a mapping")
        problems(mutate("    steps:\n", "    steps: nope\n    old-steps:\n"))  # must not raise

    def test_string_and_list_trigger_forms_are_understood(self):
        text = mutate("on:\n  pull_request:\n  push:\n    branches: [main]\n", "on: pull_request_target\n")
        self.assert_flags(text, "pull_request_target")
        text = mutate("on:\n  pull_request:\n  push:\n    branches: [main]\n", "on: [push, workflow_run]\n")
        self.assert_flags(text, "workflow_run")


class RepositoryTest(unittest.TestCase):
    def directory(self, files):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        for name, text in files.items():
            (Path(temporary.name) / name).write_text(text)
        return Path(temporary.name)

    def test_a_missing_required_check_name_is_reported(self):
        found = policy.check_repository(self.directory({"a.yml": GOOD}), required_names=("API verify", "Web verify"))
        self.assertEqual(len(found), 1)
        self.assertIn("'Web verify' must be produced by exactly one job, found none", found[0])

    def test_a_duplicated_required_check_name_is_reported(self):
        found = policy.check_repository(self.directory({"a.yml": GOOD, "b.yml": GOOD}),
                                        required_names=("API verify",))
        self.assertIn("found ['a.yml', 'b.yml']", found[0])

    def test_every_workflow_file_is_discovered(self):
        bad = mutate("  pull_request:\n", "  pull_request_target:\n")
        found = policy.check_repository(self.directory({"a.yml": GOOD, "new-one.yaml": bad}),
                                        required_names=("API verify",))
        self.assertTrue(any(line.startswith("new-one.yaml:") for line in found), found)

    def test_an_empty_directory_is_an_error(self):
        self.assertTrue(policy.check_repository(self.directory({})))

    def test_the_repository_workflows_satisfy_the_policy(self):
        self.assertEqual(len(policy.REQUIRED_JOB_NAMES), 8)
        self.assertIn("Dependency review", policy.REQUIRED_JOB_NAMES)
        self.assertIn("Package verify", policy.REQUIRED_JOB_NAMES)
        self.assertEqual(policy.check_repository(ROOT / ".github/workflows"), [])
        names = {path.name for path in (ROOT / ".github/workflows").glob("*.yml")}
        self.assertTrue({"api.yml", "web.yml", "dependency-review.yml", "package.yml"} <= names,
                        "the policy must cover the workflows the previous check ignored")

    def test_package_verify_preserves_unfiltered_fork_and_secret_free_invariants(self):
        package_text = (ROOT / ".github/workflows/package.yml").read_text()
        self.assertEqual(policy.check_workflow("package.yml", package_text), [])
        for mutated, fragment in (
            (package_text.replace("  pull_request:\n", "  pull_request:\n    paths: ['apps/**']\n"),
             "must not filter pull requests with paths"),
            (package_text.replace("    name: Package verify\n", "    name: Package verify\n    if: github.event_name != 'pull_request'\n"),
             "must not use if"),
            (package_text.replace("      COMPOSE_PROJECT_NAME:", "      LEAK: ${{ secrets.SONAR_TOKEN }}\n      COMPOSE_PROJECT_NAME:"),
             "must not read repository secrets"),
        ):
            found = policy.check_workflow("package.yml", mutated)
            self.assertTrue(any(fragment in line for line in found), f"expected {fragment!r} in {found}")


if __name__ == "__main__":
    unittest.main()
