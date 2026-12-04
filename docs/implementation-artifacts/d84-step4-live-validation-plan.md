# Pre-retirement live validation plan — Option 2 before D-84 Step 4

Status: **Part 1 non-destructive live validation completed (`2026-12-04`); Option P1 decided (`UD-144`) — NO artificial `V20`/`V21` migration on `main` and NO live non-additive Neon migration authorized.**

Before [D-84](../planning-artifacts/deferred-work.md) Step 4 deletes `.github/workflows/deploy-demo.yml` and Step 5 removes the `demo` environment/Azure credential, live staging evidence must prove [`.github/workflows/stage-staging-non-additive.yml`](../../.github/workflows/stage-staging-non-additive.yml) and `STAGING_DELIVERY_LOCK` on `main` without endangering `staging.etaye.app`, `STAGING_PROMOTE=true`, or existing rollback revisions (`N` / `N-1`).

## 1. Non-destructive live validation path — EXECUTED (2026-12-04)

Because `rehearse_non_additive_option2.sh` already exercises real PostgreSQL 18 `DROP COLUMN`, `pg_dump --format=custom`, `pg_restore` full schema/data recovery, `flyway migrate`/`validate`, and Ed25519 v2 receipt verification in isolated synthetic containers, the live non-destructive proofs were executed on `main` (`a781acf`, followed by `0a74665` after PR #173):

1. **Public verifying key configured:** Existing operator Ed25519 public key (`DEMO_MIGRATION_PUBLIC_KEY` / `~/.config/etaye/secrets/etaye-demo-migration-signing-key.pub`) set as `STAGING_MIGRATION_PUBLIC_KEY` in GitHub `staging` (private key untouched/unprinted).
2. **Live bug caught & fixed (`PR #173`):** During the first locked test (`47336574719`), `az rest --method patch` in `staging_delivery_lock.sh` replaced `.tags` wholesale and stripped `SourceSha`, causing `47336574719` to fail at `exit 5` before reaching `verify_demo_migration_receipt.sh`. Fixed in [PR #173](https://github.com/Aymenchaghoub/etaye/pull/173) (`0a74665`) by reading and merging existing `.tags` (`acquire`, `release`, and `switch_traffic`). Post-merge run [`47341402334`](https://github.com/Aymenchaghoub/etaye/actions/runs/47341402334) (`0a74665`, 5/5 jobs) followed by `staging_delivery_lock.sh acquire` and `release` from `main` confirmed `LOCKED` (`DeliveryLock=true`, `SourceSha=0a7466567f781386c72304ebb4da7cc69c980d43`), then `UNLOCKED` (GitHub `STAGING_DELIVERY_LOCK` absent `404`, Azure `DeliveryLock=false`, `SourceSha=0a7466567f781386c72304ebb4da7cc69c980d43`, domain/cert/2 `/32` rules/rollback revisions intact).
3. **Refusal proofs executed at exact intended guardrails (zero schema/revision/traffic change):**
   - **Automatic delivery under lock (`deliver-staging.yml` #47336827274):** `Decide`, `Build`, `Publish`, `Verify` passed; `Stage` halted at `exitStatus: 3` (`outcome: "not-staged"`, `detail.reason: "delivery-locked"`) before `az login` or Neon.
   - **Invalid/rogue Ed25519 v2 receipt under lock (`stage-staging-non-additive.yml` #47338308410, `SourceSha` intact):** `verify` passed; `stage` reached `verify_demo_migration_receipt.sh --version 2` and failed with **`exit 255`** (`ssh-keygen -Y verify` signature mismatch against `STAGING_MIGRATION_PUBLIC_KEY`).
   - **Read-only DB check (`verify-staging-database.yml` #47338577181):** passed (`flywayVersion: 19`, `no failed migration: true`).
   - **Unlocked Option 2 workflow (`stage-staging-non-additive.yml` #47338836484):** halted at `exitStatus: 3` (`outcome: "not-staged"`, `detail.reason: "delivery-lock-required"`) before `az login`.
   - **Unlocked normal delivery recovery (`deliver-staging.yml` #47339149584):** passed 5/5 jobs with 11/11 authenticated smoke checks and zero residual CI rules; `https://staging.etaye.app` returned `HTTP 200`.
   - **Coverage distinction for concurrent paths:** `deliver-staging.yml` automatic refusal and `verify-staging-database.yml` serialization are proven live; `deliver-staging.yml` (`rollback_drill=true`) lock block and `deploy-demo.yml` (`stage=true`) `check_azure_lock` (`exit 3`, `delivery-locked`) are proven in unit/fixture tests (`tools/test_stage_azure_demo.py`) and code inspection, while `deploy-demo.yml` is additionally gated on `demo` `required_reviewers` (verified via GitHub API) and `staging_delivery_lock.sh` lock checks.

## 2. Option P1 decision — Defer positive live run until the first genuine non-additive migration (UD-144)

Per Aymen's decision on [the positive-validation review page](../design/reviews/2026-12-04-d84-option2-positive-validation-review.html), **Option P1** is adopted:
- Because `verify_demo_migration_receipt.sh --version 2` strictly requires at least one new immutable Flyway migration `> V19` on protected `main`, **no artificial `V20`/`V21` migration will be added solely to test the pipeline**.
- **At least one positive end-to-end live run of `stage-staging-non-additive.yml`** (`promote=false` followed by `promote=true`, authenticated smoke passing) remains **mandatory before D-84 Step 4 deletes `deploy-demo.yml`** (`D-84.4` and `D-84.5` stay explicitly open until then), and any live Neon DDL requires Aymen's explicit prior authorization on a dedicated HTML review page covering `pg_dump --format=custom`, isolated restore verification, Neon 6-hour PITR readiness, lock window (`acquire`/`release`), and rollback/recovery steps.

## 3. Scope boundaries preserved until explicit Step 4 / Step 5 authorizations

- `deploy-demo.yml`, `demo`, `github-demo`, and legacy Azure identities/roles remain in place until Step 4 and Step 5 approvals.
- `D-80`, `D-81`, and `D-85` remain open and unclosed without separate live evidence.
- `STAGING_PROMOTE=true`, `staging.etaye.app`, certificate `etaye-staging-20261203`, both `/32` operator allow rules, `Multiple` mode, `D-34`, `M3`, and `development_authorized = false` remain unchanged.
