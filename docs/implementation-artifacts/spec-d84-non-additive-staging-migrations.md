# Specification — Dedicated manual staging workflow for non-additive migrations (D-84 Step 4 / Option 2)

Status: **Implemented under `UD-143` (2026-12-04) on Option 2 branch/PR; awaiting PR review/merge and [pre-retirement live validation](d84-step4-live-validation-plan.md) before D-84 Steps 4–5.** No `deploy-demo.yml` or `demo` removal and no real Neon non-additive DDL has run.

## 1. Goal and non-goals

Replace `deploy-demo.yml`'s non-additive migration path before executing Steps 4 and 5 of [D-84](../planning-artifacts/deferred-work.md) (`cloud-demo-runbook.md`), so `deliver-staging.yml` remains strictly additive-only (`check_expand_only.py`) while rare non-additive DDL (`DROP`, `RENAME`, type change, `SET NOT NULL`, non-`PUBLIC` privilege changes) can still reach `staging` safely.

**Non-goals:** No new database secrets or write jobs added to automatic `push` workflows; no change to production (`PROD_ACTIVATED` stays unset); no resolution claim for `D-80`, `D-81`, or `D-85`; no implementation without separate written authorization.

## 2. Current signed-receipt analysis (`deploy-demo.yml` + `verify_demo_migration_receipt.sh`)

### Guarantees preserved from the existing design
- Operator signs `receipt.json` locally using an offline Ed25519 SSH signing key (`receipt-signing-key`, outside Git/GitHub/Azure); GitHub holds only the public verifying key.
- `ssh-keygen -Y verify` validates cryptographic signature, namespace (`etaye-demo-migration`), `version`, database name (`etaye_demo_cloud`), `candidateSha`, `activeSha`, `activeRevision`, `schemaBefore`, `schemaAfter`, `backupRestored == true`, `flywayValidated == true`, `activeCompatible == true`, and bounded `verifiedAt` age.
- `check_expand_only.py` blocks non-additive changes inside `deliver-staging.yml` with exit status `3` (`migration-not-additive`) before touching Neon or Azure.

### Limits identified in the current mechanism
1. **Incomplete digest & target binding:** `verify_demo_migration_receipt.sh` binds `images.migrate.reference`, but does not bind `images.api.reference`, `images.web.reference`, target environment (`staging`), or target app (`ca-etaye-demo`).
2. **24h pre-promotion replay window:** Within 24h before `SourceSha` moves, a receipt does not carry a unique `receiptNonce` or check `activeSha != candidateSha`.
3. **Double build requirement:** `deploy-demo.yml` requires `.path == ".github/workflows/release.yml"`, forcing a manual `release.yml` publish instead of consuming verified `deliver-staging.yml` artifacts.
4. **Separate concurrency group & zero candidate smoke:** `etaye-demo-delivery` can overlap `etaye-staging-delivery`, and `deploy-demo.yml` stages at 0% without running `smoke_staging.sh` / `smoke_authenticated.py`.

## 3. Target Option 2 design

### 3.1 Trigger, permissions, and identity
- **Workflow:** Dedicated manual file `.github/workflows/stage-staging-non-additive.yml`, triggered exclusively by `workflow_dispatch` on protected `main` (`if: github.ref == 'refs/heads/main' && github.ref_protected`).
- **Inputs:**
  - `release_run` (`string`, required): protected-`main` `release.yml` run ID (`conclusion == "success"`) or `deliver-staging.yml` run ID whose `Publish the verified candidate to GHCR` and `Verify the published release again` jobs both completed with `conclusion == "success"` (even when `stage` exited `3` with `migration-not-additive`) matching `source_sha`.
  - `source_sha` (`string`, required): full 40-hex commit SHA on `main`.
  - `migration_receipt` (`string`, required): base64-encoded `document.signature` Ed25519 receipt.
  - `promote` (`boolean`, default `false`): explicit opt-in to switch 100% traffic after authenticated smoke passes (otherwise stages at 0% with `candidate` smoke only).
- **Minimal GitHub permissions:** Workflow top-level `permissions: { contents: read }`.
  - `verify` job (no environment): `{ contents: read, actions: read, attestations: read }`.
  - `stage` job (`environment: staging`): `{ contents: read, id-token: write }`. No repository secrets; reuses `id-etaye-staging-delivery` (`Etaye Demo Revision Publisher` scoped strictly to `ca-etaye-demo`), `STAGING_SMOKE_USER`/`STAGING_SMOKE_PASSWORD` only for authenticated smoke, and variable `STAGING_MIGRATION_PUBLIC_KEY` in `staging` (no `STAGING_DB_ADMIN_URL` write path needed when DDL ran under operator control, or optional read-only `flyway info`/`validate` confirmation).
- **Shared concurrency:** `concurrency: { group: etaye-staging-delivery, cancel-in-progress: false }`, identical to `deliver-staging.yml` and `verify-staging-database.yml`.
- **Policy enforcement:** Dedicated policy module (mirroring `delivery_workflow_policy.py` and `database_verify_policy.py`) pinning every job, environment, permission, concurrency group, and SHA-256 script digest in `tools/check_workflow_policy.py`, plus `RESERVED_ENVIRONMENTS["staging"]` registration and `infra/azure/secrets-manifest.json` updates.

### 3.2 Manual workstation migration window protection (outside GitHub Actions)

**Verification finding on `STAGING_MIGRATE` (2026-12-04):** Suspending `STAGING_MIGRATE` alone does **not** protect the full manual workstation migration window against concurrent deliveries:
- In `tools/stage_azure_demo.sh:125`, whenever `git diff --quiet "$active_source" "$source" -- apps/api/src/main/resources/db` returns true (for example, an API/Web/infra push to `main` with no DB migration diff, or a manual `deliver-staging.yml` dispatch), `stage_azure_demo.sh` skips `migration_begin` and **never checks `ETAYE_STAGING_MIGRATE`** (`tools/migrate_lib.sh:270`).
- Even with `STAGING_MIGRATE` deleted/false, an automatic `deliver-staging.yml` run without DB changes stages a candidate, runs smoke tests against the live Neon database during the operator's manual DDL, and—with `STAGING_PROMOTE=true`—promotes a new `activeRevision` and updates `Tags.SourceSha`, racing with the operator DDL and invalidating the signed receipt's `activeSha`/`activeRevision`.

**Simple, reliable lock required before Option 2 implementation:**
1. **Mandatory delivery lock variable (`STAGING_DELIVERY_LOCK`):** Add an explicit GitHub `staging` environment variable `STAGING_DELIVERY_LOCK` read by `deliver-staging.yml` (`tools/stage_azure_demo.sh` in `migrate` mode right at entry, **before** any DB check, Azure PATCH, smoke test, or `STAGING_PROMOTE` traffic switch). When `STAGING_DELIVERY_LOCK=true`, `deliver-staging.yml` halts unconditionally with exit status `3` (`mode: "not-staged", reason: "delivery-locked"`), even when `apps/api/src/main/resources/db` has no diff. Only Option 2 (`stage-staging-non-additive.yml`) proceeds while `STAGING_DELIVERY_LOCK=true` (reusing `etaye-staging-delivery` concurrency).
2. **Operator window sequence:**
   - Enable the lock first: `gh variable set STAGING_DELIVERY_LOCK --env staging --repo Aymenchaghoub/etaye --body true`.
   - Confirm no workflow in `etaye-staging-delivery` (`deliver-staging.yml`, `verify-staging-database.yml`) is `in_progress` or `queued` (`gh run list`), closing any race for runs started before setting the lock.
   - Execute manual backup rehearsal + Neon DDL + `flyway validate`, sign the `version: 2` receipt, and dispatch `stage-staging-non-additive.yml`.
   - Once `stage-staging-non-additive.yml` promotes `SourceSha` to `source_sha` (or if aborted safely), remove the lock (`gh variable delete STAGING_DELIVERY_LOCK --env staging --repo Aymenchaghoub/etaye`).

### 3.3 Receipt contract (`version: 2`), binding, and replay protection
Signed `receipt.json` must validate against `STAGING_MIGRATION_PUBLIC_KEY` and bind:
- `version == 2`, `environment == "staging"`, `app == "ca-etaye-demo"`, `database == "etaye_demo_cloud"`.
- `candidateSha == source_sha`, `activeSha == live Tags.SourceSha`, `activeRevision == live 100%-weight revisionName`, requiring `candidateSha != activeSha` and `git merge-base --is-ancestor activeSha candidateSha`.
- `images`: exact digest references `{ api, web, migrate }` equal to `published-manifest.json`.
- `schemaBefore` and `schemaAfter`: exact ordered Flyway versions from Git at `activeSha` and `candidateSha`, verifying `schemaAfter` only adds monotonic forward version(s) and **zero previously applied `V1..Vn` files were modified or removed**.
- `backupRestored == true`, `flywayValidated == true`.
- `compatibilityMode`: enum `"n-1-compatible"` (`activeCompatible == true`) or `"maintenance-window"` (explicit maintenance acknowledgment when DDL intentionally breaks active `activeRevision`).
- `receiptNonce`: unique UUIDv4/hex identifier, plus `verifiedAt` within bounded TTL (`<= 14400` seconds / 4 hours, rejecting future timestamps).
- **Replay prevention:** As soon as traffic switches to `candidateSha`, Azure `Tags.SourceSha` and `activeRevision` change, permanently invalidating the receipt. In addition, refusing `candidateSha == activeSha` prevents re-running an old promotion receipt, and `smoke_staging.sh` / evidence records `migrationReceiptSha256` and `receiptNonce` in `staging-delivery-evidence-<attempt>`.

### 3.4 Backup/restore, N-1 compatibility, and rollback vs database recovery
- **Backup verification:** Before executing non-additive DDL on Neon, the operator takes/verifies a fresh local `pg_dump` and tests restoration + upgrade on an isolated Postgres/branch copy (`backupRestored == true`), and confirms Neon's 6h point-in-time branch history is available. This keeps Option 2 independent of `D-81` (automated Neon in-place restore via CI).
- **N-1 compatibility (`D-80` boundary):** Prefer expand/contract across releases (`n-1-compatible`: prove current `activeRevision` API image passes authenticated smoke/read checks against the upgraded isolated copy before signing). Where a breaking contract step is unavoidable, require explicit maintenance mode (`maintenance-window` + operator pause notice) rather than falsely asserting `activeCompatible: true`.
- **Application rollback vs database restore (strict separation):**
  - If `compatibilityMode == "n-1-compatible"` and smoke or post-switch checks fail: application rollback (`az containerapp ingress traffic set` + `SourceSha` back to `activeRevision`) restores service without DB restore.
  - Once incompatible DDL has executed on Neon: switching container traffic back to `activeRevision` **cannot** repair the schema; recovery requires restoring Neon from the verified backup / Neon history to `schemaBefore` and keeping/restoring `activeRevision`.

### 3.5 Automatic pipeline integrity & Flyway immutability
- `deliver-staging.yml` (`tools/stage_azure_demo.sh` with `ETAYE_MIGRATION_GATE=migrate`) receives **zero receipt input and zero expand-only bypass**; `tools/check_expand_only.py` always rejects non-additive DDL (`exit 3`).
- Both `check_expand_only.py` and the Option 2 receipt validator forbid modifying, deleting, or renaming any already-applied `V*__*.sql` migration file.

### 3.6 Smoke checks and explicit promotion
- Candidate revision is staged at `0%` with `ETAYE_CANDIDATE_INGRESS_HOST` and verified via `tools/smoke_staging.sh` + `tools/smoke_authenticated.py` (`ci-runner-*` + `candidate` label + clean ingress guard checks).
- Traffic moves to `100%` + `Tags.SourceSha` ONLY when `promote=true` was explicitly chosen at manual dispatch AND all smoke + ingress checks pass (failing back to `activeRevision` if switch/read-back fails).

## 4. Acceptance tests and live proof required before Step 4 deletes `deploy-demo.yml`

1. **Policy & guard-rail unit tests:** Mutation suite on `stage-staging-non-additive.yml` (triggers, permissions, environment `staging`, concurrency `etaye-staging-delivery`, SHA-256 pinned steps, zero DB write secrets, `actionlint`, `zizmor`, `secrets-manifest.json`, `secrets-rotation.md`).
2. **Receipt & staging negative tests (fixtures):** Expired TTL (`> 4h`), invalid Ed25519 signature, wrong `environment` / `app` / `candidateSha` / `activeSha` / `activeRevision`, mismatched `api` or `web` or `migrate` digest, modified existing `V*__*.sql`, missing `backupRestored`/`flywayValidated`, invalid `compatibilityMode`, replay attempt (`candidateSha == activeSha`), and verification that `deliver-staging.yml` still halts at `exit 3` on non-additive SQL.
3. **Non-destructive Option 2 live validation (`D-84` Step 4 prerequisite):** Option 2 (`stage-staging-non-additive.yml`, `STAGING_DELIVERY_LOCK`, Ed25519 v2 receipts, and isolated PostgreSQL 18 + Flyway rehearsal `tools/rehearse_non_additive_option2.sh`) is implemented on its review PR (`UD-143`). Follow the [pre-retirement live validation plan](d84-step4-live-validation-plan.md) before authorizing Step 4 (`deploy-demo.yml` removal) and Step 5 (`demo` environment removal); no real Neon non-additive DDL is authorized without a separate HTML validation gate.
