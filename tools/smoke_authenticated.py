"""Authenticated smoke checks of a staged candidate (story 11.9, AT-054, UD-128 N1).

Usage: smoke_authenticated.py <https://candidate-label-host> <evidence.json>
The account comes from the environment, set by the operator in the `staging` environment: ETAYE_SMOKE_USER (a synthetic account of
the fixture) and ETAYE_SMOKE_PASSWORD (its password). Nothing is written to the application: the checks sign in, read one record of the
account's practice and request two records of the other practice, which must be refused as not found (the isolation matrix, rows
REC-HIDDEN-FOREIGN-ID and REC-HIDDEN-FOREIGN-PRACTICE). The evidence holds check names and outcomes only: never the account, the
password, a cookie, a token or a response body. Exit status 0 when every check passed, 1 otherwise.
"""

import http.cookiejar
import json
import re
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

# The deterministic identifiers of the fixture rows, `md5('etaye-design-v1/' || alias)::uuid` in the demo schema. They are constants here
# (the test recomputes them from the alias): the script never hashes anything.
FIXTURES = {
    "PRA-A": "be25ecc3-a0e7-d887-ab64-49147f706718",
    "PRA-B": "65696517-3eff-da90-ae10-0bd4d7616a64",
    "R-A-001": "13add2de-e7d5-342c-5ac5-7f718d04f6a4",
    "R-B-001": "ee8875a3-50a9-d526-3c99-d250cc43bdad",
}
OWN_PRACTICE, OWN_RECORD = "PRA-A", "R-A-001"
FOREIGN_PRACTICE, FOREIGN_RECORD = "PRA-B", "R-B-001"
TIMEOUT = 60
# The first request wakes the database after a cold start (measured at 42 s on 2026-12-02, runbook): a transient answer of the proxy is
# retried a few times before the check fails. Only this first, side-effect-free read is retried, never the sign-in.
CSRF_ATTEMPTS, CSRF_PAUSE = 5, 10
TRANSIENT = (0, 502, 503, 504)
# HTTPS only; plain HTTP is accepted for the loopback address so that the tests can run against a local stand-in.
HOST = re.compile(r"^(https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?|http://127\.0\.0\.1:[0-9]{2,5})$")


def fixture_id(alias):
    return FIXTURES[alias]


class Client:
    def __init__(self, base):
        self.base = base
        self.jar = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar), _NoRedirect())

    def request(self, method, path, body=None, headers=None):
        data = None if body is None else json.dumps(body).encode()
        request = urllib.request.Request(self.base + path, data=data, method=method)
        request.add_header("Accept", "application/json")
        if data is not None:
            request.add_header("Content-Type", "application/json")
        for name, value in (headers or {}).items():
            request.add_header(name, value)
        try:
            with self.opener.open(request, timeout=TIMEOUT) as response:
                return response.status, response.read()
        except urllib.error.HTTPError as error:
            with error:
                return error.code, error.read()
        except (urllib.error.URLError, TimeoutError, OSError):
            return 0, b""


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def parse_object(raw):
    try:
        value = json.loads(raw)
    except (ValueError, UnicodeDecodeError):
        return None
    return value if isinstance(value, dict) else None


def run(base, user, password):
    """The checks, in order; the first three gate the rest (a failure makes the next ones meaningless). Returns [{name, passed}]."""
    checks, client, state = [], Client(base), {}

    def record(name, passed):
        checks.append({"name": name, "passed": bool(passed)})
        return passed

    def csrf_token():
        status, raw = 0, b""
        for attempt in range(CSRF_ATTEMPTS):
            status, raw = client.request("GET", "/api/v1/csrf")
            if status not in TRANSIENT:
                break
            if attempt + 1 < CSRF_ATTEMPTS:
                time.sleep(CSRF_PAUSE)
        state["csrf"] = parse_object(raw) if status == 200 else None
        csrf = state["csrf"]
        return record("csrf-token-issued", csrf and isinstance(csrf.get("headerName"), str) and isinstance(csrf.get("token"), str))

    def sign_in():
        csrf = state["csrf"]
        status, _ = client.request("POST", "/api/v1/session", {"email": user, "password": password},
                                   {csrf["headerName"]: csrf["token"]})
        return record("sign-in-succeeds", status == 200)

    def read_own_record():
        own_practice, own_record = FIXTURES[OWN_PRACTICE], FIXTURES[OWN_RECORD]
        status, raw = client.request("GET", "/api/v1/practices/%s/records/%s" % (own_practice, own_record))
        body = parse_object(raw) if status == 200 else None
        # The record read must be the one asked for (the API returns its own id and its practice), not any JSON object.
        return record("reads-own-practice-record", body is not None and body.get("id") == own_record and body.get("practiceId") == own_practice)

    def refuse_foreign_records():
        foreign_via_own = "/api/v1/practices/%s/records/%s" % (FIXTURES[OWN_PRACTICE], FIXTURES[FOREIGN_RECORD])
        foreign_via_other = "/api/v1/practices/%s/records/%s" % (FIXTURES[FOREIGN_PRACTICE], FIXTURES[FOREIGN_RECORD])
        status, _ = client.request("GET", foreign_via_own)
        record("refuses-foreign-record-on-own-route", status == 404)
        status, _ = client.request("GET", foreign_via_other)
        record("refuses-foreign-record-on-foreign-route", status == 404)

    for step in (csrf_token, sign_in, read_own_record):
        if not step():
            break
    else:
        refuse_foreign_records()
    return checks


def evidence_path(raw, environ):
    """The evidence file, only as a `.json` file under the runner's temporary directory (or the system one); None otherwise."""
    roots = [Path(tempfile.gettempdir()).resolve()]
    if environ.get("RUNNER_TEMP"):
        roots.append(Path(environ["RUNNER_TEMP"]).resolve())
    path = Path(raw).resolve()
    return path if path.suffix == ".json" and any(path.is_relative_to(root) for root in roots) else None


def main(argv, environ):
    if len(argv) != 3 or not HOST.fullmatch(argv[1]):
        print("Usage: smoke_authenticated.py https://<host> <evidence.json>", file=sys.stderr)
        return 2
    user, password = environ.get("ETAYE_SMOKE_USER", ""), environ.get("ETAYE_SMOKE_PASSWORD", "")
    if not user or not password:
        print("The smoke account is not configured.", file=sys.stderr)
        return 2
    target = evidence_path(argv[2], environ)
    if target is None:
        print("The evidence file must be a .json file in the temporary directory of the runner.", file=sys.stderr)
        return 2
    checks = run(argv[1], user, password)
    passed = bool(checks) and all(check["passed"] for check in checks) and len(checks) == 5
    with open(target, "w", encoding="utf-8") as handle:
        json.dump({"authenticated": "passed" if passed else "failed", "checks": checks}, handle)
    for check in checks:
        print(("PASS " if check["passed"] else "FAIL ") + check["name"])
    return 0 if passed else 1


if __name__ == "__main__":
    import os
    sys.exit(main(sys.argv, os.environ))
