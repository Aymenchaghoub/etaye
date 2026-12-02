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
        self.assertEqual([], self.workflow("          - name: ${{ secrets.X }}"))

    def test_comments_are_ignored(self):
        self.assertEqual([], self.script("# never run set -x here"))


if __name__ == "__main__":
    unittest.main()
