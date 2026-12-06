"""Static guards on tools/migrate_lib.sh (story 11.4, AC-4): the library handles two database credentials on a public repository's
runner, so what it must never do is checked on its text. The behavior itself runs against PostgreSQL and Flyway in
tools/rehearse_staging_migration.sh, whose output is recorded in the story packet."""

import json
import re
import subprocess
import unittest
from tempfile import TemporaryDirectory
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
        self.assertIn("_mg_same_database $owner $admin", preflight)  # the behavior is tested on the function itself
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

    def same_database(self, owner, admin):
        """Run the real comparison with stand-in queries: `owner` and `admin` are 'ok:<value>' or 'fail:<printed output>'."""
        script = (
            f"source {LIBRARY}; "
            "_mg_scalar() { case \"$1\" in OWNER) spec=$OWNER_SPEC ;; *) spec=$ADMIN_SPEC ;; esac; "
            "printf '%s' \"${spec#*:}\"; [[ \"${spec%%:*}\" == ok ]]; }; "
            "_mg_same_database OWNER ADMIN"
        )
        result = subprocess.run(
            ["bash", "-c", script], capture_output=True, text=True,
            env={"PATH": "/usr/bin:/bin", "OWNER_SPEC": owner, "ADMIN_SPEC": admin, "ETAYE_ROOT": str(LIBRARY.parents[1]),
                 "RUNNER_TEMP": "/tmp"},
        )
        return result.returncode, result.stdout + result.stderr

    def test_the_same_database_check_passes_only_for_one_readable_database(self):
        status, output = self.same_database("ok:etaye_demo:5:2026", "ok:etaye_demo:5:2026")
        self.assertEqual(status, 0, output)
        self.assertIn("PASS owner and administrator connections address the same database", output)

    def test_the_same_database_check_fails_for_two_databases(self):
        for owner, admin in (
            ("ok:etaye_demo:5:2026", "ok:etaye_other:6:2026"),
            ("ok:etaye_demo:5:2026", "ok:etaye_demo:5:2027"),
        ):
            with self.subTest(owner=owner, admin=admin):
                self.assertEqual(self.same_database(owner, admin)[0], 1)

    def test_a_failed_fingerprint_query_fails_the_check_even_with_output(self):
        for owner, admin in (
            ("fail:", "ok:etaye_demo:5:2026"),
            ("ok:etaye_demo:5:2026", "fail:"),
            ("fail:partial", "ok:partial"),          # a failed query that printed what the other returns
            ("ok:partial", "fail:partial"),
            ("fail:partial", "fail:partial"),        # two failures with the same output
            ("fail:", "fail:"),
        ):
            with self.subTest(owner=owner, admin=admin):
                status, output = self.same_database(owner, admin)
                self.assertEqual(status, 1, output)
                self.assertIn("FAIL owner and administrator connections address the same database", output)


    def classes(self, message):
        script = f"source {LIBRARY}; printf '%s' \"$MESSAGE\" > \"$migration_errors\"; _mg_error_classes"
        result = subprocess.run(
            ["bash", "-c", script], capture_output=True, text=True,
            env={"PATH": "/usr/bin:/bin", "MESSAGE": message, "ETAYE_ROOT": str(LIBRARY.parents[1]), "RUNNER_TEMP": "/tmp"},
        )
        lines = result.stdout.strip().splitlines()
        return lines[-1] if lines else ""  # the function prints one line; anything an interactive shell adds before it is ignored

    def test_a_failed_query_is_reported_by_class_and_never_by_its_text(self):
        for message, expected in (
            ('psql: error: connection to server at "ep-secret.example.net" (10.1.2.3), port 5432 failed: FATAL:  password '
             'authentication failed for user "etaye_owner"', "authentication"),
            # An identifier named after a class must not add that class.
            ('psql: error: connection to server at "ep-tls.example.net" (10.1.2.3), port 5432 failed: FATAL:  password '
             'authentication failed for user "tls_dns_network"', "authentication"),
            ('FATAL:  password authentication failed for user "ssl"', "authentication"),
            ("psql: error: connection to server failed: SSL error: certificate verify failed", "tls"),
            ("psql: error: could not translate host name \"x\" to address: Name or service not known", "dns"),
            ("psql: error: connection to server failed: Connection timed out", "network"),
            ('FATAL:  no pg_hba.conf entry for host "1.2.3.4", user "u", database "d", SSL encryption', "access-rule,tls"),
            ("docker: Error response from daemon: pull access denied for postgres", "container"),
            # The normal first-pull messages are no failure and hide nothing else.
            ("Unable to find image 'postgres:18' locally\n18: Pulling from library/postgres\nDigest: sha256:abc\nStatus: Downloaded newer image",
             "unclassified"),
            ("Unable to find image 'postgres:18' locally\n4f4fb700ef54: Pull complete\npsql: error: SSL error: certificate verify failed", "tls"),
            ('ERROR:  relation "x" does not exist', "missing-object"),
            ("something unexpected", "unclassified"),
        ):
            with self.subTest(message=message[:60]):
                result = self.classes(message)
                self.assertEqual(result, expected)  # the complete list, nothing more
                for leak in ("ep-secret", "ep-tls", "etaye_owner", "tls_dns_network", "10.1.2.3"):
                    self.assertNotIn(leak, result)

    def test_the_class_list_is_printed_with_no_raw_error_text(self):
        preflight = CODE[CODE.index("migration_preflight()"):CODE.index("migration_begin()")]
        self.assertIn("_mg_error_classes", preflight)
        self.assertNotIn("_mg_show_errors", preflight)
        self.assertIn("redact_diagnostic.py\" STAGING_DB_OWNER_URL STAGING_DB_ADMIN_URL", preflight)


    def test_the_pinned_client_gets_the_root_certificates_of_the_host_by_a_read_only_mount(self):
        self.assertNotIn("PGSSLROOTCERT=system", CODE)  # the client image carries no root certificates
        client = CODE[CODE.index("_mg_pg()"):CODE.index("_mg_show_errors()")]
        self.assertIn("--mount", client)
        self.assertIn("type=bind,src=$PGSSLROOTCERT,dst=/etc/etaye-ca-bundle.crt,readonly", client)
        self.assertNotRegex(client, r"-v \"\$PGSSLROOTCERT")  # -v would create a directory for a missing file
        self.assertIn("PGCHANNELBINDING", client)
        preflight = CODE[CODE.index("migration_preflight()"):CODE.index("migration_begin()")]
        self.assertIn("root certificates are available to verify the servers", preflight)


    def test_tls_is_proved_by_the_client_and_never_read_from_pg_stat_ssl(self):
        preflight = CODE[CODE.index("migration_preflight()"):CODE.index("migration_begin()")]
        self.assertNotIn("pg_stat_ssl", preflight)  # a managed proxy ends the TLS before the server: it says false
        self.assertIn("is verified TLS (verify-full)", preflight)
        self.assertIn('verify-full "$(_mg_field', preflight)

    def test_the_administrator_provisions_btree_gist_inside_the_backed_up_window(self):
        begin = CODE[CODE.index("migration_begin()"):CODE.index("migration_restore()")]
        provision = begin.index("CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public")
        self.assertLess(begin.index("migration_state=began"), provision)  # a failure after it restores the database
        self.assertLess(provision, begin.index("_mg_flyway migrate"))
        self.assertIn("_mg_load STAGING_DB_ADMIN_URL", begin[provision - 120:provision])  # the owner cannot install an extension
        preflight = CODE[CODE.index("migration_preflight()"):CODE.index("migration_begin()")]
        self.assertIn("btree_gist is installed or can be installed by the administrator", preflight)

    def test_the_privilege_facts_name_only_roles_from_a_closed_list(self):
        preflight = CODE[CODE.index("migration_preflight()"):CODE.index("migration_begin()")]
        self.assertIn("'etaye_owner','etaye_admin','etaye_runtime','etaye_identity','pg_database_owner','neon_superuser'", preflight)
        self.assertIn("else 'other' end", preflight)


    def test_compatible_milestone_migrations_never_restore_staging_on_failure(self):
        cases = (
            (["19"], ["20"], ["19", "20"]),
            (["19"], ["20"], "unreadable"),
            (["20"], ["21"], ["20"]),
            (["20"], ["21"], ["20", "21"]),
            (["20"], ["21"], "unreadable"),
        )
        for before, pending, observed in cases:
            with self.subTest(pending=pending, observed=observed), TemporaryDirectory() as work:
                script = '''
                    source "$1"
                    migration_state=began
                    migration_before=$MIGRATION_BEFORE
                    migration_pending=$MIGRATION_PENDING
                    _mg_state() { [[ -n "$OBSERVED_STATE" ]] && printf '%s' "$OBSERVED_STATE"; }
                    _mg_load() { printf '%s\n' 'Unexpected restore connection'; exit 99; }
                    migration_restore
                    migration_cleanup
                '''
                result = subprocess.run(
                    ["bash", "-c", script, "test", str(LIBRARY)],
                    capture_output=True, text=True, check=True,
                    env={
                        "PATH": "/usr/bin:/bin",
                        "RUNNER_TEMP": work,
                        "MIGRATION_BEFORE": json.dumps(before),
                        "MIGRATION_PENDING": json.dumps(pending),
                        "OBSERVED_STATE": "" if observed == "unreadable" else json.dumps({"applied": observed}),
                    },
                )
                self.assertNotIn("Unexpected restore connection", result.stdout + result.stderr)
                evidence = json.loads((Path(work) / "migration-evidence.json").read_text(encoding="utf-8"))
                self.assertEqual(evidence, {
                    "mode": "restore-withheld", "appliedBefore": before, "pending": pending,
                    "currentVersions": observed,
                })

    def test_a_failed_restore_says_why_and_reads_back_what_the_database_holds(self):
        restore = CODE[CODE.index("migration_restore()"):CODE.index("migration_cleanup()")]
        failure = restore[restore.index("_mg_diagnose"):]
        self.assertLess(failure.index("_mg_diagnose"), failure.index("migration_record restore-failed"))
        self.assertIn("currentVersions", failure)
        helper = CODE[CODE.index("_mg_diagnose()"):CODE.index("migration_preflight()")]
        self.assertIn("redact_diagnostic.py", helper)
        self.assertNotIn("_mg_show_errors", helper)  # the raw text never reaches the public log


if __name__ == "__main__":
    unittest.main()
