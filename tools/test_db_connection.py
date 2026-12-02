import io
import unittest
from contextlib import redirect_stderr, redirect_stdout

import db_connection as connection

GOOD = "postgresql://etaye_owner:p%40ss%2Fword@ep-x.eu-central-1.aws.neon.tech:5432/etaye_demo_cloud?sslmode=verify-full"


def run(argv, environ):
    out, err = io.StringIO(), io.StringIO()
    with redirect_stdout(out), redirect_stderr(err):
        code = connection.main(argv, environ)
    return code, out.getvalue(), err.getvalue()


class ParseTest(unittest.TestCase):
    def test_a_good_uri_is_split_and_the_password_decoded(self):
        parsed = connection.parse(GOOD)
        self.assertEqual((parsed["host"], parsed["port"], parsed["database"], parsed["user"]),
                         ("ep-x.eu-central-1.aws.neon.tech", "5432", "etaye_demo_cloud", "etaye_owner"))
        self.assertEqual(parsed["password"], "p@ss/word")
        self.assertIn("sslmode=verify-full", parsed["jdbc"])
        self.assertNotIn("password", parsed["jdbc"])
        self.assertNotIn("p@ss", parsed["jdbc"])

    def test_the_default_port_and_the_default_tls_mode(self):
        parsed = connection.parse("postgres://etaye_admin:x@h.example/etaye_demo_cloud")
        self.assertEqual((parsed["port"], parsed["sslmode"]), ("5432", "verify-full"))

    def test_every_malformed_part_is_refused(self):
        for uri in (
            "mysql://u:p@h/db", "postgresql://u:p@/db", "postgresql://u:p@h/", "postgresql://u:p@h/DB-1",
            "postgresql://:p@h/db", "postgresql://Bad-User:p@h/db", "postgresql://u@h/db", "postgresql://u:@h/db",
            "postgresql://u:p@h:99999/db", "postgresql://u:p@h/db?options=-c%20x", "postgresql://u:p@h/db?sslmode=disable",
            "postgresql://u:p@h/db?sslmode=verify-full&sslmode=verify-full", "postgresql://u:p@h/db?sslmode=require",
            "postgresql://u:p%0Aq@h/db", "postgresql://u:p@h_1/db",
        ):
            with self.subTest(uri=uri), self.assertRaises(ValueError):
                connection.parse(uri)

    def test_only_a_rehearsal_may_skip_tls(self):
        local = "postgresql://etaye_owner:x@127.0.0.1:55432/etaye_rehearsal?sslmode=disable"
        with self.assertRaises(ValueError):
            connection.parse(local)
        self.assertEqual(connection.parse(local, insecure=True)["jdbc"].split("?")[1], "sslmode=disable")


class CommandTest(unittest.TestCase):
    def test_a_field_is_printed_from_the_named_variable(self):
        self.assertEqual(run(["database", "STAGING_DB_OWNER_URL"], {"STAGING_DB_OWNER_URL": GOOD}), (0, "etaye_demo_cloud\n", ""))

    def test_a_refusal_never_prints_the_value(self):
        secret = "postgresql://u:SuperSecret@h/db?options=x"
        code, out, err = run(["password", "STAGING_DB_OWNER_URL"], {"STAGING_DB_OWNER_URL": secret})
        self.assertEqual(code, 2)
        self.assertNotIn("SuperSecret", out + err)
        self.assertIn("STAGING_DB_OWNER_URL", err)

    def test_an_unset_variable_a_bad_field_or_a_bad_name_is_a_usage_error(self):
        self.assertEqual(run(["host", "STAGING_DB_OWNER_URL"], {})[0], 2)
        self.assertEqual(run(["token", "STAGING_DB_OWNER_URL"], {"STAGING_DB_OWNER_URL": GOOD})[0], 2)
        self.assertEqual(run(["host", "bad name"], {})[0], 2)
        self.assertEqual(run(["host"], {})[0], 2)

    def test_the_rehearsal_switch_is_read_from_the_environment(self):
        environ = {"X_URL": "postgresql://etaye_owner:x@localhost:5432/etaye_r?sslmode=disable"}
        self.assertEqual(run(["sslmode", "X_URL"], environ)[0], 2)
        environ["ETAYE_MIGRATE_INSECURE"] = "1"
        self.assertEqual(run(["sslmode", "X_URL"], environ), (0, "disable\n", ""))


if __name__ == "__main__":
    unittest.main()
