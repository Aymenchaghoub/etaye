#!/usr/bin/env bash
set -euo pipefail
umask 077

# Smoke checks of a staged candidate revision (story 11.5, AT-050). Run by tools/stage_azure_demo.sh inside the job that staged it, in the
# `az` session of the staging identity. Usage: smoke_staging.sh <candidate-revision-fqdn> <revision-name>
#
# The staging ingress allows the two operator addresses, so the runner is added only for the duration of the checks:
#   1. any `ci-runner-*` rule left by a run that was killed is removed first;
#   2. the candidate must refuse the runner (HTTP 403) before its address is allowed;
#   3. the rule `ci-runner-<run>-<attempt>` is added, and removed again by an EXIT trap whatever happens;
#   4. the nginx of the candidate answers: its host guard knows only the generated hostname of the app, so a request to the address of
#      the revision is refused with 421 by the candidate itself (observed live on 2026-12-02 and in cloud-demo-access.md). That proves the
#      web container of the candidate runs and enforces the guard; staging has no Basic authentication in its ip-restricted profile;
#   5. Azure does not report the revision as unhealthy.
# The authenticated checks (story 11.9, UD-128): when the operator has set ETAYE_SMOKE_USER and ETAYE_SMOKE_PASSWORD, the candidate
# gets the traffic label `candidate` at weight 0 (its address is `ca-etaye-demo---candidate.<domain>`, which the edge host guard of the
# candidate accepts exactly) BEFORE the runner is allowed, and that address must refuse the runner like the revision address does;
# then tools/smoke_authenticated.py signs in, reads a record of the account's practice and is refused two records
# of the other practice, and the label is removed again by the same EXIT trap as the runner rule. Without the account the checks are
# recorded as skipped. The evidence holds names and outcomes, never an address of the operator or a credential.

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
label=candidate
label_added=false
label_removed=null
authenticated=skipped
operator_rules_preserved=true
smoke_user=${ETAYE_SMOKE_USER:-}
smoke_password=${ETAYE_SMOKE_PASSWORD:-}
# The account is all or nothing: a half-configured smoke account is a mistake of the operator and must not pass as "skipped".
if [[ -n "$smoke_user" || -n "$smoke_password" ]]; then
    [[ -n "$smoke_user" && -n "$smoke_password" ]] || { echo 'The smoke account is half configured: set both names or neither.' >&2; exit 1; }
fi
authenticated_run=false
[[ -n "$smoke_user" ]] && authenticated_run=true
label_host="ca-etaye-demo---${label}.${fqdn#*.}"
[[ "$label_host" =~ ^ca-etaye-demo---[a-z0-9-]+\.[a-z0-9.-]+\.azurecontainerapps\.io$ ]] || { echo 'The label address is not the expected shape.' >&2; exit 1; }

# Azure answers 503 now and then (seen live on 2026-12-02): a read is retried, a change never is.
arm_get() { # url
    local attempt out
    for ((attempt = 1; attempt <= ${ETAYE_ARM_READ_ATTEMPTS:-6}; attempt++)); do
        if out=$(az rest --method get --url "$1" --only-show-errors --output json); then printf '%s\n' "$out"; return 0; fi
        sleep "${ETAYE_ARM_READ_SECONDS:-5}"
    done
    return 1
}
read_app() { arm_get "$url?$version"; }
ingress_guard="$(dirname -- "${BASH_SOURCE[0]}")/staging_ingress.py"

# Write the ingress rules and/or the traffic list, each given as a JSON array or `null` to leave it alone; a list is always sent whole.
# The body goes through a private file, not the command line: it holds the operator's address.
write_ingress() { # rules or null, traffic or null
    local file status=0
    file=$(mktemp "$RUNNER_TEMP/smoke-body.XXXXXX") || return 1
    jq -n --argjson rules "$1" --argjson traffic "$2" '
        {properties:{configuration:{ingress:(
            (if $rules != null then {ipSecurityRestrictions:$rules} else {} end) + (if $traffic != null then {traffic:$traffic} else {} end))}}}' > "$file" || status=$?
    [[ "$status" -ne 0 ]] || az rest --method patch --url "$url?$version" --body "@$file" --only-show-errors --output none || status=$?
    rm -f -- "$file"
    return "$status"
}

# The traffic list without the candidate label: the label is stripped from the entry that holds it and that entry is dropped when it
# carried nothing else (weight 0); every other entry is kept as it is.
traffic_without_label() { # app document
    jq -c --arg label "$label" '
        [(.properties.configuration.ingress.traffic // [])[]
         | if .label == $label then (del(.label) | select((.weight // 0) > 0)) else . end]' <<<"$1"
}

record() { # name, outcome (true or false)
    checks=$(jq -c --arg name "$1" --argjson passed "$2" '. + [{name:$name,passed:$passed}]' <<<"$checks")
}

write_evidence() {
    jq -n --arg mode "$1" --arg rule "$rule" --arg label "$label" --argjson checks "$checks" --argjson added "$rule_added" \
        --argjson removed "$rule_removed" --argjson labelAdded "$label_added" --argjson labelRemoved "$label_removed" \
        --arg authenticated "$authenticated" --argjson operatorsPreserved "$operator_rules_preserved" '
        {mode:$mode,runnerRule:{name:$rule,added:$added,removed:$removed},candidateLabel:{name:$label,added:$labelAdded,removed:$labelRemoved},
         operatorRulesPreserved:$operatorsPreserved,checks:$checks,authenticated:$authenticated}' > "$evidence"
}

# Remove every `ci-runner-*` rule (the one this run added and any left by a killed run) and the candidate label in ONE change, so that two
# changes never follow each other while Azure is still provisioning the first. Returns 0 when clean, 1 when a runner rule or label could
# not be removed, or 2 when cleanup succeeded but the permanent operator rules no longer match the baseline snapshot.
clear_all() {
    local app rules kept_rules traffic kept_traffic send_rules=null send_traffic=null
    app=$(read_app) || return 1
    rules=$(jq -c '.properties.configuration.ingress.ipSecurityRestrictions // []' <<<"$app") || return 1
    kept_rules=$(jq -c '[.[] | select((.name // "") | test("^ci-runner-") | not)]' <<<"$rules") || return 1
    # An empty Azure rule list would open ingress if the permanent rules disappeared during smoke.
    [[ "$kept_rules" != '[]' ]] || return 1
    traffic=$(jq -c '.properties.configuration.ingress.traffic // []' <<<"$app") || return 1
    kept_traffic=$(traffic_without_label "$app") || return 1
    [[ "$kept_rules" == "$rules" ]] || send_rules=$kept_rules
    [[ "$kept_traffic" == "$traffic" ]] || send_traffic=$kept_traffic
    if [[ "$send_rules" != null || "$send_traffic" != null ]]; then write_ingress "$send_rules" "$send_traffic" || return 1; fi
    app=$(read_app) || return 1
    jq -e --arg label "$label" '
        ([.properties.configuration.ingress.ipSecurityRestrictions // [] | .[] | select((.name // "") | test("^ci-runner-"))] | length) == 0 and
        ([.properties.configuration.ingress.traffic // [] | .[] | select(.label == $label)] | length) == 0' <<<"$app" > /dev/null || return 1
    local remaining_operators
    remaining_operators=$(python3 "$ingress_guard" <<<"$app") || return 2
    [[ "$remaining_operators" == "$operator_snapshot" ]] || return 2
}

cleanup() {
    local status=$? cleared drifted clear_status
    trap - EXIT
    if [[ ( "$rule_added" == true && "$rule_removed" == null ) || ( "$label_added" == true && "$label_removed" == null ) ]]; then
        # Azure refuses a change while the app is still provisioning the revision it has just created (ContainerAppOperationInProgress,
        # seen live on 2026-12-02 and left the rule open): the removal is retried before it is reported. One loop serves the rule and the
        # label, so the whole budget stays inside the timeout of the job.
        cleared=false
        drifted=false
        for ((attempt = 1; attempt <= remove_attempts; attempt++)); do
            clear_status=0
            clear_all || clear_status=$?
            if [[ "$clear_status" -eq 0 ]]; then cleared=true; break; fi
            if [[ "$clear_status" -eq 2 ]]; then cleared=true; drifted=true; break; fi
            sleep "$remove_seconds"
        done
        if [[ "$rule_added" == true ]]; then rule_removed=$cleared; fi
        if [[ "$label_added" == true ]]; then label_removed=$cleared; fi
        if [[ "$cleared" != true ]]; then
            [[ "$rule_added" != true ]] || echo 'The runner address rule could not be removed: the next run clears it first.' >&2
            [[ "$label_added" != true ]] || echo 'The candidate label could not be removed: the next run clears it first.' >&2
            status=1
        fi
        if [[ "$drifted" == true ]]; then
            operator_rules_preserved=false
            echo 'The permanent operator rules changed during smoke cleanup.' >&2
            status=1
        fi
    fi
    write_evidence "$([[ $status -eq 0 ]] && echo passed || echo failed)"
    exit "$status"
}
trap cleanup EXIT

http_status() { # extra curl arguments after the URL
    curl --silent --output /dev/null --write-out '%{http_code}' --max-time 90 --retry 2 --retry-connrefused "$@" || echo 000
}

# 1. clear what a killed run left behind (runner rules and the candidate label)
app=$(read_app) || { echo 'The app could not be read.' >&2; exit 1; }
operator_snapshot=$(python3 "$ingress_guard" --allow-runner-rules <<<"$app") || exit 1
clear_status=0
clear_all || clear_status=$?
if [[ "$clear_status" -eq 2 ]]; then
    operator_rules_preserved=false
    echo 'The permanent operator rules changed during pre-smoke cleanup.' >&2
    exit 1
elif [[ "$clear_status" -ne 0 ]]; then
    echo 'Forgotten runner rules or a forgotten candidate label could not be cleared.' >&2
    exit 1
fi
record forgotten-rules-cleared true

# 1b. with the smoke account, the candidate gets its label BEFORE the runner is allowed, and the label address must refuse the runner too:
# if Azure did not apply the ingress restrictions to a label address, the candidate would be open to the Internet while the label lasts,
# and this check ends the run at once (the label is removed by the exit trap).
if [[ "$authenticated_run" == true ]]; then
    app=$(read_app) || { echo 'The app could not be read.' >&2; exit 1; }
    traffic=$(traffic_without_label "$app") || exit 1
    traffic=$(jq -c --arg revision "$revision" --arg label "$label" '. + [{revisionName:$revision,weight:0,label:$label}]' <<<"$traffic") || exit 1
    label_added=true
    write_ingress null "$traffic" || { echo 'The candidate label could not be set.' >&2; exit 1; }
    status=000
    for ((attempt = 1; attempt <= poll_attempts; attempt++)); do
        status=$(http_status "https://$label_host/")
        [[ "$status" == 403 ]] && break
        sleep "$poll_seconds"
    done
    if [[ "$status" == 403 ]]; then record label-refuses-the-runner-before-allow true
    else record label-refuses-the-runner-before-allow false; echo "Expected a refusal (403) on the candidate label address before the runner is allowed, got $status." >&2; exit 1; fi
fi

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
app=$(read_app) || { echo 'The app could not be read.' >&2; exit 1; }
current_operators=$(python3 "$ingress_guard" <<<"$app") || exit 1
[[ "$current_operators" == "$operator_snapshot" ]] || { echo 'The permanent operator rules changed before smoke.' >&2; exit 1; }
rules=$(jq -c --arg name "$rule" --arg range "$address/32" '
    (.properties.configuration.ingress.ipSecurityRestrictions // []) + [{name:$name,ipAddressRange:$range,action:"Allow",description:"CI smoke checks, removed at the end of the run"}]' <<<"$app") || exit 1
rule_added=true
write_ingress "$rules" null || { echo 'The runner address rule could not be written.' >&2; exit 1; }

# 4. the nginx of the candidate answers: wait for the rule to take effect, then check
status=000
for ((attempt = 1; attempt <= poll_attempts; attempt++)); do
    status=$(http_status "https://$fqdn/")
    [[ "$status" != 403 && "$status" != 000 ]] && break
    sleep "$poll_seconds"
done
if [[ "$status" == "$edge_status" ]]; then record edge-host-guard-answers true; else record edge-host-guard-answers false; echo "The candidate edge answered $status, expected $edge_status (its host guard)." >&2; exit 1; fi

# 5. Azure's own view of the revision
health=$(arm_get "$url/revisions/$revision?$version" | jq -r '.properties.healthState // "None"') || { echo 'The revision could not be read.' >&2; exit 1; }
if [[ "$health" != Unhealthy ]]; then record revision-not-unhealthy true; else record revision-not-unhealthy false; echo 'Azure reports the candidate revision as unhealthy.' >&2; exit 1; fi

# 6. the authenticated checks, against the candidate through its label (only when the operator set the smoke account)
if [[ "$authenticated_run" == true ]]; then
    status=000
    for ((attempt = 1; attempt <= poll_attempts; attempt++)); do
        status=$(http_status "https://$label_host/")
        [[ "$status" =~ ^[23] ]] && break
        sleep "$poll_seconds"
    done
    if [[ "$status" =~ ^[23] ]]; then record candidate-label-reachable true; else record candidate-label-reachable false; echo "The candidate label address answered $status." >&2; exit 1; fi
    auth_evidence="$RUNNER_TEMP/smoke-authenticated.json"
    auth_status=0
    ETAYE_SMOKE_USER="$smoke_user" ETAYE_SMOKE_PASSWORD="$smoke_password" \
        ${ETAYE_SMOKE_AUTH_COMMAND:-python3 tools/smoke_authenticated.py} "https://$label_host" "$auth_evidence" || auth_status=$?
    if [[ -s "$auth_evidence" ]]; then
        checks=$(jq -c --slurpfile auth "$auth_evidence" '. + $auth[0].checks' <<<"$checks")
    fi
    if [[ "$auth_status" -eq 0 ]]; then authenticated=passed; else authenticated=failed; echo 'The authenticated checks failed.' >&2; exit 1; fi
    echo 'PASS the candidate refuses the runner, its edge answers with the host guard, Azure does not report it unhealthy and the authenticated checks passed through its label.'
else
    echo 'PASS the candidate refuses the runner, its edge answers with the host guard and Azure does not report it unhealthy; authenticated checks skipped (the smoke account is not set, D-82).'
fi
