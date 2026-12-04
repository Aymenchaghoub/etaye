#!/usr/bin/env bash
set -euo pipefail
umask 077

manifest=${1:?Pass the previously verified release manifest}
source=${2:?Pass the verified source SHA}
stage=${3:?Pass true to stage or false for read-only OIDC verification}
for identifier in "${AZURE_CLIENT_ID:-}" "${AZURE_TENANT_ID:-}" "${AZURE_SUBSCRIPTION_ID:-}"; do
    [[ "$identifier" =~ ^[a-fA-F0-9-]{36}$ ]]
done
[[ "$source" =~ ^[a-f0-9]{40}$ && "$stage" =~ ^(true|false)$ ]]
[[ $(jq -er .gitSha "$manifest") == "$source" ]]

# The smoke account is all or nothing (story 11.9): a typo in one of the two settings must stop the run before anything external changes,
# not after a migration and a staged revision.
if [[ -n "${ETAYE_SMOKE_USER:-}" || -n "${ETAYE_SMOKE_PASSWORD:-}" ]]; then
    [[ -n "${ETAYE_SMOKE_USER:-}" && -n "${ETAYE_SMOKE_PASSWORD:-}" ]] ||
        { echo 'The smoke account is half configured: set both names or neither.' >&2; exit 1; }
fi
# The rollback drill (story 11.9, UD-128 O1 and P1): a deliberate failure after the traffic switch, to prove the return of the traffic and of
# the tag for real, once. It exists only in a manual run of the automatic chain, so it does not need STAGING_PROMOTE: the promotion stays
# off until the drill and a passing authenticated smoke are recorded. It never runs on a commit with pending migrations (a drill rolls no
# database back) and a drill that cannot restore the traffic is a real failure.
drill=false
if [[ "${ETAYE_ROLLBACK_DRILL:-}" == true ]]; then
    [[ "${GITHUB_EVENT_NAME:-}" == workflow_dispatch && "${ETAYE_MIGRATION_GATE:-}" == migrate ]] ||
        { echo 'The rollback drill needs a manual run of the automatic chain.' >&2; exit 1; }
    drill=true
fi

evidence="$RUNNER_TEMP/demo-revision-evidence.json"
allow_locked=false
if [[ "${ETAYE_MIGRATION_GATE:-}" == receipt-v2 && "${ETAYE_ALLOW_DELIVERY_LOCK:-}" == true ]]; then
    allow_locked=true
fi

# Enforce STAGING_DELIVERY_LOCK before OIDC login or any Neon/Azure read/write, including zero-DB-diff promotions and drills.
lock_var=${ETAYE_STAGING_DELIVERY_LOCK:-}
case "$lock_var" in
    ""|false)
        if [[ "${ETAYE_MIGRATION_GATE:-}" == receipt-v2 ]]; then
            echo 'STAGING_DELIVERY_LOCK=true is required before running the non-additive staging workflow.' >&2
            jq -n --arg sha "$source" '{app:"ca-etaye-demo",mode:"not-staged",reason:"delivery-lock-required",sourceSha:$sha}' > "$evidence"
            exit 3
        fi
        ;;
    true)
        if [[ "$allow_locked" != true ]]; then
            echo 'Staging deliveries are locked (STAGING_DELIVERY_LOCK=true): halting before DB or Azure writes.' >&2
            jq -n --arg sha "$source" '{app:"ca-etaye-demo",mode:"not-staged",reason:"delivery-locked",sourceSha:$sha}' > "$evidence"
            exit 3
        fi
        ;;
    *)
        echo "Ambiguous STAGING_DELIVERY_LOCK value: refusing delivery (fail closed)." >&2
        jq -n --arg sha "$source" '{app:"ca-etaye-demo",mode:"not-staged",reason:"delivery-lock-ambiguous",sourceSha:$sha}' > "$evidence"
        exit 1
        ;;
esac

# Whatever happens, the temporary template is removed; and when the staging fails after a migration, the backup taken before it
# is restored (tools/migrate_lib.sh). The status of the script is never changed by the cleanup.
payload=
finish() {
    local status=$?
    trap - EXIT
    [[ -z "$payload" ]] || unlink "$payload" 2>/dev/null || true
    if [[ $status -ne 0 && "$drill" != true ]] && declare -F migration_restore >/dev/null; then
        migration_restore || true
    fi
    if declare -F migration_cleanup >/dev/null; then migration_cleanup || true; fi
    exit "$status"
}
trap finish EXIT

# The certificate is ephemeral and exchanged in an isolated runner Azure directory.
oidc=$(curl --fail --silent --show-error --max-time 15 \
    --header "Authorization: bearer $ACTIONS_ID_TOKEN_REQUEST_TOKEN" \
    "${ACTIONS_ID_TOKEN_REQUEST_URL}&audience=api%3A%2F%2FAzureADTokenExchange" | jq -er .value)
printf '::add-mask::%s\n' "$oidc"
az login --service-principal --username "$AZURE_CLIENT_ID" --tenant "$AZURE_TENANT_ID" \
    --federated-token "$oidc" --allow-no-subscriptions --only-show-errors --output none
unset oidc
path="/subscriptions/$AZURE_SUBSCRIPTION_ID/resourceGroups/rg-etaye-demo/providers/Microsoft.App/containerApps/ca-etaye-demo"
version='api-version=2025-07-01'
url="https://management.azure.com$path"
# Azure Resource Manager answers 503 now and then (seen live on 2026-12-02, right after the creation of a revision, and it ended a delivery
# whose migration had been applied): a read is retried before it counts as a failure. Only reads are retried, a change never is.
arm_get() { # url
    local attempt out
    for ((attempt = 1; attempt <= ${ETAYE_ARM_READ_ATTEMPTS:-6}; attempt++)); do
        if out=$(az rest --method get --url "$1" --only-show-errors --output json); then printf '%s\n' "$out"; return 0; fi
        sleep "${ETAYE_ARM_READ_SECONDS:-5}"
    done
    return 1
}
read_app() {
    arm_get "$url?$version"
}
# A PATCH of the app can be accepted (202) while Azure is still applying it: wait, within the poll budget, for provisioningState to
# be Succeeded before a read-back is trusted. Failed or Canceled, a missing state, or a state that never settles is a failed read, never a
# verified one.
read_app_settled() {
    local attempt out state
    for ((attempt = 1; attempt <= ${ETAYE_STAGE_POLL_ATTEMPTS:-40}; attempt++)); do
        out=$(read_app) || return 1
        state=$(jq -r '.properties.provisioningState // ""' <<<"$out") || return 1
        case "$state" in
            Succeeded) printf '%s\n' "$out"; return 0 ;;
            Failed|Canceled) return 1 ;;
        esac
        sleep "${ETAYE_STAGE_POLL_SECONDS:-5}"
    done
    return 1
}
check_azure_lock() { # app_json, context_sha, [after_effects]
    local lock_tag after_effects=${3:-false}
    lock_tag=$(jq -r '.tags.DeliveryLock // ""' <<<"$1")
    case "$lock_tag" in
        ""|false)
            if [[ "$allow_locked" == true ]]; then
                echo 'Azure live tag DeliveryLock=true is required for Option 2 (split-brain lock refused).' >&2
                if [[ "$after_effects" == true ]]; then
                    record_failure delivery-lock-required-midflight "$1" null
                    exit 1
                fi
                jq -n --arg sha "$2" '{app:"ca-etaye-demo",mode:"not-staged",reason:"delivery-lock-required",sourceSha:$sha}' > "$evidence"
                exit 3
            fi
            return 0
            ;;
        true)
            if [[ "$allow_locked" == true ]]; then
                return 0
            fi
            echo 'Azure live tag DeliveryLock=true is active: refusing staged delivery.' >&2
            if [[ "$after_effects" == true ]]; then
                record_failure delivery-locked-midflight "$1" null
                exit 1
            fi
            jq -n --arg sha "$2" '{app:"ca-etaye-demo",mode:"not-staged",reason:"delivery-locked",sourceSha:$sha}' > "$evidence"
            exit 3
            ;;
        *)
            echo 'Azure live tag DeliveryLock has an ambiguous value: refusing delivery.' >&2
            if [[ "$after_effects" == true ]]; then
                record_failure delivery-lock-ambiguous-midflight "$1" null
                exit 1
            fi
            jq -n --arg sha "$2" '{app:"ca-etaye-demo",mode:"not-staged",reason:"delivery-lock-ambiguous",sourceSha:$sha}' > "$evidence"
            exit 1
            ;;
    esac
}
# What a failed staging leaves is read back from the app: the traffic and the source tag a reviewer must find unchanged.
record_failure() {
    jq --arg mode "$1" --arg sha "$source" --argjson created "$3" '
        {app:.name,mode:$mode,sourceSha:$sha,activeSourceSha:.tags.SourceSha,latestRevision:.properties.latestRevisionName,
         latestReady:.properties.latestReadyRevisionName,traffic:.properties.configuration.ingress.traffic,createdImages:$created}
    ' <<<"$2" > "$evidence"
}
before=$(read_app)
jq -e '
    .name == "ca-etaye-demo" and
    (.location | gsub(" "; "") | ascii_downcase) == "belgiumcentral" and
    .properties.workloadProfileName == "Consumption" and
    .properties.template.scale.minReplicas == 0 and
    .properties.template.scale.maxReplicas == 1 and
    .properties.configuration.ingress.allowInsecure == false
' <<<"$before" >/dev/null
ingress_guard="$(dirname -- "${BASH_SOURCE[0]}")/staging_ingress.py"
runner_rules=()
if [[ "$stage" == true && ( "${ETAYE_MIGRATION_GATE:-}" == migrate || "${ETAYE_MIGRATION_GATE:-}" == receipt-v2 ) ]]; then
    # Automatic and Option 2 smokes own stale runner cleanup. Legacy manual and read-only runs have no such cleanup.
    runner_rules=(--allow-runner-rules)
fi
operator_snapshot=$(python3 "$ingress_guard" "${runner_rules[@]}" <<<"$before")
operator_ingress_unchanged() { # app document, optional flag for a staging poll before smoke
    local current
    current=$(python3 "$ingress_guard" "${@:2}" <<<"$1") && [[ "$current" == "$operator_snapshot" ]]
}
if [[ "$stage" == false ]]; then
    jq '{app:.name,mode:"oidc-read-only",location, latest:.properties.latestRevisionName,
         ready:.properties.latestReadyRevisionName}' <<<"$before" > "$evidence"
    exit 0
fi
check_azure_lock "$before" "$source"

# Pin traffic to the previously tested revision before staging. The operator uses the
# restricted revision URL and the browser suite before any separate traffic promotion.
jq -e '
    .properties.configuration.activeRevisionsMode == "Multiple" and
    all(.properties.configuration.ingress.traffic[]; .latestRevision != true) and
    any(.properties.configuration.ingress.traffic[]; .weight == 100 and (.revisionName | type == "string"))
' <<<"$before" >/dev/null
active_source=$(jq -er '.tags.SourceSha | select(test("^[a-f0-9]{40}$"))' <<<"$before")
traffic_pin=$(jq -er '.properties.configuration.ingress.traffic[]
    | select(.weight == 100 and (.revisionName | type == "string")) | .revisionName' <<<"$before")
git merge-base --is-ancestor "$active_source" "$source"
receipt_digest=
receipt_nonce=
if [[ "${ETAYE_MIGRATION_GATE:-}" == receipt-v2 ]]; then
    receipt_meta=$(${ETAYE_RECEIPT_VERIFIER:-bash tools/verify_demo_migration_receipt.sh} --version 2 "$manifest" "$source" "$active_source" "$traffic_pin")
    receipt_digest=${receipt_meta%% *}
    receipt_nonce=${receipt_meta#* }
    [[ "$receipt_digest" =~ ^[a-f0-9]{64}$ && -n "$receipt_nonce" && "$receipt_nonce" != "$receipt_digest" ]] ||
        { echo 'Unexpected output from v2 migration receipt verifier.' >&2; exit 1; }
elif [[ "$drill" != true ]] && git diff --quiet "$active_source" "$source" -- apps/api/src/main/resources/db; then
    [[ -z "${DEMO_MIGRATION_RECEIPT:-}" ]] ||
        { echo 'This release has no database changes and takes no migration receipt.' >&2; exit 1; }
elif [[ "${ETAYE_MIGRATION_GATE:-}" == stop ]]; then
    # The automatic delivery has no signed receipt to give: it stops here, before anything is staged (exit 3).
    echo "The migrations differ from the active source $active_source: staging needs a signed migration receipt." >&2
    jq -n --arg sha "$source" --arg active "$active_source" '
        {mode:"not-staged",reason:"migration-receipt-required",sourceSha:$sha,activeSourceSha:$active}' > "$evidence"
    exit 3
elif [[ "${ETAYE_MIGRATION_GATE:-}" == migrate ]]; then
    # The automatic chain migrates without a receipt only when every added migration is additive (ADR-017 D1); the migration,
    # its backup and its restore live in tools/migrate_lib.sh and run before the revision is staged.
    schema_changed=false
    if ! git diff --quiet "$active_source" "$source" -- apps/api/src/main/resources/db/migration; then
        schema_changed=true
        gate_status=0
        ${ETAYE_EXPAND_GATE:-python3 tools/check_expand_only.py} "$active_source" "$source" || gate_status=$?
        if [[ "$gate_status" -ne 0 ]]; then
            echo 'The migrations are not additive: staging needs a signed migration receipt.' >&2
            jq -n --arg sha "$source" --arg active "$active_source" '
                {mode:"not-staged",reason:"migration-not-additive",sourceSha:$sha,activeSourceSha:$active}' > "$evidence"
            exit 3
        fi
    fi
    if [[ "$drill" == true || "$schema_changed" == true ]]; then
        # The serving Git tree can lag behind the database. A drill always checks the candidate's actual Flyway state.
        # shellcheck source=tools/migrate_lib.sh
        source "${ETAYE_MIGRATE_LIB:-tools/migrate_lib.sh}"
        migration_status=0
        migration_begin "$manifest" "$source" "$active_source" "$drill" || migration_status=$?
        if [[ "$migration_status" -eq 3 ]]; then
            jq -n --arg sha "$source" --arg active "$active_source" --arg reason "${migration_reason:-migration-secrets-missing}" '
                {mode:"not-staged",reason:$reason,sourceSha:$sha,activeSourceSha:$active}' > "$evidence"
            exit 3
        fi
        if [[ "$drill" == true && "${migration_reason:-}" == migrations-pending ]]; then
            echo 'The rollback drill needs a database without pending migrations.' >&2
            jq -n --arg sha "$source" '{mode:"drill-refused",reason:"migrations-pending",sourceSha:$sha}' > "$evidence"
            exit 1
        fi
        [[ "$migration_status" -eq 0 ]] || { echo 'The migration did not complete.' >&2; exit 1; }
    else
        echo 'Only demonstration seeds changed: nothing to apply to the staging schema.'
    fi
else
    receipt_digest=$(${ETAYE_RECEIPT_VERIFIER:-bash tools/verify_demo_migration_receipt.sh} "$manifest" "$source" "$active_source" "$traffic_pin")
fi
# Re-verify live Azure lock and active pin right before template PATCH to shrink concurrent mutation races.
prepatch=$(read_app)
check_azure_lock "$prepatch" "$source" true
jq -e --arg pin "$traffic_pin" --arg sha "$active_source" '
    .tags.SourceSha == $sha and
    any(.properties.configuration.ingress.traffic[]; .weight == 100 and .revisionName == $pin)
' <<<"$prepatch" >/dev/null ||
    { echo 'Live staging active revision or SourceSha changed before staging PATCH.' >&2; record_failure concurrent-change-before-patch "$prepatch" null; exit 1; }
before=$prepatch
payload=$(mktemp "$RUNNER_TEMP/demo-template.XXXXXX")
# Point 100 % of the traffic at one revision and write the matching source tag while preserving existing tags (e.g. DeliveryLock).
switch_traffic() { # revision, source sha
    local tags_base body
    tags_base=$(jq -c '.tags // {}' <<<"${result:-$before}")
    body=$(jq -nc --arg revision "$1" --arg sha "$2" --argjson tags "$tags_base" \
        '{tags:($tags + {SourceSha:$sha}),properties:{configuration:{ingress:{traffic:[{revisionName:$revision,weight:100,latestRevision:false}]}}}}')
    az rest --method patch --url "$url?$version" --body "$body" --only-show-errors --output none
}
# Putting the traffic back is idempotent, so unlike the forward switch it is retried: Azure refuses a change while the app is still
# provisioning the previous one, and a restore that fails on that race would leave the traffic on the candidate.
switch_traffic_retry() { # revision, source sha
    local attempt
    for ((attempt = 1; attempt <= ${ETAYE_ARM_WRITE_ATTEMPTS:-6}; attempt++)); do
        if switch_traffic "$1" "$2"; then return 0; fi
        sleep "${ETAYE_ARM_WRITE_SECONDS:-10}"
    done
    return 1
}
api=$(jq -er '.images.api.reference' "$manifest")
web=$(jq -er '.images.web.reference' "$manifest")
[[ "$api" =~ ^ghcr\.io/aymenchaghoub/etaye-api@sha256:[a-f0-9]{64}$ ]]
[[ "$web" =~ ^ghcr\.io/aymenchaghoub/etaye-web@sha256:[a-f0-9]{64}$ ]]
revision="git-${source:0:12}-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT:-1}"
# In the automatic chain the candidate's edge accepts its own revision label address (story 11.9): one exact name in the domain of the app.
candidate_host=
if [[ "${ETAYE_MIGRATION_GATE:-}" == migrate || "${ETAYE_MIGRATION_GATE:-}" == receipt-v2 ]]; then
    app_fqdn=$(jq -r '.properties.configuration.ingress.fqdn // ""' <<<"$before")
    [[ "$app_fqdn" =~ ^ca-etaye-demo\.[a-z0-9.-]+$ ]] && candidate_host="ca-etaye-demo---candidate.${app_fqdn#*.}"
fi
jq --arg api "$api" --arg web "$web" --arg revision "$revision" --arg candidate "$candidate_host" '
    .properties.template |
    .revisionSuffix = $revision |
    (.containers[] | select(.name == "api") | .image) = $api |
    (.containers[] | select(.name == "web") | .image) = $web |
    (.containers[] | select(.name == "web") | .env) |= ((. // []) | map(select(.name != "ETAYE_CANDIDATE_INGRESS_HOST"))
        + (if $candidate == "" then [] else [{name:"ETAYE_CANDIDATE_INGRESS_HOST",value:$candidate}] end)) |
    {properties:{template:.}}
' <<<"$before" > "$payload"
az rest --method patch --url "$url?$version" --body "@$payload" --only-show-errors --output none ||
    { echo 'The template update was refused.' >&2; record_failure patch-failed "$before" null; exit 1; }
result=$before
for ((attempt = 1; attempt <= ${ETAYE_STAGE_POLL_ATTEMPTS:-40}; attempt++)); do
    # A failed substitution would empty `result`, so the last good read-back is kept for the evidence.
    observed=$(read_app) || { echo 'The app could not be read back.' >&2; record_failure app-unreadable "$result" null; exit 1; }
    result=$observed
    operator_ingress_unchanged "$result" "${runner_rules[@]}" ||
        { echo 'Permanent operator rules changed during staging.' >&2; record_failure operator-ingress-changed "$result" null; exit 1; }
    jq -e --arg pin "$traffic_pin" '
        .properties.configuration.activeRevisionsMode == "Multiple" and
        all(.properties.configuration.ingress.traffic[]; .latestRevision != true) and
        any(.properties.configuration.ingress.traffic[]; .weight == 100 and .revisionName == $pin)
    ' <<<"$result" >/dev/null ||
        { echo 'The traffic pin or the revision mode changed during staging.' >&2; record_failure traffic-pin-changed "$result" null; exit 1; }
    if jq -e --arg revision "ca-etaye-demo--$revision" '.properties.latestReadyRevisionName == $revision' <<<"$result" >/dev/null; then
        # The created revision must run exactly the digests of the published manifest, read from the revision itself.
        created=$(arm_get "$url/revisions/ca-etaye-demo--$revision?$version") ||
            { echo 'The created revision could not be read back.' >&2; record_failure revision-unreadable "$result" null; exit 1; }
        jq -e --arg api "$api" --arg web "$web" '
            (.properties.template.containers | map({key: .name, value: .image}) | from_entries) as $images |
            ($images | keys | sort) == ["api", "web"] and $images.api == $api and $images.web == $web
        ' <<<"$created" >/dev/null || {
            echo 'The created revision does not run the digests of the published manifest.' >&2
            record_failure digest-assertion-failed "$result" "$(jq -c '[.properties.template.containers[].image]' <<<"$created")"
            exit 1
        }
        mode=staged-no-traffic
        if [[ "${ETAYE_MIGRATION_GATE:-}" == migrate || "${ETAYE_MIGRATION_GATE:-}" == receipt-v2 ]]; then
            # Automatic and Option 2 chains smoke-test the candidate through its own address before any promotion (story 11.5 / 11.9).
            candidate_fqdn=$(jq -er '.properties.latestRevisionFqdn | select(type == "string")' <<<"$result") ||
                { echo 'The address of the candidate revision is not available.' >&2; record_failure smoke-address-missing "$result" null; exit 1; }
            smoke_status=0
            ${ETAYE_SMOKE_COMMAND:-bash tools/smoke_staging.sh} "$candidate_fqdn" "ca-etaye-demo--$revision" || smoke_status=$?
            [[ "$smoke_status" -eq 0 ]] ||
                { echo 'The smoke checks failed: the candidate keeps no traffic.' >&2; record_failure smoke-failed "$result" null; exit 1; }
            observed=$(read_app_settled) || { record_failure app-unreadable "$result" null; exit 1; }
            result=$observed
            check_azure_lock "$result" "$source" true
            operator_ingress_unchanged "$result" ||
                { echo 'Operator rules or runner cleanup could not be verified after smoke.' >&2; record_failure operator-ingress-changed "$result" null; exit 1; }
            promote_requested=false
            if [[ "${ETAYE_MIGRATION_GATE:-}" == migrate && ( "${ETAYE_STAGING_PROMOTE:-}" == true || "$drill" == true ) ]]; then
                promote_requested=true
            elif [[ "${ETAYE_MIGRATION_GATE:-}" == receipt-v2 && "${ETAYE_NON_ADDITIVE_PROMOTE:-}" == true ]]; then
                [[ -s "$RUNNER_TEMP/smoke-evidence.json" ]] && jq -e '.authenticated == "passed"' "$RUNNER_TEMP/smoke-evidence.json" >/dev/null ||
                    { echo 'Non-additive promotion requires passing authenticated smoke checks.' >&2
                      record_failure authenticated-smoke-required "$result" null; exit 1; }
                promote_requested=true
            fi
            # The traffic moves only when authorized (`STAGING_PROMOTE` for automatic, explicit `promote=true` for Option 2); a failed switch puts it back.
            if [[ "$promote_requested" == true ]]; then
                switch_traffic "ca-etaye-demo--$revision" "$source" ||
                    { echo 'The traffic switch was refused.' >&2; switch_traffic_retry "$traffic_pin" "$active_source" || true; record_failure promotion-failed "$result" null; exit 1; }
                # A failed read-back must not empty `result`: the last good read is what the failure evidence reports.
                observed=$(read_app_settled) ||
                    { switch_traffic_retry "$traffic_pin" "$active_source" || true; record_failure promotion-unreadable "$result" null; exit 1; }
                result=$observed
                operator_ingress_unchanged "$result" ||
                    { echo 'Permanent operator rules changed during promotion.' >&2; switch_traffic_retry "$traffic_pin" "$active_source" || true
                      record_failure operator-ingress-changed "$result" null; exit 1; }
                jq -e --arg revision "ca-etaye-demo--$revision" --arg sha "$source" '
                    .tags.SourceSha == $sha and (.properties.configuration.ingress.traffic | length) == 1 and
                    .properties.configuration.ingress.traffic[0].revisionName == $revision and
                    .properties.configuration.ingress.traffic[0].weight == 100 and
                    (.properties.configuration.ingress.traffic[0].latestRevision // false) == false' <<<"$result" >/dev/null ||
                    { echo 'The traffic is not on the candidate after the switch.' >&2; switch_traffic_retry "$traffic_pin" "$active_source" || true
                      record_failure promotion-failed "$result" null; exit 1; }
                mode=promoted
                if [[ "$drill" == true ]]; then
                    # Deliberate failure after the switch: put the traffic and the tag back and prove it from a read-back.
                    echo 'Rollback drill: the switch is undone on purpose.' >&2
                    switch_traffic_retry "$traffic_pin" "$active_source" || { record_failure drill-restore-refused "$result" null; exit 1; }
                    observed=$(read_app_settled) || { record_failure drill-restore-unreadable "$result" null; exit 1; }
                    result=$observed
                    operator_ingress_unchanged "$result" ||
                        { echo 'Permanent operator rules changed during rollback.' >&2; record_failure operator-ingress-changed "$result" null; exit 1; }
                    jq -e --arg pin "$traffic_pin" --arg sha "$active_source" '
                        .tags.SourceSha == $sha and (.properties.configuration.ingress.traffic | length) == 1 and
                        .properties.configuration.ingress.traffic[0].revisionName == $pin and
                        .properties.configuration.ingress.traffic[0].weight == 100' <<<"$result" >/dev/null ||
                        { echo 'The drill could not restore the traffic.' >&2; record_failure drill-restore-failed "$result" null; exit 1; }
                    jq --arg sha "$source" --arg candidate "ca-etaye-demo--$revision" '
                        {app:.name,mode:"rollback-drill",sourceSha:$sha,activeSourceSha:.tags.SourceSha,candidate:$candidate,
                         switchVerified:true,traffic:.properties.configuration.ingress.traffic}' <<<"$result" > "$evidence"
                    exit 4
                fi
            fi
        fi
        jq --arg sha "$source" --arg receipt "$receipt_digest" --arg nonce "$receipt_nonce" --arg mode "$mode" '
            {app:.name,mode:$mode,sourceSha:$sha,revision:.properties.latestReadyRevisionName,
             traffic:.properties.configuration.ingress.traffic,images:[.properties.template.containers[].image]}
            + (if $receipt == "" then {} else {migrationReceiptSha256:$receipt} end)
            + (if $nonce == "" then {} else {receiptNonce:$nonce} end)
        ' <<<"$result" > "$evidence"
        exit 0
    fi
    sleep "${ETAYE_STAGE_POLL_SECONDS:-5}"
done
echo 'The candidate did not become ready. The previous traffic pin still applies.' >&2
record_failure not-ready "$result" null
exit 1
