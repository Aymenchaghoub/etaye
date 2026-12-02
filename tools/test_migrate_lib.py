"""Static guards on tools/migrate_lib.sh (story 11.4, AC-4): the library handles two database credentials on a public repository's
runner, so what it must never do is checked on its text. The behavior itself runs against PostgreSQL and Flyway in
tools/rehearse_staging_migration.sh, whose output is recorded in the story packet."""

import re
import subprocess
import unittest
from pathlib import Path

LIBRARY = Path(__file__).resolve().parents[1] / "tools" / "migrate_lib.sh"
TEXT = LIBRARY.read_text(encoding="utf-8")
CODE = "\n".join(line for line in TEXT.splitlines() if not line.lstrip().startswith("#"))
SECRET_NAMES = r"(PGPASSWORD|PGHOST|PGUSER|PGDATABASE|FLYWAY_PASSWORD|FLYWAY_URL|FLYWAY_USER|STAGING_DB_OWNER_URL|STAGING_DB_ADMIN_URL|\$password|password)"


class MigrateLibraryGuardTest(unittest.TestCase):
    def test_the_library_is_valid_bash(self):
        self.assertEqual(subprocess.run(["bash", "-n", str(LIBRARY)], capture_output=True, check=False).returncode, 0)

    def test_no_value_is_printed_except_the_runner_mask_of_the_password(self):
        for number, line in enumerate(CODE.splitlines(), 1):
            if re.search(r"\b(echo|printf)\b", line) and re.search(SECRET_NAMES, line):
                self.assertIn("::add-mask::", line, f"line {number} may print a credential: {line.strip()}")

    def test_tracing_is_never_turned_on(self):
        self.assertNotRegex(CODE, r"\bset\s+-[a-z]*x|\bxtrace\b|BASH_XTRACEFD|PS4=")

    def test_credentials_reach_the_containers_by_name_only(self):
        self.assertNotRegex(CODE, r"-e\s+(PGPASSWORD|FLYWAY_PASSWORD|FLYWAY_USER|FLYWAY_URL)=")
        self.assertIn("-e FLYWAY_PASSWORD", CODE)
        self.assertIn("-e PGPASSWORD", CODE)

    def test_the_backup_is_never_uploaded_or_sent_anywhere(self):
        self.assertNotRegex(CODE, r"\b(curl|wget|gh\s|scp|rsync|upload|aws|az\s|git\s+push)\b")

    def test_the_backup_stays_in_a_private_directory_that_is_removed(self):
        self.assertIn("mktemp -d", CODE)
        self.assertRegex(CODE, r"rm -rf -- \"\$migration_dir\"")

    def test_the_connection_strings_are_read_through_the_validating_parser(self):
        self.assertNotRegex(CODE, r"\bIFS=@|\$\{STAGING_DB_(OWNER|ADMIN)_URL#")
        self.assertGreaterEqual(CODE.count("db_connection.py"), 6)

    def test_every_step_after_the_backup_is_covered_by_the_restore_state(self):
        begin = CODE[CODE.index("migration_begin()"):CODE.index("migration_restore()")]
        self.assertLess(begin.index("migration_state=began"), begin.index("flyway migrate") if "flyway migrate" in begin else begin.index("_mg_flyway migrate"))

    def test_the_live_migration_needs_its_own_switch_before_anything_is_touched(self):
        begin = CODE[CODE.index("migration_begin()"):CODE.index("migration_restore()")]
        self.assertLess(begin.index('"${ETAYE_STAGING_MIGRATE:-}" != true'), begin.index("pg_dump"))
        self.assertLess(begin.index('"${ETAYE_STAGING_MIGRATE:-}" != true'), begin.index("migration_state=began"))
        self.assertIn("migration_reason=migration-disabled", begin)

    def test_the_preflight_precedes_the_backup_and_writes_nothing_to_the_database(self):
        begin = CODE[CODE.index("migration_begin()"):CODE.index("migration_restore()")]
        self.assertLess(begin.index("migration_preflight"), begin.index("pg_dump"))
        preflight = CODE[CODE.index("migration_preflight()"):CODE.index("migration_begin()")]
        self.assertNotRegex(preflight, r"""(?i)_mg_scalar \$\w+ ["']\s*(insert|update|delete|drop|create|alter|truncate|grant|revoke|copy|vacuum)\b""")
        self.assertNotIn("_mg_flyway", preflight)
        self.assertNotRegex(preflight, r"\bmigrate\b")
        self.assertNotRegex(preflight, r"\becho\b[^\n]*\$\{?(STAGING_DB|PG|FLYWAY)")

    def test_the_preflight_requires_one_database_and_no_row_in_any_table(self):
        preflight = CODE[CODE.index("migration_preflight()"):CODE.index("migration_begin()")]
        self.assertIn("address the same database", preflight)
        self.assertIn("unreadable-owner", preflight)  # two unreadable fingerprints must not compare equal
        self.assertNotRegex(preflight, r"count\(\*\)")

    def test_the_loader_never_writes_to_the_standard_output_that_callers_capture(self):
        loader = CODE[CODE.index("_mg_load()"):CODE.index("_mg_flyway()")]
        self.assertNotIn("add-mask", loader)
        self.assertNotIn("ETAYE_MG_QUIET", CODE)
        mask = CODE[CODE.index("_mg_mask()"):CODE.index("_mg_check()")]
        self.assertIn("::add-mask::", mask)
        preflight = CODE[CODE.index("migration_preflight()"):CODE.index("migration_begin()")]
        self.assertLess(preflight.index("_mg_mask $owner $admin"), preflight.index("_mg_check"))
        begin = CODE[CODE.index("migration_begin()"):CODE.index("migration_restore()")]
        # Before the switch, the preflight and the first read of the Flyway history, which is captured.
        self.assertLess(begin.index("_mg_mask STAGING_DB_OWNER_URL"), begin.index("migration_preflight >/dev/null"))
        self.assertLess(begin.index("_mg_mask STAGING_DB_OWNER_URL"), begin.index("_mg_state"))

    def test_a_failed_fingerprint_query_is_never_compared_as_a_value(self):
        self.assertIn("|| owner_fp=", CODE)
        self.assertIn("|| admin_fp=", CODE)


if __name__ == "__main__":
    unittest.main()
