#!/usr/bin/env bash
set -uo pipefail
umask 077

# Stages the verified release on the staging app and records what happened (story 11.3). The staging script does the work;
# this wrapper turns its exit status into one evidence file kept on every outcome, so a stop at the migration gate or a
# failed assertion is as readable in the run as a success. The wrapper's exit status is the staging script's.
#   0 staged without moving traffic; the database migrated first when the release carries additive migrations (story 11.4)
#   3 stopped before anything changed: migrations that are not additive, or the database secrets missing
#   4 the rollback drill of story 11.9: the traffic was switched to the candidate and put back on purpose, proven from a read-back
#   other: failed; a migration is restored from its backup and nothing is promoted
# After the staging the candidate is smoke-tested (story 11.5); the traffic moves only when STAGING_PROMOTE is true.

manifest=${1:?Pass the verified release manifest}
source=${2:?Pass the verified source SHA}
: "${RUNNER_TEMP:?}"
staged_evidence="$RUNNER_TEMP/demo-revision-evidence.json"
result="$RUNNER_TEMP/staging-delivery-evidence.json"
migration_evidence="$RUNNER_TEMP/migration-evidence.json"
rm -f "$staged_evidence" "$migration_evidence" "$result"

status=0
ETAYE_MIGRATION_GATE=migrate bash tools/stage_azure_demo.sh "$manifest" "$source" true || status=$?

case "$status" in
    0) outcome=staged ;;
    3) outcome=not-staged ;;
    4) outcome=drilled ;;
    *) outcome=failed ;;
esac
detail=null
[[ -s "$staged_evidence" ]] && detail=$(jq -c . "$staged_evidence" 2>/dev/null || echo null)
migration=null
[[ -s "$migration_evidence" ]] && migration=$(jq -c . "$migration_evidence" 2>/dev/null || echo null)
jq -n --arg outcome "$outcome" --argjson status "$status" --arg sha "$source" --arg run "${GITHUB_RUN_ID:-}" \
    --argjson detail "$detail" --argjson migration "$migration" \
    '{outcome:$outcome,exitStatus:$status,sourceSha:$sha,runId:$run,detail:$detail,migration:$migration}' > "$result"
echo "Staging delivery: $outcome (exit $status)"
exit "$status"
