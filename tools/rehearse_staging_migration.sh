#!/usr/bin/env bash
set -euo pipefail
umask 077

# Local rehearsal of the staging migration (story 11.4, AT-049-A and AT-049-B): real PostgreSQL 18, the real Flyway migrator and
# the same functions the chain uses (tools/migrate_lib.sh), on throwaway containers and synthetic data. It builds a V15 database
# with the demonstration fixture, then proves:
#   D. the rollback drill refuses pending migrations and accepts a validated, current schema without any writes;
#   A. V15 to V19 applies, validates, and a second run changes nothing;
#   B. a step that fails after a successful migration restores the backup (schema and rows back to V15);
#   C. a deliberately failing migration changes nothing and the backup restores cleanly.
# Nothing is uploaded and no value is printed: the passwords are generated here and live in this process only.
#
#   ETAYE_REHEARSAL_PG_IMAGE       the PostgreSQL image with the Étaye roles (default etaye-story44-merged-postgres:latest)
#   ETAYE_REHEARSAL_MIGRATOR_IMAGE the migrator image that holds the candidate schema (default etaye-story44-merged-migrate:latest)

root=$(cd "$(dirname "$0")/.." && pwd)
pg_image=${ETAYE_REHEARSAL_PG_IMAGE:-etaye-story44-merged-postgres:latest}
migrator=${ETAYE_REHEARSAL_MIGRATOR_IMAGE:-etaye-story44-merged-migrate:latest}
suffix=$$
network=etaye-rehearsal-$suffix
server=etaye-rehearsal-pg-$suffix
work=$(mktemp -d)
export RUNNER_TEMP=$work

cleanup() {
    docker rm -f "$server" "tlsserver-$suffix" >/dev/null 2>&1 || true
    docker network rm "$network" >/dev/null 2>&1 || true
    rm -rf -- "$work"
}
trap cleanup EXIT

pass() { echo "PASS $*"; }
fail() { echo "FAIL $*" >&2; exit 1; }

owner_password=$(openssl rand -hex 16)
admin_password=$(openssl rand -hex 16)
other_password=$(openssl rand -hex 16)
docker network create "$network" >/dev/null
docker run -d --name "$server" --network "$network" \
    -e POSTGRES_DB=etaye_demo -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD="$admin_password" \
    -e ETAYE_OWNER_PASSWORD="$owner_password" -e ETAYE_RUNTIME_PASSWORD="$other_password" -e ETAYE_IDENTITY_PASSWORD="$other_password" \
    "$pg_image" >/dev/null
for _ in $(seq 1 60); do
    docker exec "$server" pg_isready -U postgres -d etaye_demo >/dev/null 2>&1 && break
    sleep 1
done
sleep 3 # the init scripts restart the server once

export ETAYE_MIGRATE_INSECURE=1 ETAYE_MIGRATE_NETWORK=$network ETAYE_MIGRATOR_IMAGE=$migrator ETAYE_PG_TOOLS_IMAGE=$pg_image
export ETAYE_STAGING_MIGRATE=true
export STAGING_DB_OWNER_URL="postgresql://etaye_owner:$owner_password@$server:5432/etaye_demo?sslmode=disable"
export STAGING_DB_ADMIN_URL="postgresql://postgres:$admin_password@$server:5432/etaye_demo?sslmode=disable"
# shellcheck source=tools/migrate_lib.sh
source "$root/tools/migrate_lib.sh"

sql() { docker exec -e PGPASSWORD="$admin_password" "$server" psql -U postgres -d etaye_demo -Atc "$1"; }
fingerprint() {
    sql "select (select count(*) from public.patient) || ':' || (select count(*) from public.practice) || ':' ||
         (select count(*) from public.account) || ':' || md5((select string_agg(t::text, '' order by t::text) from public.patient t))"
}
versions() { sql "select coalesce(string_agg(version, ',' order by installed_rank), '') from public.flyway_schema_history where success and version is not null"; }

# The staging database as it is today: schema V15 with the synthetic fixture.
baseline() {
    sql "drop schema if exists etaye_demo cascade; drop schema public cascade; create schema public; create schema etaye_demo" >/dev/null
    sql "grant all on schema public to etaye_owner; grant all on schema etaye_demo to etaye_owner; select 1" >/dev/null
    (_mg_load STAGING_DB_OWNER_URL
     docker run --rm --network "$network" -e FLYWAY_URL -e FLYWAY_USER -e FLYWAY_PASSWORD \
         -e FLYWAY_LOCATIONS=filesystem:/flyway/schema,filesystem:/flyway/demo -e FLYWAY_TARGET=15 \
         "$migrator" -outputType=json migrate >/dev/null)
    # The cloud keeps the demonstration seeds out of its Flyway history (infra/demo/README.md): remove their rows, keep the data.
    sql "delete from public.flyway_schema_history where version in ('5', '6', '10', '12', '14')" >/dev/null
    [[ "$(versions | tr ',' '\n' | sort -n | tail -1)" == 15 ]] || fail "the baseline is not at V15: $(versions)"
}

echo "== baseline"
baseline
before_versions=$(versions)
before_fingerprint=$(fingerprint)
pass "baseline at V15 with the synthetic fixture ($before_fingerprint)"

echo "== P. the read-only preflight passes, changes nothing and prints no password"
migration_preflight > "$work/p.out" 2>&1 || fail "P: the preflight failed: $(cat "$work/p.out")"
jq -e '.mode == "preflight" and .passed == true and .flywayVersion == 15 and (.checks | length) >= 13 and all(.checks[]; .passed)' \
    "$RUNNER_TEMP/preflight-evidence.json" >/dev/null || fail "P: evidence $(cat "$RUNNER_TEMP/preflight-evidence.json")"
[[ "$(fingerprint)" == "$before_fingerprint" && "$(versions)" == "$before_versions" ]] || fail "P: the preflight changed the database"
if grep -q "$owner_password\|$admin_password" "$work/p.out" "$RUNNER_TEMP/preflight-evidence.json"; then fail "P: a password appears"; fi
pass "the preflight passed $(jq '.checks | length' "$RUNNER_TEMP/preflight-evidence.json") checks, wrote nothing and printed no password"
# On a runner every workflow command written to the standard output is interpreted: the queries must not capture the mask.
GITHUB_ACTIONS=true migration_preflight > "$work/p-actions.out" 2>&1 || fail "P: the preflight failed with GITHUB_ACTIONS set: $(cat "$work/p-actions.out")"
jq -e '.passed == true' "$RUNNER_TEMP/preflight-evidence.json" >/dev/null || fail "P: evidence under GITHUB_ACTIONS $(cat "$RUNNER_TEMP/preflight-evidence.json")"
[[ "$(grep -c '^::add-mask::' "$work/p-actions.out")" -ge 2 ]] || fail "P: the passwords were not masked once each"
grep -q 'PASS owner and administrator connections address the same database' "$work/p-actions.out" || fail "P: the same-database check did not pass"
pass "the preflight also passes with GITHUB_ACTIONS set, and masks both passwords before any query"
sql "drop database if exists etaye_other" >/dev/null && sql "create database etaye_other" >/dev/null
other_url=${STAGING_DB_ADMIN_URL/\/etaye_demo?/\/etaye_other?}
STAGING_DB_ADMIN_URL=$other_url migration_preflight > "$work/p-other.out" 2>&1 && fail "P: the preflight passed with two different databases"
jq -e '.passed == false and any(.checks[]; .name == "owner and administrator connections address the same database" and .passed == false)' \
    "$RUNNER_TEMP/preflight-evidence.json" >/dev/null || fail "P: the different-database case is not named in $(cat "$RUNNER_TEMP/preflight-evidence.json")"
sql "drop database etaye_other" >/dev/null
pass "two secrets that name different databases fail the named same-database check"
ETAYE_STAGING_MIGRATE= migration_begin "$work/unused-manifest.json" "$(printf 'b%.0s' {1..40})" "$(printf 'a%.0s' {1..40})" 2>/dev/null && status=0 || status=$?
[[ "$status" -eq 3 && "$migration_reason" == migration-disabled && "$(versions)" == "$before_versions" ]] || fail "P: the switch off did not stop the run before any change"
pass "with STAGING_MIGRATE off the run stops with exit 3 (migration-disabled) before any change"
migration_reason=migration-secrets-missing
migration_state=none
migration_cleanup

# From here the whole path runs as on a runner: GitHub reads every workflow command written to the standard output.
export GITHUB_ACTIONS=true
echo "== T. full certificate verification against a TLS server, with the root certificates of the host mounted into the client"
# The pinned client image has no root certificates: the first live verification failed with "certificate verify failed" for that reason.
# A throwaway CA and a server certificate for the name tlsserver reproduce the real path (verify-full and channel binding).
tools_image=$(grep -o 'postgres:18@sha256:[a-f0-9]\{64\}' "$root/tools/migrate_lib.sh" | head -1)
tls_dir=$(mktemp -d)
openssl req -x509 -newkey rsa:2048 -nodes -keyout "$tls_dir/ca.key" -out "$tls_dir/ca.crt" -days 1 -subj "/CN=etaye-test-ca" 2>/dev/null
openssl req -newkey rsa:2048 -nodes -keyout "$tls_dir/server.key" -out "$tls_dir/server.csr" -subj "/CN=tlsserver" 2>/dev/null
printf 'subjectAltName=DNS:tlsserver\n' > "$tls_dir/san.cnf"
openssl x509 -req -in "$tls_dir/server.csr" -CA "$tls_dir/ca.crt" -CAkey "$tls_dir/ca.key" -CAcreateserial -out "$tls_dir/server.crt" -days 1 \
    -extfile "$tls_dir/san.cnf" 2>/dev/null
openssl req -x509 -newkey rsa:2048 -nodes -keyout "$tls_dir/other.key" -out "$tls_dir/other-ca.crt" -days 1 -subj "/CN=another-ca" 2>/dev/null
chmod 644 "$tls_dir"/*
docker run -d --name "tlsserver-$suffix" --network "$network" --network-alias tlsserver -e POSTGRES_PASSWORD="$admin_password" \
    -v "$tls_dir:/certs:ro,z" "$tools_image" sh -c 'cp /certs/server.crt /certs/server.key /var/lib/postgresql/ &&
    chown postgres:postgres /var/lib/postgresql/server.* && chmod 600 /var/lib/postgresql/server.key &&
    exec docker-entrypoint.sh postgres -c ssl=on -c ssl_cert_file=/var/lib/postgresql/server.crt -c ssl_key_file=/var/lib/postgresql/server.key' >/dev/null
export TLS_TEST_URL="postgresql://postgres:$admin_password@tlsserver:5432/postgres?sslmode=verify-full"
tls_query() { ( unset ETAYE_MIGRATE_INSECURE ETAYE_PG_TOOLS_IMAGE; export ETAYE_CA_BUNDLE=$1
    _mg_scalar TLS_TEST_URL "select ssl and (select count(*) from pg_stat_gssapi where false) = 0 from pg_stat_ssl where pid = pg_backend_pid()" ); }
migration_dir=$(mktemp -d "$work/etaye-backup.XXXXXX")
for attempt in $(seq 1 40); do [[ "$(tls_query "$tls_dir/ca.crt" || true)" == t ]] && break; sleep 1; done
[[ "$(tls_query "$tls_dir/ca.crt")" == t ]] || fail "T: the verified TLS connection did not open with the trusted CA"
pass "verify-full against the server succeeded with the CA mounted from the host, over TLS"
: > "$migration_errors"
if tls_query "$tls_dir/other-ca.crt" >/dev/null; then fail "T: another CA was accepted"; fi
[[ "$(_mg_error_classes)" == *tls* ]] || fail "T: the refusal of an untrusted CA was not classified as tls: $(_mg_error_classes)"
pass "an untrusted CA is refused with a certificate error (class tls)"
if tls_query "$work/missing-bundle.crt" >/dev/null; then fail "T: a missing bundle was accepted"; fi
[[ ! -e "$work/missing-bundle.crt" ]] || fail "T: a missing bundle was created as a directory"
pass "a missing bundle is an error and nothing is created in its place"
docker rm -f "tlsserver-$suffix" >/dev/null 2>&1 || true
rm -rf -- "$migration_dir" "$tls_dir"
: > "$migration_errors"; migration_dir=

echo "== D. the drill refuses to stage when the database has pending migrations"
if migration_begin "$work/unused-manifest.json" "$(printf 'b%.0s' {1..40})" "$(printf 'a%.0s' {1..40})" true; then
    fail "D: the drill accepted pending migrations"
fi
jq -e '.mode == "drill-refused" and .pending == ["16","18","19"]' "$migration_evidence" >/dev/null ||
    fail "D: the refusal did not record the pending versions"
[[ "$migration_reason" == migrations-pending && "$migration_state" == none && -z "$migration_dir" &&
   "$(versions)" == "$before_versions" && "$(fingerprint)" == "$before_fingerprint" ]] ||
    fail "D: the drill entered a write path"
pass "pending migrations refused, with V15, fixture and backup state intact"
migration_reason=migration-secrets-missing

echo "== A. V15 to V19, then a second run that changes nothing"
migration_begin "$work/unused-manifest.json" "$(printf 'b%.0s' {1..40})" "$(printf 'a%.0s' {1..40})" || fail "A: the migration did not complete"
[[ "$(jq -r .mode "$migration_evidence")" == migrated ]] || fail "A: unexpected evidence $(cat "$migration_evidence")"
jq -e '.idempotent == true and .applied.after[-1] == "19" and (.pending == ["16","18","19"])' "$migration_evidence" >/dev/null || fail "A: evidence $(cat "$migration_evidence")"
[[ "$(versions | tr ',' '\n' | sort -n | tail -1)" == 19 ]] || fail "A: the schema is not at V19"
[[ "$(sql "select count(*) from pg_extension where extname = 'btree_gist'")" == 1 ]] || fail "A: the chain did not provision btree_gist"
pass "the administrator provisioned btree_gist, which the owner cannot (V16 expects it) and the baseline did not have"
pass "V15 to V19 applied, validated, a second migrate executed nothing; evidence $(jq -c . "$migration_evidence")"
migration_state=done
migration_cleanup
[[ -z "$(ls "$work" | grep etaye-backup || true)" ]] || fail "A: a backup was left on the disk"
pass "the backup was removed from the disk"

echo "== D. the drill validates the already applied schema"
migration_state=none
after_versions=$(versions)
after_fingerprint=$(fingerprint)
migration_begin "$work/unused-manifest.json" "$(printf 'b%.0s' {1..40})" "$(printf 'a%.0s' {1..40})" true ||
    fail "D: the drill refused the current schema"
jq -e '.mode == "nothing-pending" and .applied[-1] == "19"' "$migration_evidence" >/dev/null ||
    fail "D: the drill did not record the current schema"
[[ "$migration_state" == none && -z "$migration_dir" &&
   "$(versions)" == "$after_versions" && "$(fingerprint)" == "$after_fingerprint" ]] ||
    fail "D: the drill entered a write path on the current schema"
pass "already-applied V19 validated, with history, fixture and backup state intact"

echo "== B. a step after a successful migration fails: the backup is restored"
baseline
migration_state=none
migration_begin "$work/unused-manifest.json" "$(printf 'b%.0s' {1..40})" "$(printf 'a%.0s' {1..40})" || fail "B: the migration did not complete"
[[ "$(versions | tr ',' '\n' | sort -n | tail -1)" == 19 ]] || fail "B: the schema is not at V19 before the restore"
migration_restore || fail "B: the restore failed"
[[ "$(versions)" == "$before_versions" ]] || fail "B: the versions are not back: $(versions)"
[[ "$(fingerprint)" == "$before_fingerprint" ]] || fail "B: the rows differ after the restore"
jq -e '.mode == "restored"' "$migration_evidence" >/dev/null || fail "B: evidence $(cat "$migration_evidence")"
pass "restored to V15 with identical rows; evidence $(jq -c . "$migration_evidence")"
migration_cleanup

echo "== C. a deliberately failing migration"
baseline
migration_state=none
broken=$(mktemp -d)
printf 'ALTER TABLE public.table_that_does_not_exist ADD COLUMN x integer;\n' > "$broken/V20__deliberately_failing.sql"
printf 'FROM %s\nCOPY V20__deliberately_failing.sql /flyway/schema/V20__deliberately_failing.sql\n' "$migrator" > "$broken/Dockerfile"
docker build -q -t "etaye-rehearsal-failing-$suffix" "$broken" >/dev/null
export ETAYE_MIGRATOR_IMAGE=etaye-rehearsal-failing-$suffix
if migration_begin "$work/unused-manifest.json" "$(printf 'b%.0s' {1..40})" "$(printf 'a%.0s' {1..40})" 2>"$work/c.err"; then
    fail "C: the failing migration reported success"
fi
[[ "$(versions)" == "$before_versions" ]] || fail "C: a partial migration was left: $(versions)"
pass "the failing migration was rolled back as a whole (all pending migrations are one transaction)"
migration_restore || fail "C: the restore failed"
[[ "$(fingerprint)" == "$before_fingerprint" ]] || fail "C: the rows differ after the restore"
pass "the backup restored cleanly; evidence $(jq -c . "$migration_evidence")"
migration_cleanup
docker rmi -f "etaye-rehearsal-failing-$suffix" >/dev/null 2>&1 || true
if grep -q "$owner_password\|$admin_password" "$work/c.err" "$migration_evidence" 2>/dev/null; then fail "a password appears in the output or the evidence"; fi
pass "no password appears in the error output or in the evidence"
echo "REHEARSAL COMPLETE"
