#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"

if [[ ! -f .env ]]; then
    umask 077
    temp=$(mktemp .env.XXXXXX)
    trap 'rm -f -- "$temp"' EXIT
    : > "$temp"
    for field in POSTGRES_ADMIN_PASSWORD ETAYE_OWNER_PASSWORD ETAYE_RUNTIME_PASSWORD ETAYE_IDENTITY_PASSWORD; do
        password=$(openssl rand -hex 24)
        printf '%s=%s\n' "$field" "$password" >> "$temp"
    done
    # A concurrent first start retains the first completed environment file.
    ln -- "$temp" .env 2>/dev/null || [[ -f .env ]]
fi

build=--build
case "${1:-}" in
    --build-only) shift; docker compose --progress plain build "$@"; exit ;;
    --no-build) shift; build=--no-build ;;
esac

services=()
skip_value=false
options=true
for argument in "$@"; do
    if $skip_value; then skip_value=false; continue; fi
    if $options; then
        case "$argument" in
            --) options=false; continue ;;
            --attach|--exit-code-from|--no-attach|--pull|--scale|-t|--timeout|--wait-timeout)
                skip_value=true; continue ;;
            -*) continue ;;
        esac
    fi
    services+=("$argument")
done

if [[ "${#services[@]}" -eq 0 || " ${services[*]} " == *" migrate "* || " ${services[*]} " == *" api "* ]]; then
    # Existing local volumes skip initdb. Provision the extension before the non-superuser migration starts.
    docker compose up "$build" -d --wait postgres
    docker compose exec -T --user postgres postgres psql -X -v ON_ERROR_STOP=1 -U postgres -d etaye_demo <<'SQL'
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_namespace WHERE nspname = 'etaye_demo_bootstrap' AND nspowner = 'postgres'::regrole) THEN
        RAISE EXCEPTION 'A marked local synthetic database is required';
    END IF;
END
$$;
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;
SQL
fi

docker compose up "$build" -d "$@"
