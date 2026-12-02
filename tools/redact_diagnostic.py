"""Prints a redacted excerpt of the error text of the failed preflight queries (story 11.4).

The log and the artifacts of a public repository are world-readable, and libpq names the server, the database and the role in its
messages. The excerpt keeps the fixed phrases of the message, which say what failed, and removes everything that could identify the
connection: the exact values of the two connection secrets, any quoted text, addresses and host names. Container pull noise is dropped.
Reads the text on the standard input and the names of the environment variables that hold the secrets on the command line.
"""

import os
import re
import sys
from urllib.parse import quote

from db_connection import parse

NOISE = re.compile(r"Unable to find image|Pulling from|Digest: |Status: |Pulling fs layer|Download complete|Pull complete")
LAYER = re.compile(r"^[0-9a-f]{12}: ")  # anchored on its own: a caret inside an alternation of a larger pattern never matches
QUOTED = re.compile(r'"[^"]*"|\'[^\']*\'')
# IPv4, bracketed IPv6, and IPv6 in any compressed form (::1, fe80::1%eth0, 2001:db8::1, ::ffff:192.0.2.1): hexadecimal groups with at
# least two colons, which no English phrase of a libpq message has.
ADDRESS = re.compile(
    r"\b(?:\d{1,3}\.){3}\d{1,3}\b|\[[0-9A-Fa-f:.]+\]|(?<![\w:])(?:[0-9A-Fa-f]{0,4}:){2,}[0-9A-Fa-f.:]*(?:%[\w.-]+)?(?![\w])"
)
HOST = re.compile(r"(?<![/\w.-])[A-Za-z0-9][A-Za-z0-9-]*(?:\.[A-Za-z0-9-]+)+(?![\w/-])")
KEEP = {"pg_hba.conf", "pg_hba"}
MAX_LINES = 4
MAX_CHARS = 220


def secret_values(names, environ):
    values = set()
    insecure = environ.get("ETAYE_MIGRATE_INSECURE") == "1"
    for name in names:
        uri = environ.get(name, "")
        if not uri:
            continue
        values.add(uri)
        try:
            fields = parse(uri, insecure=insecure)
        except ValueError:
            continue
        for key in ("host", "user", "database", "password"):
            values.add(fields[key])
        values.add(quote(fields["password"], safe=""))
    return sorted((value for value in values if len(value) >= 3), key=len, reverse=True)


def redact(text, secrets):
    lines = []
    for line in text.splitlines():
        if NOISE.search(line) or LAYER.match(line) or not line.strip():
            continue
        for value in secrets:
            line = re.sub(re.escape(value), "<redacted>", line, flags=re.I)
        line = QUOTED.sub("<q>", line)
        line = ADDRESS.sub("<addr>", line)
        line = HOST.sub(lambda match: match.group(0) if match.group(0) in KEEP else "<host>", line)
        line = " ".join(line.split())[:MAX_CHARS]
        if line not in lines:
            lines.append(line)
    return lines[:MAX_LINES]


def main(argv=None, environ=None, stdin=None):
    argv = sys.argv[1:] if argv is None else argv
    environ = os.environ if environ is None else environ
    stdin = sys.stdin if stdin is None else stdin
    for line in redact(stdin.read(), secret_values(argv, environ)):
        print(line)
    return 0


if __name__ == "__main__":
    sys.exit(main())
