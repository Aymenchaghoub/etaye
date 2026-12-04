#!/usr/bin/env bash
set -euo pipefail
umask 077

# Operator helper to acquire, verify, or release the dual staging delivery lock (`STAGING_DELIVERY_LOCK` on GitHub
# environment `staging` + live Azure tag `DeliveryLock` on `ca-etaye-demo`) during manual non-additive migrations.
# Never prints any secret value; fails closed on ambiguous lock states or in-flight staging/demo runs.

usage() {
    cat >&2 <<'EOF'
Usage:
  staging_delivery_lock.sh acquire [--repo owner/name] [--subscription <uuid>]
  staging_delivery_lock.sh status  [--repo owner/name] [--subscription <uuid>]
  staging_delivery_lock.sh release [--repo owner/name] [--subscription <uuid>]
EOF
    exit 2
}

action=${1:-}
[[ "$action" == acquire || "$action" == status || "$action" == release ]] || usage
shift

repo=${ETAYE_GITHUB_REPO:-Aymenchaghoub/etaye}
sub=${AZURE_SUBSCRIPTION_ID:-}
while [[ $# -gt 0 ]]; do
    case "$1" in
        --repo) repo=${2:?Pass owner/name after --repo}; shift 2 ;;
        --subscription) sub=${2:?Pass subscription GUID after --subscription}; shift 2 ;;
        *) usage ;;
    esac
done

if [[ -z "$sub" ]]; then
    sub=$(gh variable get AZURE_SUBSCRIPTION_ID --repo "$repo" --env staging)
fi
[[ "$sub" =~ ^[a-fA-F0-9-]{36}$ ]] || { echo 'Invalid Azure subscription identifier.' >&2; exit 1; }
app_url="https://management.azure.com/subscriptions/$sub/resourceGroups/rg-etaye-demo/providers/Microsoft.App/containerApps/ca-etaye-demo?api-version=2025-07-01"

read_gh_lock() {
    local body err
    err=$(mktemp)
    # Distinguish missing variable (404 -> unlocked) from transient API/auth error (fail closed).
    if body=$(gh api "repos/$repo/environments/staging/variables/STAGING_DELIVERY_LOCK" --jq '.value' 2>"$err"); then
        rm -f "$err"
        printf '%s' "$body"
        return 0
    fi
    if grep -q 'HTTP 404\|Not Found' "$err" 2>/dev/null; then
        rm -f "$err"
        printf ''
        return 0
    fi
    cat "$err" >&2 || true
    rm -f "$err"
    return 1
}

read_azure_lock() {
    az rest --method get --url "$app_url" --only-show-errors --output json | jq -r '.tags.DeliveryLock // ""'
}

patch_azure_lock() {
    local target=$1 current pre_sha post_doc body
    current=$(az rest --method get --url "$app_url" --only-show-errors --output json)
    pre_sha=$(jq -r '.tags.SourceSha // ""' <<<"$current")
    body=$(jq -nc --arg val "$target" --argjson cur "$current" '{tags: (($cur.tags // {}) + {DeliveryLock: $val})}')
    az rest --method patch --url "$app_url" --body "$body" --only-show-errors --output none
    if [[ -n "$pre_sha" ]]; then
        post_doc=$(az rest --method get --url "$app_url" --only-show-errors --output json)
        [[ $(jq -r '.tags.SourceSha // ""' <<<"$post_doc") == "$pre_sha" ]] ||
            { echo "Azure SourceSha tag drifted during DeliveryLock patch." >&2; return 1; }
    fi
}

active_runs_count() {
    local total=0 wf count
    for wf in deliver-staging.yml verify-staging-database.yml stage-staging-non-additive.yml deploy-demo.yml; do
        count=$(gh run list --repo "$repo" --workflow "$wf" --limit 50 --json status \
            --jq '[.[] | select(.status == "in_progress" or .status == "queued" or .status == "waiting" or .status == "requested" or .status == "pending")] | length')
        total=$((total + count))
    done
    printf '%s' "$total"
}

check_coherent() {
    local gh_val=$1 az_val=$2
    case "$gh_val" in
        ""|false|true) ;;
        *) echo "AMBIGUOUS GitHub STAGING_DELIVERY_LOCK=$gh_val" >&2; return 1 ;;
    esac
    case "$az_val" in
        ""|false|true) ;;
        *) echo "AMBIGUOUS Azure tags.DeliveryLock=$az_val" >&2; return 1 ;;
    esac
    local gh_on=false az_on=false
    [[ "$gh_val" == true ]] && gh_on=true
    [[ "$az_val" == true ]] && az_on=true
    if [[ "$gh_on" != "$az_on" ]]; then
        echo "INCOHERENT lock state (GitHub=$gh_val, Azure=$az_val)" >&2
        return 1
    fi
    if [[ "$gh_on" == true ]]; then
        echo "LOCKED (GitHub=true, Azure=true)"
    else
        echo "UNLOCKED (GitHub=${gh_val:-unset}, Azure=${az_val:-unset})"
    fi
}

case "$action" in
    status)
        gh_val=$(read_gh_lock)
        az_val=$(read_azure_lock)
        runs=$(active_runs_count)
        check_coherent "$gh_val" "$az_val"
        echo "Active delivery/migration runs: $runs"
        [[ "$runs" -eq 0 ]] || exit 1
        ;;
    acquire)
        gh variable set STAGING_DELIVERY_LOCK --repo "$repo" --env staging --body true
        patch_azure_lock true
        runs=$(active_runs_count)
        if [[ "$runs" -ne 0 ]]; then
            echo "WARNING: $runs staging/demo workflow run(s) still active — wait for completion before manual DDL." >&2
            exit 1
        fi
        gh_val=$(read_gh_lock)
        az_val=$(read_azure_lock)
        check_coherent "$gh_val" "$az_val"
        ;;
    release)
        runs=$(active_runs_count)
        if [[ "$runs" -ne 0 ]]; then
            echo "Refusing release while $runs staging/demo workflow run(s) remain active." >&2
            exit 1
        fi
        patch_azure_lock false
        gh variable delete STAGING_DELIVERY_LOCK --repo "$repo" --env staging 2>/dev/null || true
        gh_val=$(read_gh_lock)
        az_val=$(read_azure_lock)
        check_coherent "$gh_val" "$az_val"
        ;;
esac
