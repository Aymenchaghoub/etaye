import tempfile
import unittest
from pathlib import Path

import check_log_hygiene as hygiene

ROOT = Path(__file__).resolve().parents[1]


class LogHygieneTest(unittest.TestCase):
    def workflow(self, line):
        return hygiene.check_text("w.yml", line, True)

    def script(self, line):
        return hygiene.check_text("s.sh", line, False)

    def test_the_repository_passes(self):
        files, problems = hygiene.scan(ROOT)
        self.assertGreater(files, 10)
        self.assertEqual([], problems)
        self.assertEqual(0, hygiene.main(ROOT))

    def test_shell_tracing_fails(self):
        for line in ("set -x", "set -euxo pipefail", "set -o xtrace", "bash -x tools/migrate.sh", "echo ok; set -v"):
            self.assertTrue(self.script(line), line)

    def test_strict_mode_without_tracing_passes(self):
        for line in ("set -euo pipefail", "set -e", "set +x", "bash tools/migrate.sh"):
            self.assertEqual([], self.script(line), line)

    def test_runner_debug_fails(self):
        self.assertTrue(self.workflow("  ACTIONS_STEP_DEBUG: true"))
        self.assertTrue(self.script("export ACTIONS_RUNNER_DEBUG=1"))

    def test_an_environment_dump_fails(self):
        for line in ("env", "  printenv", "  export -p", "env | sort", "echo start; printenv"):
            self.assertTrue(self.script(line), line)

    def test_a_command_run_through_env_passes(self):
        self.assertEqual([], self.script("env -i PATH=/usr/bin bash run.sh"))
        self.assertEqual([], self.script("environment=staging"))

    def test_printing_a_secret_named_variable_fails(self):
        for line in ('echo "$STAGING_DB_OWNER_URL"', 'printf "%s\\n" "$PGPASSWORD"', "echo ${GH_TOKEN}", 'echo "key=$SIGNING_KEY"'):
            self.assertTrue(self.script(line), line)

    def test_masking_and_piping_pass(self):
        self.assertEqual([], self.script("printf '::add-mask::%s\\n' \"$PGPASSWORD\""))
        self.assertEqual([], self.script('printf \'%s\\n\' "$GH_TOKEN" | docker login ghcr.io --password-stdin'))
        self.assertEqual([], self.script("echo \"checking the password policy\""))

    def test_interpolating_a_secret_into_a_script_line_fails(self):
        self.assertTrue(self.workflow('        run: curl -u "${{ secrets.SONAR_TOKEN }}" https://x'))
        self.assertTrue(self.workflow('          echo ${{ secrets.SONAR_TOKEN }} > f'))

    def test_a_secret_in_an_env_mapping_or_an_input_passes(self):
        self.assertEqual([], self.workflow("          SONAR_TOKEN: ${{ secrets.SONAR_TOKEN }}"))
        self.assertEqual([], self.workflow("          token: ${{ secrets.SONAR_TOKEN }}"))
        self.assertEqual([], self.workflow("          X: ${{ secrets['STAGING_SMOKE_PASSWORD'] }}"))
        self.assertTrue(self.workflow("          - name: ${{ secrets.X }}"), "a step name is not an env entry")

    def test_the_names_are_matched_in_any_case_and_a_pipe_into_cat_or_tee_is_still_a_print(self):
        for line in ('echo "$smoke_password"', 'printf "%s" "$Oidc_value"', 'echo "$GH_TOKEN" | tee /dev/stderr', 'echo "$GH_TOKEN" | cat',
                     'cat <<< "$STAGING_SMOKE_PASSWORD"'):
            self.assertTrue(self.script(line), line)

    def test_a_pipe_into_a_stdin_reader_and_a_write_to_a_file_are_not_prints(self):
        for line in ('printf "%s\\n" "$password" | openssl passwd -6 -stdin', 'printf "%s" "$GH_TOKEN" | docker login x --password-stdin',
                     'printf "%s=%s\\n" "$field" "$password" >> "$temp"', 'printf "k %s\\n" "$public_key" > "$proof/allowed"'):
            self.assertEqual([], self.script(line), line)
        self.assertTrue(self.script('echo "$password" >&2'))

    def test_more_tracing_and_dump_forms_fail(self):
        for line in ("sh -x run.sh", "set -e -x", "set -o errexit -o xtrace", "printenv STAGING_SMOKE_PASSWORD", "declare -p", "bash -ex run.sh"):
            self.assertTrue(self.script(line), line)

    def test_a_secret_is_only_allowed_as_an_env_or_input_value(self):
        for line in ("        run: ${{ secrets.STAGING_SMOKE_PASSWORD }}", "        name: ${{ secrets.X }}", "        if: ${{ secrets.X != '' }}",
                     "        run: echo ${{ SECRETS.X }}", "          echo ${{ toJSON(secrets) }}"):
            self.assertTrue(self.workflow(line), line)
        self.assertEqual([], self.workflow("          X: ${{ secrets.X || '' }}"))

    def test_environment_dumps_after_run_and_after_control_operators_fail(self):
        for line in ("      - run: env", "        run: printenv", "        run: export -p", "echo start && printenv", "true || env", "(env)"):
            self.assertTrue(self.workflow(line) or self.script(line), line)
        for line in ("env -i PATH=/usr/bin bash run.sh", "environment=staging", "        env:", "          X: ${{ vars.Y }}"):
            self.assertEqual([], self.script(line), line)

    def test_a_redirect_to_the_log_or_the_run_summary_is_a_print_but_a_file_is_not(self):
        for line in ('echo "$GH_TOKEN" > /dev/stderr', 'echo "$GH_TOKEN" >> /dev/stdout', 'echo "$X_PASSWORD" >> "$GITHUB_STEP_SUMMARY"',
                     'echo "$X_PASSWORD" >> ${GITHUB_STEP_SUMMARY}', 'echo "$X_PASSWORD" > /proc/self/fd/2'):
            self.assertTrue(self.script(line), line)
        self.assertEqual([], self.script('printf "%s" "$X_PASSWORD" > "$temp"'))

    def test_an_exemption_belongs_to_the_command_that_prints_not_to_a_later_one(self):
        for line in ('echo "$GH_TOKEN"; date > build.log', 'echo "$GH_TOKEN" && ls | xargs --stdin', 'echo "$GH_TOKEN" || date > build.log'):
            self.assertTrue(self.script(line), line)
        self.assertEqual([], self.script('printf "%s" "$GH_TOKEN" | docker login x --password-stdin'))

    def test_yaml_workflows_are_scanned_too(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / ".github/workflows").mkdir(parents=True)
            (root / "tools").mkdir()
            (root / ".github/workflows/new.yaml").write_text("jobs:\n  a:\n    steps:\n      - run: set -x\n", encoding="utf-8")
            files, problems = hygiene.scan(root)
            self.assertEqual(1, files)
            self.assertTrue(any("new.yaml" in problem for problem in problems))

    def test_comments_are_ignored(self):
        self.assertEqual([], self.script("# never run set -x here"))


if __name__ == "__main__":
    unittest.main()
