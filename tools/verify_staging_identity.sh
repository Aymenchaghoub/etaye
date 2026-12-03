#!/usr/bin/env bash
set -euo pipefail
umask 077

# Read-only proof of the staging identity (story 11.2, AT-047). It signs in with the OIDC token of the running job and
# changes nothing in Azure. Two modes:
#   positive  the job is bound to the environment `staging`: the identity signs in, may do exactly the approved actions
#             on the staging app and nothing at the resource group, and the demo identity is refused.
#   refused   any other job (no environment, another ref or another environment): the identity must be refused.
# Identifiers are not secrets. The OIDC token and the Azure access token are never printed.

mode=${1:?Pass positive or refused}
resource_group=rg-etaye-demo
app=ca-etaye-demo
# The actions of the role `Etaye Demo Revision Publisher`, in the order Azure lists them.
approved_actions='["Microsoft.App/containerApps/read","Microsoft.App/containerApps/revisions/read","Microsoft.App/containerApps/write"]'

fail() {
    echo "FAIL $*" >&2
    exit 1
}

guid='^[a-fA-F0-9-]{36}$'
for identifier in "${AZURE_CLIENT_ID:-}" "${AZURE_TENANT_ID:-}"; do
    [[ "$identifier" =~ $guid ]] || fail "an identifier is not a GUID: AZURE_CLIENT_ID and AZURE_TENANT_ID are required"
done

# Exchange the job's OIDC token for the identity: the exchange succeeds only when a federated credential matches the
# subject of this job. Prints nothing; returns the exit status of `az login` and leaves its error in $1.
federate() {
    local client=$1 error_file=$2 oidc
    # Called from an `if`, where `set -e` is off: a missing token must stop the proof, never be read as a refusal.
    oidc=$(curl --fail --silent --show-error --max-time 15 \
        --header "Authorization: bearer $ACTIONS_ID_TOKEN_REQUEST_TOKEN" \
        "${ACTIONS_ID_TOKEN_REQUEST_URL}&audience=api%3A%2F%2FAzureADTokenExchange" | jq -er .value) \
        || fail "no OIDC token for this job: the job needs the id-token permission"
    [[ -n "$oidc" ]] || fail "the OIDC token of this job is empty"
    printf '::add-mask::%s\n' "$oidc"
    az login --service-principal --username "$client" --tenant "$AZURE_TENANT_ID" \
        --federated-token "$oidc" --allow-no-subscriptions --only-show-errors --output none 2>"$error_file"
}

# The sign-in must fail because no federated credential matches (AADSTS70021 or AADSTS700213), not for another reason.
expect_refusal() {
    local client=$1 label=$2 error_file
    error_file=$(mktemp)
    if federate "$client" "$error_file"; then
        fail "$label: the identity $client signed in and must have been refused"
    fi
    if ! grep -q 'AADSTS70021' "$error_file"; then
        sed -n '1,3p' "$error_file" >&2
        fail "$label: the sign-in of $client failed, but not because no federated credential matches"
    fi
    # The line names the subject the job presented (repository identifiers and environment, no token).
    echo "PASS $label: client $client refused; $(grep -m1 'AADSTS70021' "$error_file" | cut -c1-300)"
    rm -f "$error_file"
}

if [[ "$mode" == refused ]]; then
    expect_refusal "$AZURE_CLIENT_ID" "staging identity refused for this job"
    exit 0
fi
[[ "$mode" == positive ]] || fail "unknown mode $mode: use positive or refused"

[[ "${AZURE_SUBSCRIPTION_ID:-}" =~ $guid && "${DEMO_CLIENT_ID:-}" =~ $guid ]] \
    || fail "AZURE_SUBSCRIPTION_ID and DEMO_CLIENT_ID are required identifiers"
# The refused jobs test the identifiers typed at dispatch; this job tests the ones of the environment. They must be the
# same identity, or every job could pass while the identity the environment really uses was never tested.
[[ "${INPUT_CLIENT_ID,,}" == "${AZURE_CLIENT_ID,,}" && "${INPUT_TENANT_ID,,}" == "${AZURE_TENANT_ID,,}" ]] \
    || fail "the client or tenant identifier given at dispatch is not the one of the environment variables"
app_path="/subscriptions/$AZURE_SUBSCRIPTION_ID/resourceGroups/$resource_group/providers/Microsoft.App/containerApps/$app"

# 1. A job of the staging environment is refused when it asks for the demo identity, in its own Azure CLI directory.
(AZURE_CONFIG_DIR=$(mktemp -d) AZURE_CLIENT_ID=$DEMO_CLIENT_ID expect_refusal "$DEMO_CLIENT_ID" \
    "demo identity refused for a staging job")

# 2. The staging identity signs in.
error_file=$(mktemp)
federate "$AZURE_CLIENT_ID" "$error_file" || { sed -n '1,3p' "$error_file" >&2; fail "staging identity could not sign in"; }
echo "PASS staging identity $AZURE_CLIENT_ID signed in"

# 3. Its effective permissions on the staging app are exactly the approved actions, with no exclusion and no data action.
# The list can be paged: every page is read, so an extra permission on a later page cannot go unseen.
url="https://management.azure.com$app_path/providers/Microsoft.Authorization/permissions?api-version=2022-04-01"
pages='[]'
for _ in 1 2 3 4 5; do
    page=$(az rest --method get --only-show-errors --output json --url "$url")
    pages=$(jq -c --argjson page "$page" '. + [$page]' <<<"$pages")
    url=$(jq -r '.nextLink // empty' <<<"$page")
    [[ -n "$url" ]] || break
done
[[ -z "$url" ]] || fail "the permissions list has more than five pages: cannot prove it is complete"
permissions=$(jq -c '{value: [.[].value[]]}' <<<"$pages")
jq -e --argjson approved "$approved_actions" '
    ([.value[] | (.actions // [])[]] | unique) == $approved and
    ([.value[] | (.notActions // [])[], (.dataActions // [])[], (.notDataActions // [])[]] | length) == 0' \
    <<<"$permissions" >/dev/null || fail "effective permissions on the app differ from the approved role"
echo "PASS effective permissions on the staging app are exactly the approved actions"

# 4. It reads the app, and it cannot read the resource group around it.
app_json=$(az rest --method get --only-show-errors --output json \
    --url "https://management.azure.com$app_path?api-version=2025-07-01")
echo "PASS the staging app can be read"
if az rest --method get --only-show-errors --output none 2>"$error_file" \
    --url "https://management.azure.com/subscriptions/$AZURE_SUBSCRIPTION_ID/resourceGroups/$resource_group?api-version=2021-04-01"; then
    fail "the resource group can be read: the identity is wider than the app"
fi
grep -q 'AuthorizationFailed' "$error_file" || fail "the resource group read failed for another reason than authorization"
echo "PASS the resource group cannot be read (AuthorizationFailed)"
rm -f "$error_file"

# 5. Story 11.6 read-only live guard-rail assertion: region, Consumption profile, 0..1 replicas, HTTPS only, dual permanent operator allowlist and zero leftover runner rules.
ingress_guard="$(dirname -- "${BASH_SOURCE[0]}")/staging_ingress.py"
python3 "$ingress_guard" --assert-app <<<"$app_json" >/dev/null \
    || fail "the live staging app failed the read-only guard-rail assertion"
echo "PASS the live staging app matches the 11.6 guard rails"
