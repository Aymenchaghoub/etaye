#!/usr/bin/env bash
set -uo pipefail
umask 077

# Stages the verified release on the staging app and records what happened (story 11.3). The staging script does the work;
# this wrapper turns its exit status into one evidence file kept on every outcome, so a stop at the migration gate or a
# failed assertion is as readable in the run as a success. The wrapper's exit status is the staging script's.
#   0 staged without moving traffic    3 stopped at the migration gate, nothing staged    other: failed, nothing promoted

manifest=${1:?Pass the verified release manifest}
source=${2:?Pass the verified source SHA}
: "${RUNNER_TEMP:?}"
staged_evidence="$RUNNER_TEMP/demo-revision-evidence.json"
result="$RUNNER_TEMP/staging-delivery-evidence.json"
rm -f "$staged_evidence" "$result"

status=0
ETAYE_MIGRATION_GATE=stop bash tools/stage_azure_demo.sh "$manifest" "$source" true || status=$?

case "$status" in
    0) outcome=staged ;;
    3) outcome=not-staged ;;
    *) outcome=failed ;;
esac
detail=null
[[ -s "$staged_evidence" ]] && detail=$(jq -c . "$staged_evidence" 2>/dev/null || echo null)
jq -n --arg outcome "$outcome" --argjson status "$status" --arg sha "$source" --arg run "${GITHUB_RUN_ID:-}" \
    --argjson detail "$detail" \
    '{outcome:$outcome,exitStatus:$status,sourceSha:$sha,runId:$run,detail:$detail}' > "$result"
echo "Staging delivery: $outcome (exit $status)"
exit "$status"
