#!/usr/bin/env bash
set -euo pipefail
umask 077

# Verify a signed Ed25519 migration receipt:
# - Default / `--version 1`: legacy `deploy-demo.yml` contract (`DEMO_MIGRATION_RECEIPT` + `DEMO_MIGRATION_PUBLIC_KEY`), prints SHA-256.
# - `--version 2`: Option 2 (`stage-staging-non-additive.yml`) contract (`ETAYE_MIGRATION_RECEIPT` + `ETAYE_STAGING_MIGRATION_PUBLIC_KEY`),
#   binding target environment/app, all three digests, Git Flyway blob immutability, compatibility mode, nonce and 4h TTL; prints "<sha256> <nonce>".

receipt_version=1
if [[ "${1:-}" == "--version" ]]; then
    receipt_version=${2:?Pass 1 or 2 after --version}
    shift 2
fi

manifest=${1:?Pass the verified published manifest}
source=${2:?Pass the candidate release SHA}
active_source=${3:?Pass the currently serving release SHA}
active_revision=${4:?Pass the currently serving Azure revision}

[[ "$receipt_version" =~ ^[12]$ ]] || { echo "Unsupported receipt version flag: $receipt_version" >&2; exit 1; }
[[ "$source" =~ ^[a-f0-9]{40}$ && "$active_source" =~ ^[a-f0-9]{40}$ ]]
[[ "$active_revision" =~ ^ca-etaye-demo--[a-z0-9-]+$ ]]

if [[ "$receipt_version" == 2 ]]; then
    receipt=${ETAYE_MIGRATION_RECEIPT:-}
    public_key=${ETAYE_STAGING_MIGRATION_PUBLIC_KEY:-}
    namespace=etaye-staging-migration
else
    receipt=${DEMO_MIGRATION_RECEIPT:-}
    public_key=${DEMO_MIGRATION_PUBLIC_KEY:-}
    namespace=etaye-demo-migration
fi

[[ "${#receipt}" -le 4096 && "$receipt" =~ ^([A-Za-z0-9+/]+=*)\.([A-Za-z0-9+/]+=*)$ ]] ||
    { echo 'A signed migration receipt is required for this release.' >&2; exit 1; }
document=${BASH_REMATCH[1]}
signature=${BASH_REMATCH[2]}
key_pattern='^ssh-ed25519 [A-Za-z0-9+/]+=*$'
[[ "${#public_key}" -le 128 && "$public_key" =~ $key_pattern ]] ||
    { echo 'The migration signing public key is unavailable.' >&2; exit 1; }

proof=$(mktemp -d)
trap 'rm -r -- "$proof"' EXIT
printf '%s' "$document" | base64 --decode > "$proof/receipt.json"
printf '%s' "$signature" | base64 --decode > "$proof/receipt.sig"
printf '%s %s\n' "$namespace" "$public_key" > "$proof/allowed-signers"
ssh-keygen -Y verify -f "$proof/allowed-signers" -I "$namespace" \
    -n "$namespace" -s "$proof/receipt.sig" < "$proof/receipt.json" >/dev/null

schema_entries() {
    git ls-tree "$1:apps/api/src/main/resources/db/migration" |
        jq -Rsec '
            split("\n") | map(select(length > 0))
            | map(capture("^[^ ]+ blob (?<oid>[a-f0-9]{40})\t(?<name>.+)$"))
            | if all(.[]; .name | test("^V[0-9]+__.+\\.sql$")) then
                  map(. + {version: (.name | capture("^V(?<v>[0-9]+)__").v)})
                  | sort_by(.version | tonumber)
              else error("Unexpected managed migration filename") end'
}

if [[ "$receipt_version" == 1 ]]; then
    migrator=$(jq -er '.images.migrate.reference' "$manifest")
    [[ "$migrator" =~ ^ghcr\.io/aymenchaghoub/etaye-migrate@sha256:[a-f0-9]{64}$ ]]
    before=$(schema_entries "$active_source" | jq -c '[.[].version]')
    after=$(schema_entries "$source" | jq -c '[.[].version]')
    now=$(date +%s)
    jq -es --arg candidate "$source" --arg active "$active_source" --arg revision "$active_revision" \
        --arg migrator "$migrator" --argjson before "$before" --argjson after "$after" --argjson now "$now" '
        length == 1 and (.[0] |
        .version == 1 and .database == "etaye_demo_cloud" and
        .candidateSha == $candidate and .activeSha == $active and .activeRevision == $revision and
        .migrator == $migrator and
        ($before | length) > 0 and ($after | length) > 0 and
        .schemaBefore == $before and .schemaAfter == $after and
        .backupRestored == true and .flywayValidated == true and .activeCompatible == true and
        (.verifiedAt | type == "number") and .verifiedAt <= $now and .verifiedAt >= ($now - 86400))
    ' "$proof/receipt.json" >/dev/null
    sha256sum < "$proof/receipt.json" | cut -d' ' -f1
    exit 0
fi

[[ "$source" != "$active_source" ]] || { echo 'Candidate SHA must match an unpromoted target (candidateSha == activeSha refused).' >&2; exit 1; }
git merge-base --is-ancestor "$active_source" "$source" ||
    { echo 'Active SHA is not an ancestor of candidate SHA.' >&2; exit 1; }

api=$(jq -er '.images.api.reference' "$manifest")
web=$(jq -er '.images.web.reference' "$manifest")
migrator=$(jq -er '.images.migrate.reference' "$manifest")
for image in "$api:api" "$web:web" "$migrator:migrate"; do
    ref=${image%:*}
    kind=${image##*:}
    [[ "$ref" =~ ^ghcr\.io/aymenchaghoub/etaye-${kind}@sha256:[a-f0-9]{64}$ ]] ||
        { echo "Unexpected $kind image reference in the published manifest." >&2; exit 1; }
done

before_entries=$(schema_entries "$active_source")
after_entries=$(schema_entries "$source")
# Ensure zero modified/deleted V1..Vn files and monotonic forward additions beyond active schema.
jq -en --argjson before "$before_entries" --argjson after "$after_entries" '
    ($before | length) > 0 and ($after | length) > ($before | length) and
    (($before | map(.version) | unique | length) == ($before | length)) and
    (($after | map(.version) | unique | length) == ($after | length)) and
    ($after[0:($before | length)] == $before) and
    (($before | map(.version | tonumber) | max) < ($after[($before | length):] | map(.version | tonumber) | min))
' >/dev/null || { echo 'Previously applied Flyway migrations were altered or did not advance monotonically.' >&2; exit 1; }

before=$(jq -c '[.[].version]' <<<"$before_entries")
after=$(jq -c '[.[].version]' <<<"$after_entries")
now=$(date +%s)
jq -es --arg candidate "$source" --arg active "$active_source" --arg revision "$active_revision" \
    --arg api "$api" --arg web "$web" --arg migrate "$migrator" \
    --argjson before "$before" --argjson after "$after" --argjson now "$now" '
    length == 1 and (.[0] |
    .version == 2 and
    .environment == "staging" and
    .app == "ca-etaye-demo" and
    .database == "etaye_demo_cloud" and
    .candidateSha == $candidate and .activeSha == $active and .activeRevision == $revision and
    (.images | type == "object" and (keys | sort) == ["api", "migrate", "web"] and
        .api == $api and .web == $web and .migrate == $migrate) and
    .schemaBefore == $before and .schemaAfter == $after and
    .backupRestored == true and .flywayValidated == true and
    ((.compatibilityMode == "n-1-compatible" and .activeCompatible == true) or
     (.compatibilityMode == "maintenance-window" and .activeCompatible == false)) and
    (.receiptNonce | type == "string") and (.receiptNonce | test("^[A-Za-z0-9_-]{16,64}$")) and
    (.verifiedAt | type == "number") and .verifiedAt <= $now and .verifiedAt >= ($now - 14400))
' "$proof/receipt.json" >/dev/null

digest=$(sha256sum < "$proof/receipt.json" | cut -d' ' -f1)
nonce=$(jq -er '.receiptNonce' "$proof/receipt.json")
printf '%s %s\n' "$digest" "$nonce"
