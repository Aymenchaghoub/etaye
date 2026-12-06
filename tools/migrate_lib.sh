#!/usr/bin/env bash
# Functions sourced by tools/stage_azure_demo.sh (story 11.4, ADR-017 choices 2 and 3). Never run directly.
#
# The migration runs in the GitHub runner with the signed migrator image of the release, against the staging database, and
# the safety net stays on the runner's disk: a logical backup taken before the first write is restored when a later step
# of the same job fails, subject to the D-34 restore restriction below. The backup is never uploaded.
# Two connection URIs come from the environment, never from a command line:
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
migration_reason=migration-secrets-missing   # why a return of 3 stopped the run, for the staging evidence
migration_checks='[]'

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
    # Full verification against the root certificates of the host: the pinned client image carries none (no ca-certificates package), so
    # _mg_pg mounts this file into the container. The path is the host's; ETAYE_CA_BUNDLE overrides it for another system.
    [[ "$PGSSLMODE" == verify-full ]] && { PGSSLROOTCERT=${ETAYE_CA_BUNDLE:-/etc/ssl/certs/ca-certificates.crt}; PGCHANNELBINDING=require; } || true
    # The loader never writes to the standard output: most callers capture it (Flyway JSON, query results) and the runner would read a
    # workflow command in it as part of the value. The passwords are masked once, explicitly, by _mg_mask.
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
    # --mount, not -v: a missing bundle is an error, where -v would create a directory in its place.
    local tls=()
    [[ -z "${PGSSLROOTCERT:-}" ]] ||
        tls=(--mount "type=bind,src=$PGSSLROOTCERT,dst=/etc/etaye-ca-bundle.crt,readonly" -e PGSSLROOTCERT=/etc/etaye-ca-bundle.crt -e PGCHANNELBINDING)
    docker run --rm "${migration_network[@]}" --user "$(id -u):$(id -g)" \
        -e PGHOST -e PGPORT -e PGDATABASE -e PGUSER -e PGPASSWORD -e PGSSLMODE "${tls[@]}" \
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

# Name the container network of a rehearsal; a no-op on a runner.
_mg_network() {
    [[ -z "${ETAYE_MIGRATE_NETWORK:-}" ]] || migration_network=(--network "$ETAYE_MIGRATE_NETWORK")
}

# One value of a read-only query as the owner or the administrator (the name of the secret that holds the connection).
_mg_scalar() { # secret name, SQL
    ( _mg_load "$1" && _mg_pg psql -X -w -Atq -c "$2" ) 2>/dev/null
}

# One validated field of a connection (the name of the secret that holds it), without ever printing the rest.
_mg_field() { # secret name, field
    python3 "$ETAYE_ROOT/tools/db_connection.py" "$2" "$1" 2>/dev/null
}

# Mask the passwords of the connections on the runner's log, on the real standard output (never inside a captured substitution).
_mg_mask() {
    local name
    [[ -n "${GITHUB_ACTIONS:-}" ]] || return 0
    for name in "$@"; do ( _mg_load "$name" && printf '::add-mask::%s\n' "$PGPASSWORD" ) || true; done
}

_mg_check() { # name, expected value, actual value
    local ok=false
    [[ "$3" == "$2" ]] && ok=true
    migration_checks=$(jq -c --arg name "$1" --argjson passed "$ok" '. + [{name:$name,passed:$passed}]' <<<"$migration_checks")
    if [[ "$ok" == true ]]; then echo "PASS $1"; else echo "FAIL $1" >&2; fi
    [[ "$ok" == true ]]
}

# Both secrets must name the same database: the backup is taken from one and the migration applied to the other otherwise. The
# fingerprint (database name, its OID and the start time of the server) is readable by any role and identical only on one server. A
# query that fails is unreadable whatever it printed, and each side has its own sentinel, so two failures never compare equal.
_mg_same_database() { # owner secret name, administrator secret name
    local fingerprint="select current_database() || ':' || (select oid from pg_database where datname = current_database()) || ':' || pg_postmaster_start_time()"
    local owner_fp admin_fp
    owner_fp=$(_mg_scalar "$1" "$fingerprint") || owner_fp=
    admin_fp=$(_mg_scalar "$2" "$fingerprint") || admin_fp=
    _mg_check "owner and administrator connections address the same database" "${owner_fp:-unreadable-owner}" "${admin_fp:-unreadable-administrator}"
}

# The classes of error the failed queries left in the error file, from a closed vocabulary: the raw text can name the server, the
# database and the role, and the log of a public repository is world-readable, so only the class is ever printed.
_mg_error_classes() {
    [[ -s "$migration_errors" ]] || return 0
    local classes=() text
    # Quoted identifiers (server, role, database) and addresses are not diagnostics: a host named after a class must not add it.
    # The normal messages of a first pull of the client image are not a failure either.
    text=$(grep -vE 'Unable to find image|Pulling from|Digest: |Status: |^[0-9a-f]{12}: |Pulling fs layer|Download complete|Pull complete' "$migration_errors" |
        sed -E -e 's/"[^"]*"//g' -e "s/'[^']*'//g" -e 's/\([0-9A-Fa-f:.]+\)//g') || true
    [[ "$text" =~ ([Pp]assword\ authentication\ failed|authentication\ failed|SCRAM|no\ password\ supplied|password\ is\ required) ]] && classes+=(authentication)
    [[ "$text" =~ (pg_hba|not\ allowed|no\ encryption|IP\ address\ .*\ not) ]] && classes+=(access-rule)
    [[ "$text" =~ (SSL|certificate|TLS|tls) ]] && classes+=(tls)
    [[ "$text" =~ ([Cc]hannel\ binding) ]] && classes+=(channel-binding)
    [[ "$text" =~ (translate\ host\ name|Name\ or\ service\ not\ known|resolution) ]] && classes+=(dns)
    [[ "$text" =~ ([Tt]imeout|timed\ out|refused|unreachable|reset\ by\ peer|could\ not\ connect) ]] && classes+=(network)
    [[ "$text" =~ (does\ not\ exist) ]] && classes+=(missing-object)
    [[ "$text" =~ (permission\ denied|must\ be\ (superuser|owner)) ]] && classes+=(permission)
    [[ "$text" =~ (Unable\ to\ find\ image|pull\ access\ denied|manifest\ unknown|executable\ file|docker:) ]] && classes+=(container)
    [[ ${#classes[@]} -gt 0 ]] || classes+=(unclassified)
    printf '%s\n' "${classes[@]}" | sort -u | paste -sd, -
}

# The classes of error and a redacted excerpt of what the failed tools wrote (tools/redact_diagnostic.py), for the log of a public repository.
_mg_diagnose() {
    local classes excerpt
    classes=$(_mg_error_classes)
    echo "Classes of error: ${classes:-none}" >&2
    excerpt=$(python3 "$ETAYE_ROOT/tools/redact_diagnostic.py" STAGING_DB_OWNER_URL STAGING_DB_ADMIN_URL < "$migration_errors" 2>/dev/null) || excerpt=
    [[ -z "$excerpt" ]] || { echo 'Redacted excerpt of the errors:' >&2; printf '  %s\n' "$excerpt" >&2; }
}

# Read-only proof of both connections and of the privileges the migration and the restore need. Nothing is written: the probes read the
# catalogs and the Flyway history, and a schema-only dump goes to a file that is removed. Prints check names, never a value.
# Returns 0 when every check passes, 1 otherwise, 3 when the secrets are missing.
migration_preflight() {
    local failed=0 version schema_owners admin_roles
    migration_checks='[]'
    if ! migration_missing_secrets; then
        echo 'The staging database connections are not available.' >&2
        return 3
    fi
    _mg_network
    [[ -n "$migration_dir" ]] || migration_dir=$(mktemp -d "${RUNNER_TEMP:-/tmp}/etaye-backup.XXXXXX")
    local owner=STAGING_DB_OWNER_URL admin=STAGING_DB_ADMIN_URL
    _mg_mask $owner $admin
    _mg_check "owner connects as etaye_owner" etaye_owner "$(_mg_scalar $owner 'select current_user')" || failed=1
    # A local rehearsal has no certificate (ETAYE_MIGRATE_INSECURE); on a runner the connection must be encrypted.
    local tls=t
    [[ -z "${ETAYE_MIGRATE_INSECURE:-}" ]] || tls=
    if [[ -n "$tls" ]]; then
        _mg_check "root certificates are available to verify the servers" t \
            "$([[ -s "${ETAYE_CA_BUNDLE:-/etc/ssl/certs/ca-certificates.crt}" ]] && echo t || echo f)" || failed=1
    fi
    if [[ -n "$tls" ]]; then
        # The client side proves it: libpq with verify-full refuses a connection that is not verified TLS, and these checks ran over it.
        # pg_stat_ssl would say false behind a managed proxy (Neon) that ends the TLS before the compute.
        _mg_check "owner connection is verified TLS (verify-full)" verify-full "$(_mg_field $owner sslmode)" || failed=1
    fi
    _mg_check "server is PostgreSQL 18" 18 "$(_mg_scalar $owner "select current_setting('server_version_num')::int / 10000")" || failed=1
    _mg_check "owner is neither a superuser nor able to bypass row-level security" f \
        "$(_mg_scalar $owner 'select rolsuper or rolbypassrls from pg_roles where rolname = current_user')" || failed=1
    _mg_check "owner can create objects in public" t "$(_mg_scalar $owner "select has_schema_privilege(current_user, 'public', 'CREATE')")" || failed=1
    _mg_check "Flyway history has no failed migration" t \
        "$(_mg_scalar $owner 'select not exists (select from public.flyway_schema_history where not success)')" || failed=1
    version=$(_mg_scalar $owner "select coalesce(max(version::int), 0) from public.flyway_schema_history where success and version ~ '^[0-9]+\$'")
    _mg_check "Flyway history is readable and at a known version" t "$([[ "$version" =~ ^[0-9]+$ && "$version" -gt 0 ]] && echo t || echo f)" || failed=1
    _mg_same_database $owner $admin || failed=1
    _mg_check "administrator connects as another role than the application roles" t \
        "$(_mg_scalar $admin "select current_user not in ('etaye_owner', 'etaye_runtime', 'etaye_identity')")" || failed=1
    if [[ -n "$tls" ]]; then
        _mg_check "administrator connection is verified TLS (verify-full)" verify-full "$(_mg_field $admin sslmode)" || failed=1
    fi
    _mg_check "administrator is a superuser or bypasses row-level security" t \
        "$(_mg_scalar $admin 'select rolsuper or rolbypassrls from pg_roles where rolname = current_user')" || failed=1
    # A privilege check, not a row count: an empty table must not fail a role that holds every privilege.
    _mg_check "administrator can read the application tables" t \
        "$(_mg_scalar $admin "select has_table_privilege(current_user, 'public.patient', 'SELECT')")" || failed=1
    _mg_check "administrator can act as the owner of the schemas (to drop and recreate them)" t \
        "$(_mg_scalar $admin "select coalesce(bool_and(pg_has_role(current_user, nspowner, 'USAGE')), false) from pg_namespace where nspname in ('public', 'etaye_demo')")" || failed=1
    _mg_check "administrator can create objects owned by etaye_owner" t \
        "$(_mg_scalar $admin "select pg_has_role(current_user, 'etaye_owner', 'SET')")" || failed=1
    # V16 expects the extension to exist: the Flyway owner cannot install one, so the chain installs it as the administrator before it
    # migrates. Installed already, or available and creatable by the administrator.
    _mg_check "btree_gist is installed or can be installed by the administrator" t \
        "$(_mg_scalar $admin "select exists (select from pg_extension where extname = 'btree_gist') or (exists (select from pg_available_extensions where name = 'btree_gist') and has_database_privilege(current_user, current_database(), 'CREATE'))")" || failed=1
    _mg_check "administrator can create schemas in the database" t \
        "$(_mg_scalar $admin "select has_database_privilege(current_user, current_database(), 'CREATE')")" || failed=1
    # What decides the two privilege checks above, by role name from a closed list (anything else is "other"): the owners of the two
    # schemas and which of the owner roles the administrator can use.
    local roles="'etaye_owner','etaye_admin','etaye_runtime','etaye_identity','pg_database_owner','neon_superuser'"
    schema_owners=$(_mg_scalar $admin "select coalesce(string_agg(nspname || '=' || case when nspowner::regrole::text in ($roles) then nspowner::regrole::text else 'other' end, ' ' order by nspname), 'none') from pg_namespace where nspname in ('public', 'etaye_demo')") || schema_owners=unreadable
    admin_roles=$(_mg_scalar $admin "select coalesce(string_agg(rolname, ' ' order by rolname), 'none') from pg_roles where rolname in ($roles) and pg_has_role(current_user, oid, 'USAGE') and rolname <> current_user") || admin_roles=unreadable
    echo "Facts: schema owners [$schema_owners]; roles the administrator inherits [$admin_roles]" >&2
    if ( _mg_load $admin && _mg_pg sh -c 'pg_dump --format=custom --schema-only --schema=public --schema=etaye_demo --file=/backup/probe.dump && rm -f /backup/probe.dump' ) >/dev/null 2>&1; then
        _mg_check "administrator can dump the application schemas" ok ok || failed=1
    else
        _mg_check "administrator can dump the application schemas" ok failed || failed=1
    fi
    local error_classes= excerpt=
    if [[ "$failed" -ne 0 ]]; then
        error_classes=$(_mg_error_classes)
        echo "Classes of error seen by the failed queries: ${error_classes:-none}" >&2
        # The fixed phrases of the messages with every identifier of the connections removed (tools/redact_diagnostic.py).
        excerpt=$(python3 "$ETAYE_ROOT/tools/redact_diagnostic.py" STAGING_DB_OWNER_URL STAGING_DB_ADMIN_URL < "$migration_errors" 2>/dev/null) || excerpt=
        [[ -z "$excerpt" ]] || { echo 'Redacted excerpt of the errors:' >&2; printf '  %s\n' "$excerpt" >&2; }
    fi
    jq -n --argjson checks "$migration_checks" --argjson failed "$failed" --argjson version "${version:-0}" --arg classes "$error_classes" \
        --arg excerpt "$excerpt" --arg owners "$schema_owners" --arg roles "$admin_roles" \
        '{mode:"preflight",passed:($failed == 0),flywayVersion:$version,checks:$checks,
          facts:{schemaOwners:$owners,administratorInheritedRoles:$roles}}
         + (if $classes == "" then {} else {errorClasses:($classes | split(","))} end)
         + (if $excerpt == "" then {} else {errorExcerpt:($excerpt | split("\n"))} end)' > "${RUNNER_TEMP:-/tmp}/preflight-evidence.json"
    return "$failed"
}

# Back up, migrate, validate and prove that a second run changes nothing. Returns 0 when the schema is current, 1 on a failure
# (after the backup exists the caller must check the recovery policy), 3 when the secrets are not available.
# A drill uses the candidate image to check and validate the schema before staging, with no backup or database writes.
migration_begin() {
    local manifest=$1 source=$2 active=$3 drill=${4:-false} state executed
    if ! migration_missing_secrets; then
        echo 'The staging database connections are not available: the migration cannot run.' >&2
        migration_record migration-secrets-missing --arg sha "$source" --arg active "$active" \
            '{mode:$mode,sourceSha:$sha,activeSourceSha:$active}'
        return 3
    fi
    # Before any captured read: the first one of them is the Flyway history.
    _mg_mask STAGING_DB_OWNER_URL STAGING_DB_ADMIN_URL
    # The live migration is a second switch of the operator, set after the preflight passed (STAGING_MIGRATE of the environment).
    if [[ "${ETAYE_STAGING_MIGRATE:-}" != true ]]; then
        echo 'The live migration is not enabled (STAGING_MIGRATE): nothing was changed.' >&2
        migration_reason=migration-disabled
        migration_record migration-disabled --arg sha "$source" --arg active "$active" '{mode:$mode,sourceSha:$sha,activeSourceSha:$active}'
        return 3
    fi
    migration_image=${ETAYE_MIGRATOR_IMAGE:-$(jq -er '.images.migrate.reference' "$manifest")}
    [[ -n "${ETAYE_MIGRATOR_IMAGE:-}" || "$migration_image" =~ ^ghcr\.io/aymenchaghoub/etaye-migrate@sha256:[a-f0-9]{64}$ ]] ||
        { echo 'The migrator reference of the manifest is not an expected image digest.' >&2; return 1; }
    _mg_network

    state=$(_mg_state) || { echo 'Flyway could not read the migration state.' >&2; migration_record state-unreadable '{mode:$mode}'; return 1; }
    migration_before=$(jq -c .applied <<<"$state")
    migration_pending=$(jq -c .pending <<<"$state")
    echo "Pending migrations before any write: $(jq -r 'join(", ")' <<<"$migration_pending")"
    if [[ "$drill" == true && "$migration_pending" != '[]' ]]; then
        migration_reason=migrations-pending
        migration_record drill-refused --argjson pending "$migration_pending" '{mode:$mode,pending:$pending}'
        return 1
    fi
    (_mg_load STAGING_DB_OWNER_URL && _mg_flyway validate >/dev/null) ||
        { echo 'Flyway validation failed before any change.' >&2; migration_record validate-failed-before \
            --argjson pending "$migration_pending" '{mode:$mode,pending:$pending}'; return 1; }
    if [[ "$migration_pending" == '[]' ]]; then
        migration_record nothing-pending --argjson applied "$migration_before" '{mode:$mode,applied:$applied}'
        return 0
    fi

    migration_dir=$(mktemp -d "${RUNNER_TEMP:-/tmp}/etaye-backup.XXXXXX")
    migration_preflight >/dev/null ||
        { echo 'The preflight of the connections and privileges failed: nothing was migrated.' >&2; migration_record preflight-failed \
            --argjson checks "$migration_checks" '{mode:$mode,checks:$checks}'; return 1; }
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

    # Keep this additive, idempotent step inside the backed-up window.
    (_mg_load STAGING_DB_ADMIN_URL && _mg_pg psql -X -w -q -v ON_ERROR_STOP=1 -c 'CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public') ||
        { echo 'The extension btree_gist could not be provisioned by the administrator.' >&2; _mg_show_errors
          migration_record extension-failed --argjson pending "$migration_pending" '{mode:$mode,pending:$pending}'; return 1; }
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
        --argjson checks "$migration_checks" \
        '{mode:$mode,applied:{before:$before,after:$after},pending:$pending,backupBytes:($size|tonumber),
          preflightChecks:$checks,idempotent:true}'
    return 0
}

# Decide what happens to the database after a failed migration or staging step.
migration_restore() {
    [[ "$migration_state" == began ]] || return 0
    local state current
    # V20 and V21 have N-1 compatibility evidence. Their approved staging deliveries preserve the live schemas
    # after migration, staging or smoke failure. A backup replay could erase writes made by the serving release.
    if jq -e 'any(.[]; . == "20" or . == "21")' <<<"$migration_pending" >/dev/null; then
        current=$(_mg_state) && current=$(jq -c .applied <<<"$current") || current='"unreadable"'
        migration_record restore-withheld --argjson before "$migration_before" --argjson pending "$migration_pending" \
            --argjson current "$current" '{mode:$mode,appliedBefore:$before,pending:$pending,currentVersions:$current}'
        echo 'Delivery failed with a protected schema change. The staging database was left in place for inspection.' >&2
        return 0
    fi
    echo 'A step failed after the backup: restoring the staging database from the backup on the runner.' >&2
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
    # The restore is one transaction: when it fails the database keeps the state it had, which the evidence reads back instead of guessing.
    _mg_diagnose
    current=$(_mg_state) && current=$(jq -c .applied <<<"$current") || current='"unreadable"'
    migration_record restore-failed --argjson before "$migration_before" --argjson current "$current" \
        '{mode:$mode,expected:$before,currentVersions:$current}'
    echo 'The restore failed: the Neon restore history (six hours) is the manual fallback.' >&2
    return 1
}

# The backup lives only for the duration of the job: remove it whatever happened.
migration_cleanup() {
    [[ -z "$migration_dir" ]] || rm -rf -- "$migration_dir"
    migration_dir=
    rm -f -- "$migration_errors"
}
