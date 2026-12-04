#!/usr/bin/env bash
set -uo pipefail
umask 077

# Wrapper for Option 2 non-additive staging releases (D-84 step 4 prerequisite, UD-143).
# Runs `stage_azure_demo.sh` with `ETAYE_MIGRATION_GATE=receipt-v2` and `ETAYE_ALLOW_DELIVERY_LOCK=true`, turning
# the exit code into `non-additive-delivery-evidence.json` on every path (staged/promoted, locked/refused, or failed).

manifest=${1:?Pass the verified published manifest}
source=${2:?Pass the verified source SHA}
: "${RUNNER_TEMP:?}"
staged_evidence="$RUNNER_TEMP/demo-revision-evidence.json"
smoke_evidence="$RUNNER_TEMP/smoke-evidence.json"
result="$RUNNER_TEMP/non-additive-delivery-evidence.json"
rm -f "$staged_evidence" "$smoke_evidence" "$result"

status=0
ETAYE_MIGRATION_GATE=receipt-v2 ETAYE_ALLOW_DELIVERY_LOCK=true \
    bash tools/stage_azure_demo.sh "$manifest" "$source" true || status=$?

case "$status" in
    0) outcome=staged ;;
    3) outcome=not-staged ;;
    *) outcome=failed ;;
esac
detail=null
[[ -s "$staged_evidence" ]] && detail=$(jq -c . "$staged_evidence" 2>/dev/null || echo null)
smoke=null
[[ -s "$smoke_evidence" ]] && smoke=$(jq -c . "$smoke_evidence" 2>/dev/null || echo null)
write_status=0
jq -n --arg outcome "$outcome" --argjson status "$status" --arg sha "$source" --arg run "${GITHUB_RUN_ID:-}" \
    --argjson detail "$detail" --argjson smoke "$smoke" \
    '{outcome:$outcome,exitStatus:$status,sourceSha:$sha,runId:$run,detail:$detail,smoke:$smoke}' > "$result" || write_status=$?
if [[ "$write_status" -ne 0 ]]; then
    echo "Failed to write non-additive delivery evidence to $result." >&2
    [[ "$status" -eq 0 ]] && status="$write_status"
fi
echo "Non-additive staging delivery: $outcome (exit $status)"
exit "$status"
