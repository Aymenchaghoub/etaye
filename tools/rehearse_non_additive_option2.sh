#!/usr/bin/env bash
set -euo pipefail
umask 077

# Isolated synthetic PostgreSQL 18 + Flyway rehearsal of Option 2 (D-84 step 4 prerequisite, UD-143).
# Exercises, without touching live Neon or Azure:
#   1. Baseline synthetic schema (V1..V19 equivalent on a throwaway postgres:18 container with synthetic rows).
#   2. Automatic `check_expand_only.py` gate rejecting non-additive DDL (DROP COLUMN) with exit 3.
#   3. Real `pg_dump --format=custom` backup + `pg_restore --list`, operator DDL + `flyway validate`, and
#      restoration of the backup on a simulated failure returning schema and rows intact to pre-DDL baseline.
#   4. Signing and cryptographic verification of a `version: 2` Ed25519 receipt (`verify_demo_migration_receipt.sh --version 2`).
#   5. Locked execution of `deliver_staging.sh` (blocked exit 3) vs `stage_non_additive.sh` (staged & promoted).

root=$(cd "$(dirname "$0")/.." && pwd)
pg_image=${ETAYE_REHEARSAL_PG_IMAGE:-postgres:18}
flyway_image=${ETAYE_REHEARSAL_FLYWAY_IMAGE:-flyway/flyway:12.4.0}
suffix=$$
network=etaye-opt2-rehearsal-$suffix
server=etaye-opt2-pg-$suffix
work=$(mktemp -d)
export RUNNER_TEMP=$work

cleanup() {
    docker rm -f "$server" >/dev/null 2>&1 || true
    docker network rm "$network" >/dev/null 2>&1 || true
    rm -rf -- "$work"
}
trap cleanup EXIT

pass() { echo "PASS $*"; }
fail() { echo "FAIL $*" >&2; exit 1; }

db_password=$(openssl rand -hex 16)
docker network create "$network" >/dev/null
docker run -d --name "$server" --network "$network" \
    -e POSTGRES_DB=etaye_demo_cloud -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD="$db_password" \
    -e ETAYE_OWNER_PASSWORD="$db_password" -e ETAYE_RUNTIME_PASSWORD="$db_password" -e ETAYE_IDENTITY_PASSWORD="$db_password" \
    "$pg_image" >/dev/null
for _ in $(seq 1 60); do
    docker exec "$server" pg_isready -U postgres -d etaye_demo_cloud >/dev/null 2>&1 && break
    sleep 1
done
sleep 2

psql_cmd() {
    docker exec -e PGPASSWORD="$db_password" "$server" psql -U postgres -d etaye_demo_cloud -Atc "$1"
}
flyway_cmd() {
    docker run --rm --user "$(id -u):$(id -g)" --network "$network" -v "$mig_dir:/flyway/sql:ro,z" "$flyway_image" \
        -url="jdbc:postgresql://$server:5432/etaye_demo_cloud" -user=postgres -password="$db_password" "$@" >/dev/null
}

repo=$work/repo
mig_dir=$repo/apps/api/src/main/resources/db/migration
mkdir -p "$mig_dir"
chmod 755 "$work" "$repo" "$repo/apps" "$repo/apps/api" "$repo/apps/api/src" "$repo/apps/api/src/main" "$repo/apps/api/src/main/resources" "$repo/apps/api/src/main/resources/db" "$mig_dir"
git -C "$repo" init --quiet
git -C "$repo" config user.name "Synthetic Rehearsal"
git -C "$repo" config user.email "rehearsal@example.test"

cat > "$mig_dir/V19__synthetic_baseline.sql" <<'SQL'
CREATE TABLE public.opt2_synthetic_note (
    id INT PRIMARY KEY,
    label TEXT NOT NULL,
    legacy_note TEXT
);
INSERT INTO public.opt2_synthetic_note (id, label, legacy_note)
VALUES (1, 'Synthetic Patient A', 'legacy-value-to-drop');
SQL
chmod 644 "$mig_dir/V19__synthetic_baseline.sql"
git -C "$repo" add apps
git -C "$repo" commit --quiet -m "V19 baseline"
active_sha=$(git -C "$repo" rev-parse HEAD)

flyway_cmd migrate
baseline_fingerprint=$(psql_cmd "SELECT count(*) || ':' || string_agg(label || '=' || coalesce(legacy_note,''), ',' ORDER BY id) FROM public.opt2_synthetic_note")
[[ "$baseline_fingerprint" == "1:Synthetic Patient A=legacy-value-to-drop" ]] || fail "unexpected baseline: $baseline_fingerprint"
pass "isolated PostgreSQL baseline created at V19 ($baseline_fingerprint)"

# Prepare V20 non-additive DDL (DROP COLUMN) in Git candidate commit.
cat > "$mig_dir/V20__drop_legacy_note.sql" <<'SQL'
ALTER TABLE public.opt2_synthetic_note DROP COLUMN legacy_note;
SQL
chmod 644 "$mig_dir/V20__drop_legacy_note.sql"
git -C "$repo" add apps
git -C "$repo" commit --quiet -m "V20 drop legacy_note"
candidate_sha=$(git -C "$repo" rev-parse HEAD)

# 1. Confirm automatic expand-only gate blocks V20 cleanly with exit 3.
gate_rc=0
(cd "$repo" && python3 "$root/tools/check_expand_only.py" "$active_sha" "$candidate_sha" >/dev/null 2>&1) || gate_rc=$?
[[ "$gate_rc" -eq 3 ]] || fail "expand-only gate did not reject non-additive V20 (rc=$gate_rc)"
pass "check_expand_only.py blocks V20 DROP COLUMN with exit 3"

# 2. Take custom pg_dump backup and verify pg_restore --list before DDL.
docker run --rm --user "$(id -u):$(id -g)" --network "$network" -v "$work:/backup:z" -e PGPASSWORD="$db_password" "$pg_image" \
    pg_dump -h "$server" -U postgres -d etaye_demo_cloud --format=custom --no-password --file=/backup/pre_v20.dump
docker run --rm --user "$(id -u):$(id -g)" -v "$work:/backup:z" "$pg_image" pg_restore --list /backup/pre_v20.dump >/dev/null
pass "real pg_dump custom backup created and verified via pg_restore --list"

# 3. Apply non-additive DDL via Flyway, validate, then test full backup restore to V19 before re-applying V20 cleanly.
flyway_cmd migrate
flyway_cmd validate
cols_after=$(psql_cmd "SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='opt2_synthetic_note' AND column_name='legacy_note'")
[[ "$cols_after" == "0" ]] || fail "V20 DDL did not drop legacy_note"
pass "non-additive V20 applied and validated via Flyway"

# Simulate DB recovery to pre-V20 baseline.
psql_cmd "DROP SCHEMA public CASCADE; CREATE SCHEMA public;" >/dev/null
docker run --rm --user "$(id -u):$(id -g)" --network "$network" -v "$work:/backup:z" -e PGPASSWORD="$db_password" "$pg_image" \
    pg_restore -h "$server" -U postgres -d etaye_demo_cloud --no-password --exit-on-error /backup/pre_v20.dump >/dev/null
restored_cols=$(psql_cmd "SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='opt2_synthetic_note' AND column_name='legacy_note'")
restored_fingerprint=$(psql_cmd "SELECT count(*) || ':' || string_agg(label || '=' || coalesce(legacy_note,''), ',' ORDER BY id) FROM public.opt2_synthetic_note")
[[ "$restored_cols" == "1" && "$restored_fingerprint" == "$baseline_fingerprint" ]] || fail "restore mismatch: cols=$restored_cols data=$restored_fingerprint"
pass "simulated DB failure recovery restored exact V19 schema and synthetic row"

# Re-apply V20 cleanly for signed receipt verification.
flyway_cmd migrate
flyway_cmd validate
pass "re-applied V20 cleanly and passed Flyway validate"

# 4. Issue & verify Ed25519 v2 receipt and exercise STAGING_DELIVERY_LOCK + Option 2 workflow scripts.
ssh-keygen -q -t ed25519 -N "" -f "$work/receipt_key"
pub_key=$(awk '{print $1 " " $2}' "$work/receipt_key.pub")
api_ref="ghcr.io/aymenchaghoub/etaye-api@sha256:$(printf '1%.0s' {1..64})"
web_ref="ghcr.io/aymenchaghoub/etaye-web@sha256:$(printf '2%.0s' {1..64})"
mig_ref="ghcr.io/aymenchaghoub/etaye-migrate@sha256:$(printf '3%.0s' {1..64})"
jq -n --arg sha "$candidate_sha" --arg api "$api_ref" --arg web "$web_ref" --arg mig "$mig_ref" \
    '{mode:"published",gitSha:$sha,images:{api:{reference:$api},web:{reference:$web},migrate:{reference:$mig}}}' > "$work/manifest.json"
nonce=$(openssl rand -hex 16)
now=$(date +%s)
jq -n --arg active "$active_sha" --arg cand "$candidate_sha" --arg api "$api_ref" --arg web "$web_ref" --arg mig "$mig_ref" \
    --arg nonce "$nonce" --argjson now "$now" '{
        version:2, environment:"staging", app:"ca-etaye-demo", database:"etaye_demo_cloud",
        activeSha:$active, candidateSha:$cand, activeRevision:"ca-etaye-demo--git-baseline-1",
        images:{api:$api,web:$web,migrate:$mig}, schemaBefore:["19"], schemaAfter:["19","20"],
        backupRestored:true, flywayValidated:true, compatibilityMode:"maintenance-window",
        activeCompatible:false, receiptNonce:$nonce, verifiedAt:$now
    }' > "$work/receipt.json"
ssh-keygen -Y sign -f "$work/receipt_key" -n etaye-staging-migration "$work/receipt.json"
encoded_receipt="$(base64 -w0 "$work/receipt.json").$(base64 -w0 "$work/receipt.json.sig")"

meta=$(cd "$repo" && ETAYE_MIGRATION_RECEIPT="$encoded_receipt" ETAYE_STAGING_MIGRATION_PUBLIC_KEY="$pub_key" \
    bash "$root/tools/verify_demo_migration_receipt.sh" --version 2 "$work/manifest.json" "$candidate_sha" "$active_sha" "ca-etaye-demo--git-baseline-1")
[[ "$meta" =~ ^[a-f0-9]{64}\ $nonce$ ]] || fail "unexpected receipt verifier output: $meta"
pass "Ed25519 v2 receipt cryptographically verified and bound to repo Git Flyway state"

# 5. Exercise deliver_staging.sh lock refusal vs stage_non_additive.sh against stand-in Azure CLI.
ln -s "$root/tools" "$repo/tools"
mkdir -p "$work/bin"
cat > "$work/bin/curl" <<'SH'
#!/usr/bin/env bash
echo '{"value":"token"}'
SH
cat > "$work/bin/az" <<'SH'
#!/usr/bin/env bash
[ "$1" = login ] && exit 0
method=$3; url=""; body=""
while [ $# -gt 0 ]; do case "$1" in --url) url=$2 ;; --body) body=$2 ;; esac; shift; done
case "$method:$url" in
  patch:*) case "$body" in *SourceSha*) touch "$STATE.promoted"; exit 0 ;; esac; touch "$STATE.patched" ;;
  get:*/revisions/*) cat "$REV_JSON" ;;
  get:*) if [ -e "$STATE.promoted" ]; then cat "$PROM_JSON"; elif [ -e "$STATE.patched" ]; then cat "$AFTER_JSON"; else cat "$APP_JSON"; fi ;;
esac
SH
cat > "$work/smoke.sh" <<'SH'
jq -n '{mode:"passed",authenticated:"passed"}' > "$RUNNER_TEMP/smoke-evidence.json"
SH
chmod +x "$work/bin/curl" "$work/bin/az" "$work/smoke.sh"
rev_name="ca-etaye-demo--git-${candidate_sha:0:12}-888-1"
jq -n --arg active "$active_sha" --arg api "$api_ref" --arg web "$web_ref" --arg rev "$rev_name" '{
    name:"ca-etaye-demo", location:"Belgium Central", tags:{SourceSha:$active, DeliveryLock:"true"},
    properties:{provisioningState:"Succeeded", workloadProfileName:"Consumption", latestRevisionName:$rev, latestReadyRevisionName:$rev,
    latestRevisionFqdn:($rev + ".example.azurecontainerapps.io"),
    template:{scale:{minReplicas:0,maxReplicas:1}, containers:[{name:"web",image:$web},{name:"api",image:$api}]},
    configuration:{activeRevisionsMode:"Multiple", ingress:{allowInsecure:false,
        ipSecurityRestrictions:[{name:"demo-operator",action:"Allow",ipAddressRange:"203.0.113.7/32"},{name:"operator-university",action:"Allow",ipAddressRange:"198.51.100.8/32"}],
        traffic:[{revisionName:"ca-etaye-demo--git-baseline-1",weight:100,latestRevision:false}]}}}
}' > "$work/app.json"
jq -n --arg api "$api_ref" --arg web "$web_ref" '{properties:{template:{containers:[{name:"web",image:$web},{name:"api",image:$api}]}}}' > "$work/rev.json"
jq --arg cand "$candidate_sha" --arg rev "$rev_name" '.tags.SourceSha = $cand | .properties.configuration.ingress.traffic = [{revisionName:$rev,weight:100,latestRevision:false}]' "$work/app.json" > "$work/prom.json"

guid="11111111-1111-1111-1111-111111111111"
lock_rc=0
(cd "$repo" && PATH="$work/bin:$PATH" RUNNER_TEMP="$work" ACTIONS_ID_TOKEN_REQUEST_TOKEN=t ACTIONS_ID_TOKEN_REQUEST_URL="https://t.invalid/?x=1" \
    AZURE_CLIENT_ID="$guid" AZURE_TENANT_ID="$guid" AZURE_SUBSCRIPTION_ID="$guid" GITHUB_RUN_ID=888 GITHUB_RUN_ATTEMPT=1 \
    ETAYE_STAGING_DELIVERY_LOCK=true ETAYE_STAGING_PROMOTE=true bash "$root/tools/deliver_staging.sh" "$work/manifest.json" "$candidate_sha" >/dev/null 2>&1) || lock_rc=$?
[[ "$lock_rc" -eq 3 ]] || fail "deliver_staging.sh did not halt with exit 3 under STAGING_DELIVERY_LOCK (rc=$lock_rc)"
pass "deliver_staging.sh halted cleanly at exit 3 (delivery-locked)"

(cd "$repo" && PATH="$work/bin:$PATH" RUNNER_TEMP="$work" ACTIONS_ID_TOKEN_REQUEST_TOKEN=t ACTIONS_ID_TOKEN_REQUEST_URL="https://t.invalid/?x=1" \
    AZURE_CLIENT_ID="$guid" AZURE_TENANT_ID="$guid" AZURE_SUBSCRIPTION_ID="$guid" GITHUB_RUN_ID=888 GITHUB_RUN_ATTEMPT=1 \
    STATE="$work/az" APP_JSON="$work/app.json" AFTER_JSON="$work/app.json" REV_JSON="$work/rev.json" PROM_JSON="$work/prom.json" \
    ETAYE_ARM_READ_ATTEMPTS=2 ETAYE_ARM_READ_SECONDS=0 ETAYE_STAGE_POLL_ATTEMPTS=2 ETAYE_STAGE_POLL_SECONDS=0 \
    ETAYE_SMOKE_COMMAND="bash $work/smoke.sh" ETAYE_RECEIPT_VERIFIER="bash $root/tools/verify_demo_migration_receipt.sh" \
    ETAYE_MIGRATION_RECEIPT="$encoded_receipt" ETAYE_STAGING_MIGRATION_PUBLIC_KEY="$pub_key" \
    ETAYE_STAGING_DELIVERY_LOCK=true ETAYE_NON_ADDITIVE_PROMOTE=true ETAYE_SMOKE_USER="nora@example.test" ETAYE_SMOKE_PASSWORD="synthetic-password" \
    bash "$root/tools/stage_non_additive.sh" "$work/manifest.json" "$candidate_sha" >/dev/null)
jq -e --arg nonce "$nonce" '.outcome == "staged" and .detail.mode == "promoted" and .detail.receiptNonce == $nonce and .smoke.authenticated == "passed"' \
    "$work/non-additive-delivery-evidence.json" >/dev/null || fail "Option 2 evidence invalid: $(cat "$work/non-additive-delivery-evidence.json")"
pass "Option 2 rehearsal promoted synthetic non-additive V20 release with verified v2 receipt and authenticated smoke"
