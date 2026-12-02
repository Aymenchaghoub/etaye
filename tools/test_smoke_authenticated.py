import io
import json
import os
import tempfile
import threading
import unittest
from contextlib import redirect_stderr, redirect_stdout
from http.server import BaseHTTPRequestHandler, HTTPServer

import smoke_authenticated as smoke

USER, PASSWORD = "synthetic.user@example.test", "stand-in-password-value"
OWN = "/api/v1/practices/%s/records/%s" % (smoke.fixture_id("PRA-A"), smoke.fixture_id("R-A-001"))
FOREIGN_OWN_ROUTE = "/api/v1/practices/%s/records/%s" % (smoke.fixture_id("PRA-A"), smoke.fixture_id("R-B-001"))
FOREIGN_ROUTE = "/api/v1/practices/%s/records/%s" % (smoke.fixture_id("PRA-B"), smoke.fixture_id("R-B-001"))


def make_handler(options):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def reply(self, status, body=b"{}"):
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            if self.path == "/api/v1/csrf":
                self.send_header("Set-Cookie", "JSESSIONID=stand-in; Path=/")
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            if self.path == "/api/v1/csrf":
                body = b"{}" if options.get("bad_csrf") else json.dumps({"headerName": "X-CSRF-TOKEN", "token": "t"}).encode()
                return self.reply(options.get("csrf_status", 200), body)
            if not options.get("signed_in"):
                return self.reply(401)
            routes = {OWN: options.get("own", 200), FOREIGN_OWN_ROUTE: options.get("foreign_own", 404),
                      FOREIGN_ROUTE: options.get("foreign_route", 404)}
            if self.path in routes:
                return self.reply(routes[self.path], b'{"id":"x"}' if routes[self.path] == 200 and not options.get("list_body") else b"[]")
            return self.reply(404)

        def do_POST(self):
            length = int(self.headers.get("Content-Length", "0"))
            payload = json.loads(self.rfile.read(length))
            ok = (self.path == "/api/v1/session" and self.headers.get("X-CSRF-TOKEN") == "t"
                  and payload == {"email": USER, "password": options.get("password", PASSWORD)})
            if ok:
                options["signed_in"] = True
                return self.reply(200)
            return self.reply(401)
    return Handler


class Server:
    def __init__(self, **options):
        self.options = options
        self.httpd = HTTPServer(("127.0.0.1", 0), make_handler(options))
        self.url = "http://127.0.0.1:%d" % self.httpd.server_port

    def __enter__(self):
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()
        return self

    def __exit__(self, *exc):
        self.httpd.shutdown()
        self.httpd.server_close()


def names(checks):
    return {check["name"]: check["passed"] for check in checks}


class AuthenticatedSmokeTest(unittest.TestCase):
    def run_checks(self, **options):
        with Server(**options) as server:
            return smoke.run(server.url, USER, PASSWORD)

    def test_fixture_identifiers_match_the_demo_schema_function(self):
        self.assertEqual("be25ecc3-a0e7-d887-ab64-49147f706718", smoke.fixture_id("PRA-A"))

    def test_every_check_passes_against_a_conforming_application(self):
        checks = self.run_checks()
        self.assertEqual(5, len(checks))
        self.assertTrue(all(check["passed"] for check in checks), checks)

    def test_a_wrong_password_stops_after_the_failed_sign_in(self):
        checks = self.run_checks(password="another")
        self.assertEqual({"csrf-token-issued": True, "sign-in-succeeds": False}, names(checks))

    def test_a_missing_csrf_token_stops_at_once(self):
        self.assertEqual({"csrf-token-issued": False}, names(self.run_checks(bad_csrf=True)))
        self.assertEqual({"csrf-token-issued": False}, names(self.run_checks(csrf_status=503)))

    def test_an_unreadable_own_record_fails(self):
        for status in (403, 404, 500):
            checks = self.run_checks(own=status)
            self.assertFalse(names(checks)["reads-own-practice-record"], status)
            self.assertNotIn("refuses-foreign-record-on-own-route", names(checks))

    def test_an_own_record_that_is_not_a_json_object_fails(self):
        self.assertFalse(names(self.run_checks(list_body=True))["reads-own-practice-record"])

    def test_a_foreign_record_that_is_readable_fails_the_isolation_checks(self):
        checks = names(self.run_checks(foreign_own=200, foreign_route=200))
        self.assertFalse(checks["refuses-foreign-record-on-own-route"])
        self.assertFalse(checks["refuses-foreign-record-on-foreign-route"])

    def test_the_refusal_must_be_the_not_found_of_the_matrix_not_any_error(self):
        for status in (403, 500):
            checks = names(self.run_checks(foreign_own=status, foreign_route=status))
            self.assertFalse(checks["refuses-foreign-record-on-own-route"], status)

    def test_an_unreachable_host_fails_without_an_exception(self):
        self.assertEqual({"csrf-token-issued": False}, names(smoke.run("http://127.0.0.1:9", USER, PASSWORD)))


class MainTest(unittest.TestCase):
    def call(self, argv, environ):
        out, err = io.StringIO(), io.StringIO()
        with redirect_stdout(out), redirect_stderr(err):
            status = smoke.main(argv, environ)
        return status, out.getvalue(), err.getvalue()

    def test_the_evidence_and_the_output_carry_no_account_value(self):
        with Server() as server, tempfile.TemporaryDirectory() as directory:
            path = os.path.join(directory, "evidence.json")
            status, out, err = self.call(["x", server.url, path], {"ETAYE_SMOKE_USER": USER, "ETAYE_SMOKE_PASSWORD": PASSWORD})
            with open(path, encoding="utf-8") as handle:
                evidence = handle.read()
        self.assertEqual(0, status)
        self.assertEqual("passed", json.loads(evidence)["authenticated"])
        for text in (evidence, out, err):
            self.assertNotIn(PASSWORD, text)
            self.assertNotIn(USER, text)
        self.assertIn("PASS sign-in-succeeds", out)

    def test_a_failing_check_gives_a_failed_evidence_and_status_one(self):
        with Server(foreign_route=200) as server, tempfile.TemporaryDirectory() as directory:
            path = os.path.join(directory, "evidence.json")
            status, out, _ = self.call(["x", server.url, path], {"ETAYE_SMOKE_USER": USER, "ETAYE_SMOKE_PASSWORD": PASSWORD})
            with open(path, encoding="utf-8") as handle:
                self.assertEqual("failed", json.load(handle)["authenticated"])
        self.assertEqual(1, status)
        self.assertIn("FAIL refuses-foreign-record-on-foreign-route", out)

    def test_an_unconfigured_account_or_a_bad_argument_is_a_usage_error(self):
        self.assertEqual(2, self.call(["x", "https://host.example.invalid", "e.json"], {})[0])
        self.assertEqual(2, self.call(["x", "https://host.example.invalid", "e.json"], {"ETAYE_SMOKE_USER": USER})[0])
        self.assertEqual(2, self.call(["x", "http://example.com", "e.json"], {"ETAYE_SMOKE_USER": USER, "ETAYE_SMOKE_PASSWORD": PASSWORD})[0])
        self.assertEqual(2, self.call(["x"], {})[0])


if __name__ == "__main__":
    unittest.main()
