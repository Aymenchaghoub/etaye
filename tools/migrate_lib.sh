#!/usr/bin/env bash
# Functions sourced by tools/stage_azure_demo.sh (story 11.4, ADR-017 choices 2 and 3). Never run directly.
#
# The migration runs in the GitHub runner with the signed migrator image of the release, against the staging database, and
# the safety net stays on the runner's disk: a logical backup taken before the first write is restored when a later step
# of the same job fails, and is never uploaded. Two connection URIs come from the environment, never from a command line:
#   STAGING_DB_OWNER_URL  the schema owner, which runs Flyway
#   STAGING_DB_ADMIN_URL  the administrator of the dedicated database, which takes the backup (a schema owner under forced
#                         row-level security cannot dump every row) and restores it
# Nothing here prints a connection value; evidence holds version numbers and sizes only. A restore replays the snapshot taken before the
# migration: rows written to the database after it (by the serving revision) are lost, which ADR-017 choice 3 accepts for synthetic data.

ETAYE_ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
migration_state=none   # none: nothing to undo, began: the backup exists and the schema may have changed, done: finished
migration_dir=
migration_evidence=${RUNNER_TEMP:-/tmp}/migration-evidence.json
migration_errors=$(mktemp "${RUNNER_TEMP:-/tmp}/etaye-migration-errors.XXXXXX")
migration_before='[]'
migration_pending='[]'
migration_image=
migration_network=()

# Load one connection (the name of the environment variable holding its URI) into the environment of the calling subshell.
_mg_load() {
    local name=$1
    PGHOST=$(python3 "$ETAYE_ROOT/tools/db_connection.py" host "$name") &&
        PGPORT=$(python3 "$ETAYE_ROOT/tools/db_connection.py" port "$name") &&
        PGDATABASE=$(python3 "$ETAYE_ROOT/tools/db_connection.py" database "$name") &&
        PGUSER=$(python3 "$ETAYE_ROOT/tools/db_connection.py" user "$name") &&
        PGPASSWORD=$(python3 "$ETAYE_ROOT/tools/db_connection.py" password "$name") &&
        PGSSLMODE=$(python3 "$ETAYE_ROOT/tools/db_connection.py" sslmode "$name") &&
        FLYWAY_URL=$(python3 "$ETAYE_ROOT/tools/db_connection.py" jdbc "$name") || return 1
    FLYWAY_USER=$PGUSER
    FLYWAY_PASSWORD=$PGPASSWORD
    [[ "$PGSSLMODE" == verify-full ]] && { PGSSLROOTCERT=system; PGCHANNELBINDING=require; } || true
    [[ -z "${GITHUB_ACTIONS:-}" ]] || printf '::add-mask::%s\n' "$PGPASSWORD"
    export PGHOST PGPORT PGDATABASE PGUSER PGPASSWORD PGSSLMODE FLYWAY_URL FLYWAY_USER FLYWAY_PASSWORD
    [[ -z "${PGSSLROOTCERT:-}" ]] || export PGSSLROOTCERT PGCHANNELBINDING
}

_mg_flyway() {
    docker run --rm "${migration_network[@]}" -e FLYWAY_URL -e FLYWAY_USER -e FLYWAY_PASSWORD \
        -e FLYWAY_LOCATIONS=filesystem:/flyway/schema -e FLYWAY_GROUP=true -e FLYWAY_VALIDATE_MIGRATION_NAMING=true \
        -e FLYWAY_CONNECT_RETRIES=3 ${ETAYE_FLYWAY_TARGET:+-e FLYWAY_TARGET="$ETAYE_FLYWAY_TARGET"} \
        "$migration_image" -outputType=json "$@" 2>>"$migration_errors"
}

# The PostgreSQL client tools run from a pinned image, so the client always matches the server major version.
_mg_pg() {
    docker run --rm "${migration_network[@]}" --user "$(id -u):$(id -g)" \
        -e PGHOST -e PGPORT -e PGDATABASE -e PGUSER -e PGPASSWORD -e PGSSLMODE ${PGSSLROOTCERT:+-e PGSSLROOTCERT -e PGCHANNELBINDING} \
        -v "$migration_dir:/backup:z" "${ETAYE_PG_TOOLS_IMAGE:-postgres:18@sha256:c699303802144847d238196173655dbbecf7a96aeca1565f2b02eb671a1f0b6b}" "$@" \
        2>>"$migration_errors"
}

# What the tools wrote to their error stream, with the connection details removed: the log of a public repository is world-readable,
# and libpq names the server, the database and the role in its messages.
_mg_show_errors() {
    [[ -s "$migration_errors" ]] || return 0
    tail -n 3 "$migration_errors" | cut -c1-300 | sed -E \
        -e 's#(jdbc:postgresql://)[^ ]*#\1<redacted>#g' -e 's#(server at )"[^"]*"#\1"<redacted>"#g' \
        -e 's#(user |role |database )"[^"]*"#\1"<redacted>"#Ig' -e 's#(host=|user=|dbname=|password=)[^ ]*#\1<redacted>#Ig' \
        -e 's#(password|passwd|pwd)[^ ]*#\1=***#Ig' >&2 || true
}

# JSON object of the Flyway state: {applied: [versions], pending: [versions]}.
_mg_state() {
    local info
    info=$( (_mg_load STAGING_DB_OWNER_URL && _mg_flyway info) ) || return 1
    jq -ce '{applied: [.migrations[] | select(.state == "Success") | .version],
             pending: [.migrations[] | select(.state == "Pending") | .version]}' <<<"$info"
}

# The first line of the Flyway error, with anything that looks like a credential removed. A connection URI never appears in it:
# Flyway reports the JDBC URL without the password, which the owner supplies through its environment.
_mg_reason() {
    jq -r '.error.message // empty' <<<"$1" 2>/dev/null | head -n 3 | cut -c1-300 | sed -E \
        -e 's#(jdbc:postgresql://)[^ ]*#\1<redacted>#g' -e 's/(password|passwd|pwd)[^ ]*/\1=***/Ig' >&2 || true
    _mg_show_errors
}

migration_record() { # mode, then jq arguments building the evidence document
    local mode=$1; shift
    jq -n --arg mode "$mode" "$@" > "$migration_evidence"
}

migration_missing_secrets() {
    [[ -n "${STAGING_DB_OWNER_URL:-}" && -n "${STAGING_DB_ADMIN_URL:-}" ]]
}

# Back up, migrate, validate and prove that a second run changes nothing. Returns 0 when the schema is current, 1 on a failure
# (after the backup exists the caller must call migration_restore), 3 when the secrets are not available.
migration_begin() {
    local manifest=$1 source=$2 active=$3 state executed
    if ! migration_missing_secrets; then
        echo 'The staging database connections are not available: the migration cannot run.' >&2
        migration_record migration-secrets-missing --arg sha "$source" --arg active "$active" \
            '{mode:$mode,sourceSha:$sha,activeSourceSha:$active}'
        return 3
    fi
    migration_image=${ETAYE_MIGRATOR_IMAGE:-$(jq -er '.images.migrate.reference' "$manifest")}
    [[ -n "${ETAYE_MIGRATOR_IMAGE:-}" || "$migration_image" =~ ^ghcr\.io/aymenchaghoub/etaye-migrate@sha256:[a-f0-9]{64}$ ]] ||
        { echo 'The migrator reference of the manifest is not an expected image digest.' >&2; return 1; }
    [[ -z "${ETAYE_MIGRATE_NETWORK:-}" ]] || migration_network=(--network "$ETAYE_MIGRATE_NETWORK")

    state=$(_mg_state) || { echo 'Flyway could not read the migration state.' >&2; migration_record state-unreadable '{mode:$mode}'; return 1; }
    migration_before=$(jq -c .applied <<<"$state")
    migration_pending=$(jq -c .pending <<<"$state")
    echo "Pending migrations before any write: $(jq -r 'join(", ")' <<<"$migration_pending")"
    (_mg_load STAGING_DB_OWNER_URL && _mg_flyway validate >/dev/null) ||
        { echo 'Flyway validation failed before any change.' >&2; migration_record validate-failed-before \
            --argjson pending "$migration_pending" '{mode:$mode,pending:$pending}'; return 1; }
    if [[ "$migration_pending" == '[]' ]]; then
        migration_record nothing-pending --argjson applied "$migration_before" '{mode:$mode,applied:$applied}'
        return 0
    fi

    migration_dir=$(mktemp -d "${RUNNER_TEMP:-/tmp}/etaye-backup.XXXXXX")
    # A role under row-level security may dump a filtered table without an error and the restore would then look complete: only a
    # superuser or a role with BYPASSRLS may take the backup.
    [[ "$( (_mg_load STAGING_DB_ADMIN_URL && _mg_pg psql -X -w -Atc 'select rolsuper or rolbypassrls from pg_roles where rolname = current_user') 2>/dev/null)" == t ]] ||
        { echo 'The administrator connection is neither a superuser nor a role that bypasses row-level security: a backup could be incomplete.' >&2
          migration_record backup-role-insufficient '{mode:$mode}'; return 1; }
    migration_state=began
    (_mg_load STAGING_DB_ADMIN_URL && _mg_pg sh -c 'pg_dump --format=custom --no-password --schema=public --schema=etaye_demo --file=/backup/staging.dump') ||
        { echo 'The backup failed: nothing was migrated.' >&2; _mg_show_errors; migration_state=none; migration_record backup-failed \
            --argjson pending "$migration_pending" '{mode:$mode,pending:$pending}'; return 1; }
    [[ -s "$migration_dir/staging.dump" ]] ||
        { echo 'The backup is empty.' >&2; migration_state=none; migration_record backup-empty '{mode:$mode}'; return 1; }
    (_mg_load STAGING_DB_ADMIN_URL && _mg_pg sh -c 'pg_restore --list /backup/staging.dump >/dev/null') ||
        { echo 'The backup cannot be read back.' >&2; migration_state=none; migration_record backup-unreadable '{mode:$mode}'; return 1; }

    executed=$( (_mg_load STAGING_DB_OWNER_URL && _mg_flyway migrate) ) ||
        { echo 'The migration failed.' >&2; _mg_reason "$executed"; migration_record migration-failed \
            --argjson pending "$migration_pending" '{mode:$mode,pending:$pending}'; return 1; }
    jq -e --argjson pending "$migration_pending" '.success == true and .migrationsExecuted == ($pending | length)' <<<"$executed" >/dev/null ||
        { echo 'The migration did not apply exactly the pending set.' >&2; return 1; }
    (_mg_load STAGING_DB_OWNER_URL && _mg_flyway validate >/dev/null) ||
        { echo 'Flyway validation failed after the migration.' >&2; return 1; }
    executed=$( (_mg_load STAGING_DB_OWNER_URL && _mg_flyway migrate) ) &&
        jq -e '.success == true and .migrationsExecuted == 0' <<<"$executed" >/dev/null ||
        { echo 'A second migration changed something: the step is not idempotent.' >&2; return 1; }
    state=$(_mg_state) || return 1
    migration_record migrated --argjson before "$migration_before" --argjson pending "$migration_pending" \
        --argjson after "$(jq -c .applied <<<"$state")" --arg size "$(stat -c %s "$migration_dir/staging.dump")" \
        '{mode:$mode,applied:{before:$before,after:$after},pending:$pending,backupBytes:($size|tonumber),idempotent:true}'
    return 0
}

# Restore the backup when it exists and a step after it failed, then check that the schema is back to where it started.
migration_restore() {
    [[ "$migration_state" == began ]] || return 0
    echo 'A step failed after the backup: restoring the staging database from the backup on the runner.' >&2
    local state
    # One transaction: drop what the migration created (a plain `pg_restore --clean` cannot, it only knows the objects of the
    # dump), recreate the schemas the way the provisioning does, and replay the dump. If the replay fails, nothing changed.
    if (_mg_load STAGING_DB_ADMIN_URL && _mg_pg sh -c \
        "pg_restore --list /backup/staging.dump | sed -E '/^[0-9]+; .* SCHEMA - public /d' > /backup/restore.list &&
         { printf '%s\n' 'DROP SCHEMA IF EXISTS etaye_demo CASCADE;' 'DROP SCHEMA public CASCADE;' 'CREATE SCHEMA public;' \
             'CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;'
           pg_restore --use-list=/backup/restore.list --file=- /backup/staging.dump; } |
         psql -X -q -w -v ON_ERROR_STOP=1 --single-transaction >/dev/null") &&
        state=$(_mg_state) && [[ "$(jq -c .applied <<<"$state")" == "$migration_before" ]]; then
        migration_state=none
        migration_record restored --argjson before "$migration_before" --argjson pending "$migration_pending" \
            '{mode:$mode,restoredTo:$before,pending:$pending}'
        echo 'The staging database is back at the versions it had before the migration.' >&2
        return 0
    fi
    migration_record restore-failed --argjson before "$migration_before" '{mode:$mode,expected:$before}'
    echo 'The restore failed: the Neon restore history (six hours) is the manual fallback.' >&2
    return 1
}

# The backup lives only for the duration of the job: remove it whatever happened.
migration_cleanup() {
    [[ -z "$migration_dir" ]] || rm -rf -- "$migration_dir"
    migration_dir=
    rm -f -- "$migration_errors"
}
