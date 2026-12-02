#!/usr/bin/env bash
set -euo pipefail
umask 077

# Read-only proof of the two staging database connections and of the privileges the migration and the restore need (story 11.4). It
# connects as the owner and as the administrator with the environment secrets, reads the catalogs and the Flyway history, takes a
# schema-only dump to a file it removes, and writes nothing to the database. It prints the names of the checks, never a value.
# Run by .github/workflows/verify-staging-database.yml, and again at the start of every live migration.

: "${RUNNER_TEMP:?}"
# shellcheck source=tools/migrate_lib.sh
source "$(dirname "$0")/migrate_lib.sh"
status=0
migration_preflight || status=$?
migration_cleanup || true
if [[ "$status" -eq 0 ]]; then echo "PREFLIGHT PASSED"; else echo "PREFLIGHT FAILED" >&2; fi
exit "$status"
