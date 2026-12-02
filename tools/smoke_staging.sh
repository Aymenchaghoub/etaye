#!/usr/bin/env bash
set -euo pipefail
umask 077

# Smoke checks of a staged candidate revision (story 11.5, AT-050). Run by tools/stage_azure_demo.sh inside the job that staged it, in the
# `az` session of the staging identity. Usage: smoke_staging.sh <candidate-revision-fqdn> <revision-name>
#
# The ingress of the staging app allows one operator address, so the runner's address is added for the duration of the checks:
#   1. any `ci-runner-*` rule left by a run that was killed is removed first;
#   2. the candidate must refuse the runner (HTTP 403) before its address is allowed;
#   3. the rule `ci-runner-<run>-<attempt>` is added, and removed again by an EXIT trap whatever happens;
#   4. the nginx of the candidate answers: its host guard knows only the generated hostname of the app, so a request to the address of
#      the revision is refused with 421 by the candidate itself (observed live on 2026-12-02 and in cloud-demo-access.md). That proves the
#      web container of the candidate runs and enforces the guard; staging has no Basic authentication in its ip-restricted profile;
#   5. Azure does not report the revision as unhealthy.
# The authenticated checks (sign-in, a record read, a cross-practice denial) need credentials only the operator holds and are
# recorded as skipped (D-82). The evidence holds names and outcomes, never an address of the operator or a credential.

fqdn=${1:?Pass the address of the candidate revision}
revision=${2:?Pass the name of the candidate revision}
[[ "$fqdn" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.azurecontainerapps\.io$ && "$revision" =~ ^ca-etaye-demo--[a-z0-9-]+$ ]] ||
    { echo 'The candidate address or revision name is not the expected shape.' >&2; exit 1; }
: "${AZURE_SUBSCRIPTION_ID:?}" "${RUNNER_TEMP:?}"
guid='^[a-fA-F0-9-]{36}$'
[[ "$AZURE_SUBSCRIPTION_ID" =~ $guid ]]
path="/subscriptions/$AZURE_SUBSCRIPTION_ID/resourceGroups/rg-etaye-demo/providers/Microsoft.App/containerApps/ca-etaye-demo"
version='api-version=2025-07-01'
url="https://management.azure.com$path"
rule="ci-runner-${GITHUB_RUN_ID:-local}-${GITHUB_RUN_ATTEMPT:-1}"
[[ "$rule" =~ ^ci-runner-[A-Za-z0-9-]{1,40}$ ]] || { echo 'The rule name is not acceptable.' >&2; exit 1; }
evidence="$RUNNER_TEMP/smoke-evidence.json"
edge_status=${ETAYE_SMOKE_EDGE_STATUS:-421}
remove_attempts=${ETAYE_SMOKE_REMOVE_ATTEMPTS:-30}
remove_seconds=${ETAYE_SMOKE_REMOVE_SECONDS:-20}
poll_attempts=${ETAYE_SMOKE_POLL_ATTEMPTS:-12}
poll_seconds=${ETAYE_SMOKE_POLL_SECONDS:-5}
checks='[]'
rule_added=false
rule_removed=null

# Azure answers 503 now and then (seen live on 2026-12-02): a read is retried, a change never is.
read_app() {
    local attempt out
    for ((attempt = 1; attempt <= ${ETAYE_ARM_READ_ATTEMPTS:-6}; attempt++)); do
        if out=$(az rest --method get --url "$url?$version" --only-show-errors --output json); then printf '%s\n' "$out"; return 0; fi
        sleep "${ETAYE_ARM_READ_SECONDS:-5}"
    done
    return 1
}

# Write the list of rules of the ingress, given as a JSON array; the whole list is always sent.
write_rules() {
    local body
    body=$(jq -n --argjson rules "$1" '{properties:{configuration:{ingress:{ipSecurityRestrictions:$rules}}}}')
    az rest --method patch --url "$url?$version" --body "$body" --only-show-errors --output none
}

record() { # name, outcome (true or false)
    checks=$(jq -c --arg name "$1" --argjson passed "$2" '. + [{name:$name,passed:$passed}]' <<<"$checks")
}

write_evidence() {
    jq -n --arg mode "$1" --arg rule "$rule" --argjson checks "$checks" --argjson added "$rule_added" --argjson removed "$rule_removed" '
        {mode:$mode,runnerRule:{name:$rule,added:$added,removed:$removed},checks:$checks,authenticated:"skipped"}' > "$evidence"
}

# Remove every `ci-runner-*` rule: the one this run added, and any left behind by a run that was killed.
clear_rules() {
    local app rules kept
    app=$(read_app)
    rules=$(jq -c '.properties.configuration.ingress.ipSecurityRestrictions // []' <<<"$app")
    kept=$(jq -c '[.[] | select(.name | test("^ci-runner-") | not)]' <<<"$rules")
    [[ "$kept" == "$rules" ]] || write_rules "$kept"
    [[ "$(read_app | jq -c '[.properties.configuration.ingress.ipSecurityRestrictions // [] | .[] | select(.name | test("^ci-runner-"))] | length')" == 0 ]]
}

cleanup() {
    local status=$?
    trap - EXIT
    if [[ "$rule_added" == true && "$rule_removed" == null ]]; then
        # Azure refuses a change while the app is still provisioning the revision it has just created (ContainerAppOperationInProgress,
        # seen live on 2026-12-02 and left the rule open): the removal is retried for up to ten minutes before it is reported.
        rule_removed=false
        for ((attempt = 1; attempt <= remove_attempts; attempt++)); do
            if clear_rules; then rule_removed=true; break; fi
            sleep "$remove_seconds"
        done
        if [[ "$rule_removed" != true ]]; then echo 'The runner address rule could not be removed: the next run clears it first.' >&2; status=1; fi
    fi
    write_evidence "$([[ $status -eq 0 ]] && echo passed || echo failed)"
    exit "$status"
}
trap cleanup EXIT

http_status() { # extra curl arguments after the URL
    curl --silent --output /dev/null --write-out '%{http_code}' --max-time 90 --retry 2 --retry-connrefused "$@" || echo 000
}

# 1. clear what a killed run left behind
clear_rules || { echo 'Forgotten runner rules could not be cleared.' >&2; exit 1; }
record forgotten-rules-cleared true

# 2. the candidate refuses the runner before its address is allowed
status=$(http_status "https://$fqdn/")
if [[ "$status" == 403 ]]; then record refuses-the-runner-before-allow true; else record refuses-the-runner-before-allow false; echo "Expected a refusal (403) before the address is allowed, got $status." >&2; exit 1; fi

# 3. allow the runner's own address, and only for these checks
address=
for _ in 1 2 3; do
    address=$(curl --silent --fail --max-time 10 https://api.ipify.org || true)
    [[ "$address" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] && break
    address=
    sleep 2
done
[[ -n "$address" ]] || { echo 'The address of the runner could not be read.' >&2; exit 1; }
app=$(read_app)
rules=$(jq -c --arg name "$rule" --arg range "$address/32" '
    (.properties.configuration.ingress.ipSecurityRestrictions // []) + [{name:$name,ipAddressRange:$range,action:"Allow",description:"CI smoke checks, removed at the end of the run"}]' <<<"$app")
rule_added=true
write_rules "$rules"

# 4. the nginx of the candidate answers: wait for the rule to take effect, then check
status=000
for ((attempt = 1; attempt <= poll_attempts; attempt++)); do
    status=$(http_status "https://$fqdn/")
    [[ "$status" != 403 && "$status" != 000 ]] && break
    sleep "$poll_seconds"
done
if [[ "$status" == "$edge_status" ]]; then record edge-host-guard-answers true; else record edge-host-guard-answers false; echo "The candidate edge answered $status, expected $edge_status (its host guard)." >&2; exit 1; fi

# 5. Azure's own view of the revision
health=$(az rest --method get --url "$url/revisions/$revision?$version" --only-show-errors --output json | jq -r '.properties.healthState // "None"')
if [[ "$health" != Unhealthy ]]; then record revision-not-unhealthy true; else record revision-not-unhealthy false; echo 'Azure reports the candidate revision as unhealthy.' >&2; exit 1; fi
echo 'PASS the candidate refuses the runner, its edge answers with the host guard and Azure does not report it unhealthy; authenticated checks skipped (D-82).'
