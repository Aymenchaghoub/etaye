#!/bin/sh
set -eu

fail() {
    printf '%s\n' "$1" >&2
    exit 1
}

valid_host() {
    # Check the alphabet first so an embedded newline cannot pass grep's line-based match.
    case "$1" in
        ''|*[!a-z0-9.-]*) return 1 ;;
    esac
    [ "${#1}" -le 253 ] &&
        printf '%s\n' "$1" | grep -Eq '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$'
}

host=${ETAYE_INGRESS_HOST:?Set the Container Apps ingress hostname}
alias=${ETAYE_CUSTOM_INGRESS_HOST:-}
valid_host "$host" || fail "Invalid Container Apps ingress hostname."
if [ -n "$alias" ]; then
    valid_host "$alias" || fail "Invalid custom ingress hostname."
    [ "$alias" != "$host" ] || fail "The custom hostname must differ from the Container Apps hostname."
fi

# The address of a staged candidate (story 11.9): the revision label address `<app>---<label>.<domain>`. The staging script sets this
# variable on every revision the chain stages, so a promoted revision keeps it: that is harmless because the name matches no route until a
# candidate carries the label, and the ingress restrictions apply to it like to every other address. It is one exact name, never a
# pattern, with the application's own name before `---`, in the domain of the app, different from the other accepted names.
candidate=${ETAYE_CANDIDATE_INGRESS_HOST:-}
if [ -n "$candidate" ]; then
    valid_host "$candidate" || fail "Invalid candidate ingress hostname."
    case "${candidate%%.*}" in
        "${host%%.*}"---[a-z0-9]*) ;;
        *) fail "The candidate hostname must be a revision label address of this application." ;;
    esac
    case "${candidate%%.*}" in
        *---*---*) fail "The candidate hostname must carry one label." ;;
    esac
    [ "${candidate#*.}" = "${host#*.}" ] || fail "The candidate hostname must belong to the domain of the Container Apps hostname."
    { [ "$candidate" != "$host" ] && [ "$candidate" != "$alias" ]; } || fail "The candidate hostname must differ from the other accepted hostnames."
fi

# The directory is overridable only for the tests of this script.
config=${ETAYE_EDGE_CONFIG_DIR:-/etc/nginx/cloud-conf}
case "${ETAYE_EDGE_AUTH_MODE-basic}" in
    basic)
        [ -r /run/etaye-secrets/visitors ] || fail "Missing visitor password file in Basic mode."
        printf '%s\n' 'auth_basic "Etaye Demo";' 'auth_basic_user_file /run/etaye-secrets/visitors;' > "$config/visitor-auth.inc"
        ;;
    ip-restricted)
        printf '%s\n' 'auth_basic off;' > "$config/visitor-auth.inc"
        ;;
    *) fail "Invalid edge authentication mode." ;;
esac

{
    printf '"%s" 1;\n' "$host"
    if [ -n "$alias" ]; then
        printf '"%s" 1;\n' "$alias"
    fi
    if [ -n "$candidate" ]; then
        printf '"%s" 1;\n' "$candidate"
    fi
} > "$config/allowed-hosts.inc"
