import io
import unittest

import redact_diagnostic as redact

URI = "postgresql://etaye_owner:s3cr3tP%40ss@ep-cool-name-123.eu-central-1.aws.neon.tech/etaye_demo_cloud?sslmode=verify-full"
ENV = {"STAGING_DB_OWNER_URL": URI}
LEAKS = ("ep-cool-name-123", "neon.tech", "etaye_owner", "etaye_demo_cloud", "s3cr3tP", "10.1.2.3", "2001:db8")


def run(text):
    secrets = redact.secret_values(["STAGING_DB_OWNER_URL"], ENV)
    return redact.redact(text, secrets)


class RedactDiagnosticTest(unittest.TestCase):
    def assertClean(self, lines):
        joined = "\n".join(lines)
        for leak in LEAKS:
            self.assertNotIn(leak, joined)

    def test_the_fixed_phrases_stay_and_every_identifier_goes(self):
        lines = run(
            'psql: error: connection to server at "ep-cool-name-123.eu-central-1.aws.neon.tech" (10.1.2.3), port 5432 failed: '
            "SSL error: certificate verify failed\nFATAL:  password authentication failed for user etaye_owner (s3cr3tP@ss) db etaye_demo_cloud\n"
        )
        self.assertClean(lines)
        self.assertIn("SSL error: certificate verify failed", lines[0])
        self.assertIn("password authentication failed", lines[1])

    def test_unquoted_hosts_addresses_and_the_secret_forms_are_removed(self):
        lines = run(
            "could not connect to server: Connection refused Is the server running on host ep-cool-name-123.eu-central-1.aws.neon.tech "
            "(2001:db8::1) and accepting TCP/IP connections on port 5432? url postgresql://etaye_owner:s3cr3tP%40ss@x/y"
        )
        self.assertClean(lines)
        self.assertIn("Connection refused", lines[0])

    def test_paths_and_the_pg_hba_phrase_are_kept(self):
        lines = run('FATAL: no pg_hba.conf entry; could not read /etc/ssl/certs/ca-certificates.crt: No such file')
        self.assertIn("pg_hba.conf", lines[0])
        self.assertIn("/etc/ssl/certs/ca-certificates.crt", lines[0])

    def test_container_pull_noise_is_dropped_and_the_excerpt_is_bounded(self):
        noise = ("Unable to find image 'postgres:18' locally\n18: Pulling from library/postgres\nDigest: sha256:abc\n"
                 "Status: Downloaded newer image\n4f4fb700ef54: Pull complete\n0123456789ab: Waiting\n")
        lines = run(noise + "\n".join(f"error number {n}" for n in range(10)))
        self.assertEqual(len(lines), 4)
        self.assertNotIn("Pulling", "\n".join(lines))
        self.assertNotIn("Waiting", "\n".join(lines))  # a layer line is dropped by its anchored pattern

    def test_main_prints_the_redacted_lines(self):
        out = io.StringIO()
        import contextlib
        with contextlib.redirect_stdout(out):
            redact.main(["STAGING_DB_OWNER_URL"], ENV, io.StringIO('FATAL: role "etaye_owner" does not exist, host ep-cool-name-123.eu-central-1.aws.neon.tech'))
        self.assertClean([out.getvalue()])
        self.assertIn("does not exist", out.getvalue())


if __name__ == "__main__":
    unittest.main()
