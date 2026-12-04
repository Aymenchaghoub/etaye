# Pre-retirement live validation plan — Option 2 before D-84 Step 4

Status: **Prepared with Option 2 implementation (`UD-143`, 2026-12-04); NO live non-additive Neon migration authorized.**

Before [D-84](../planning-artifacts/deferred-work.md) Step 4 deletes `.github/workflows/deploy-demo.yml` and Step 5 removes the `demo` environment/Azure credential, live staging evidence must prove [`.github/workflows/stage-staging-non-additive.yml`](../../.github/workflows/stage-staging-non-additive.yml) and `STAGING_DELIVERY_LOCK` on `main` without endangering `staging.etaye.app`, `STAGING_PROMOTE=true`, or existing rollback revisions (`N` / `N-1`).

## 1. Non-destructive live validation path (Recommended first step — no schema mutation)

Because `rehearse_non_additive_option2.sh` already exercises real PostgreSQL 18 `DROP COLUMN`, `pg_dump --format=custom`, `pg_restore` full schema/data recovery, `flyway migrate`/`validate`, and Ed25519 v2 receipt verification in isolated synthetic containers, the recommended live proof on GitHub + Azure avoids unnecessary schema alteration on Neon:

1. **Preconditions:** Confirm Option 2 PR is merged to `main`, `deliver-staging.yml` stays green on `main`, `STAGING_PROMOTE=true` holds, and `ca-etaye-demo` retains two healthy volume-free revisions.
2. **Configure public verifying key:** Aymen generates/uses his workstation `receipt-signing-key` (`ed25519`, private key never leaves workstation) and sets `STAGING_MIGRATION_PUBLIC_KEY` in GitHub environment `staging`.
3. **Prove `STAGING_DELIVERY_LOCK` live (positive & negative, zero schema change):**
   - Run `bash tools/staging_delivery_lock.sh acquire` and confirm `LOCKED (GitHub=true, Azure=true)` with `0` active runs.
   - Manually dispatch `deliver-staging.yml` (`rollback_drill=false`): confirm `stage` halts with `outcome: "not-staged"`, `exitStatus: 3`, `reason: "delivery-locked"`, touching neither Neon nor Azure revisions/traffic.
   - Run `bash tools/staging_delivery_lock.sh status` to verify coherence.
4. **Prove Option 2 fail-closed guards live (negative dispatch without schema change):**
   - Dispatch `stage-staging-non-additive.yml` against a real `main` release run ID with an **invalid/unsigned receipt string** -> verify `stage` fails closed before any `az` revision mutation (`activeRevision` at 100% and `SourceSha` unchanged).
   - Run `bash tools/staging_delivery_lock.sh release` and confirm `UNLOCKED` and live `https://staging.etaye.app` (`200/200/401/301`).
   - Dispatch `stage-staging-non-additive.yml` while **unlocked** (even with any receipt) -> confirm `exit 3`, `reason: "delivery-lock-required"`.

## 2. Mandatory positive end-to-end Option 2 live validation before deleting `deploy-demo.yml`

Section 1 proves the refusal gates (`delivery-locked`, invalid receipt, `delivery-lock-required`) without altering Neon. Before D-84 Step 4 permanently removes `deploy-demo.yml`, **at least one positive end-to-end live run of `stage-staging-non-additive.yml`** (staging with a valid Ed25519 v2 receipt, `candidate` authenticated smoke passing, promotion/cleanup verified) is mandatory so the replacement is never retired on negative proofs alone:

- **Mandatory separate HTML validation gate (if Neon DDL is executed):** Because Option 2 receipt verification requires monotonic forward growth in `apps/api/src/main/resources/db/migration` (`max(before) < min(after)`), executing a real harmless/reversible DDL migration (`V20` + rollback `V21` or DB restore plan) on Neon staging **must not proceed without a dedicated HTML review page** (built with Étaye tokens) explicitly approved by Aymen beforehand, specifying:
  1. The exact harmless reversible DDL (`V20` migration diff, synthetic-only impact, and rollback `V21` or DB restore plan);
  2. Fresh `pg_dump --format=custom` backup creation + `pg_restore --list` + isolated restore verification before DDL;
  3. Neon 6-hour point-in-time branch restore readiness (`D-81` remains manual fallback);
  4. Lock acquisition window (`tools/staging_delivery_lock.sh acquire`), manual `V20` execution + `flyway validate`, Ed25519 v2 receipt generation (`receiptNonce`, `4h` TTL), `stage-staging-non-additive.yml` dispatch (`promote=false` first, then `promote=true` with authenticated smoke), and explicit lock release (`tools/staging_delivery_lock.sh release`).

## 3. Scope boundaries preserved until explicit Step 4 / Step 5 authorizations

- `deploy-demo.yml`, `demo`, `github-demo`, and legacy Azure identities/roles remain in place until Step 4 and Step 5 approvals.
- `D-80`, `D-81`, and `D-85` remain open and unclosed without separate live evidence.
- `STAGING_PROMOTE=true`, `staging.etaye.app`, certificate `etaye-staging-20261203`, both `/32` operator allow rules, `Multiple` mode, `D-34`, `M3`, and `development_authorized = false` remain unchanged.
