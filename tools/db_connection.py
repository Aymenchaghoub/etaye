"""Reads a PostgreSQL connection URI from a named environment variable and prints one validated field (story 11.4).

The staging chain holds two connection URIs as secrets of the GitHub environment `staging`. A URI is read from the
environment, never from a command line, and every refusal names the field and never the value. The connection must use
full certificate verification unless a local rehearsal asks for none (ETAYE_MIGRATE_INSECURE=1).
"""

import os
import re
import sys
from urllib.parse import parse_qsl, unquote, urlsplit

FIELDS = ("host", "port", "database", "user", "password", "sslmode", "jdbc")
NAME = re.compile(r"^[a-z][a-z0-9_]{0,62}$")
HOST = re.compile(r"^[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$")
ALLOWED_QUERY = {"sslmode", "channel_binding"}
JDBC_TLS = "sslmode=verify-full&sslfactory=org.postgresql.ssl.DefaultJavaSSLFactory"


def parse(uri, insecure=False):
    parts = urlsplit(uri)
    if parts.scheme not in ("postgresql", "postgres"):
        raise ValueError("scheme")
    host = parts.hostname or ""
    if not HOST.fullmatch(host):
        raise ValueError("host")
    port = parts.port or 5432
    if not 0 < port < 65536:
        raise ValueError("port")
    database = parts.path[1:]
    if not NAME.fullmatch(database):
        raise ValueError("database")
    user = unquote(parts.username or "")
    if not NAME.fullmatch(user):
        raise ValueError("user")
    password = unquote(parts.password or "")
    if not password or "\n" in password or "\r" in password:
        raise ValueError("password")
    query = parse_qsl(parts.query, keep_blank_values=True)
    if {key for key, _ in query} - ALLOWED_QUERY or len({key for key, _ in query}) != len(query):
        raise ValueError("query")
    sslmode = dict(query).get("sslmode", "verify-full")
    if sslmode != "verify-full" and not (insecure and sslmode in ("disable", "prefer")):
        raise ValueError("sslmode")
    jdbc_tls = JDBC_TLS if sslmode == "verify-full" else f"sslmode={sslmode}"
    return {"host": host, "port": str(port), "database": database, "user": user, "password": password,
            "sslmode": sslmode, "jdbc": f"jdbc:postgresql://{host}:{port}/{database}?{jdbc_tls}"}


def main(argv=None, environ=None):
    argv = sys.argv[1:] if argv is None else argv
    environ = os.environ if environ is None else environ
    if len(argv) != 2 or argv[0] not in FIELDS or not re.fullmatch(r"[A-Z][A-Z0-9_]*", argv[1]):
        print("usage: db_connection.py <field> <ENVIRONMENT_VARIABLE>", file=sys.stderr)
        return 2
    uri = environ.get(argv[1], "")
    if not uri:
        print(f"{argv[1]} is not set", file=sys.stderr)
        return 2
    try:
        value = parse(uri, insecure=environ.get("ETAYE_MIGRATE_INSECURE") == "1")[argv[0]]
    except ValueError as exc:
        print(f"{argv[1]} is not an acceptable PostgreSQL connection URI: invalid {exc}", file=sys.stderr)
        return 2
    print(value)
    return 0


if __name__ == "__main__":
    sys.exit(main())
