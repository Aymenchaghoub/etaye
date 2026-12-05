# Phase 0 Packet — D-34 Idempotency Receipt Lifecycle & M3 Generalization

Status: **A2 and S1 approved and D-34 individually authorized on 2026-12-04.** See [UD-146](../planning-artifacts/decisions-assumptions.md#d-34-phase-0-approval-and-delivery-authorization--2026-12-04) and the [implementation spec](spec-d-34-idempotency-receipt-lifecycle.md). Sections 1–8 preserve the Phase 0 observations and alternatives. The additive decision and actual verification evidence are below.
Scope sources: [ADR-015](../decisions/ADR-015-idempotency-receipt-lifecycle.md) ([UD-106](../planning-artifacts/decisions-assumptions.md#d-34-idempotency-receipt-lifecycle--2026-12-01)), [deferred-work D-34 / D-72 / D-73](../planning-artifacts/deferred-work.md), [story-delivery-order M3](../planning-artifacts/story-delivery-order.md#m3--preparation-and-brief), [ARCHITECTURE-SPINE](../planning-artifacts/architecture/ARCHITECTURE-SPINE.md), [data-model](../planning-artifacts/data-model.md), [test-strategy](../test-artifacts/test-strategy.md), [openapi.yaml](../contracts/openapi.yaml), [tools/check_expand_only.py](../../tools/check_expand_only.py).

## 1. Sources Read (Verified on `main` `626fcdf`)

- **Decisions & planning:** `ADR-015-idempotency-receipt-lifecycle.md` (1–39), `decisions-assumptions.md` (`UD-105`, `UD-106`, `UD-110`, `UD-144`, `UD-145`), `deferred-work.md` (`D-34`, `D-72`, `D-73`), `story-delivery-order.md`, `business-rules.md`, `access-matrix.md`, `data-model.md`, `ARCHITECTURE-SPINE.md`, `test-strategy.md`, `docs/design/coverage.csv`.
- **Database migrations & seed resets:** `V1__initial_schema.sql` (116–132, 217–248), `V16__appointment_booking.sql` (53–59), `V18__appointment_cancellation.sql` (16–20), `V19__appointment_attendance.sql` (13–27), demo resets `V5`/`V10`/`V12`/`V14`/`V17` (`TRUNCATE ... public.idempotency_receipt ...`).
- **Application code & tests:** `IdempotencyService.java` (1–206), `PatientService.java` (67–166), `SchedulingService.java` (118, 203–376), `GlobalExceptionHandler.java` (157), `PracticeIsolationTest.java` (81–230), `BookingHttpTest.java` (106–466), `CancellationHttpTest.java` (97–287), `PatientSearchAndRegistrationHttpTest.java` (473–479), `PatientCarrierOperationsHttpTest.java` (365–1970).
- **Contract & CI gate:** `docs/contracts/openapi.yaml` (`IdempotencyKey` component & operation descriptions), `tools/check_expand_only.py` (1–171).

## 2. Current Implementation State

1. **Schema (`V1`, `V16`, `V18`, `V19`):**
   - Table `public.idempotency_receipt`: `(id, practice_id, actor_id, operation, key_digest, body_hash, response_resource, outcome, created_at, expires_at)` from `V1`, extended with `response_appointment` (`V16`), `response_version`, `response_recorded_at` (`V19`).
   - Unique key: `uq_idempotency_receipt UNIQUE (actor_id, practice_id, operation, key_digest)`.
   - Constraints:
     - `fk_idempotency_receipt_patient FOREIGN KEY (practice_id, response_resource) REFERENCES patient(practice_id, id) ON DELETE RESTRICT` (`V1`).
     - `fk_idempotency_receipt_appointment FOREIGN KEY (practice_id, response_appointment) REFERENCES public.appointment(practice_id, id)` (`V16`, implicit `NO ACTION`).
     - `ck_idempotency_receipt_scheduling_target`: enforces `response_appointment IS NOT NULL AND response_resource IS NULL` for the 6 scheduling operations (`bookAppointment`, `bookOwnAppointment`, `cancelAppointment`, `cancelOwnAppointment`, `appointmentCheckIn`, `appointmentComplete`), and `response_appointment IS NULL` for everything else (`V19`).
     - `ck_idempotency_receipt_attendance_outcome`: enforces `response_version > 0 AND response_recorded_at IS NOT NULL` for `appointmentCheckIn` / `appointmentComplete` and `NULL` for others (`V19`).
   - Isolation & grants: `FORCE ROW LEVEL SECURITY` using `practice_id = NULLIF(current_setting('etaye.practice_id', true), '')::uuid`; `etaye_runtime` holds `SELECT, INSERT` only (`PracticeIsolationTest.java:183`); `etaye_identity` holds `REVOKE ALL`.
2. **Runtime behavior (`IdempotencyService.java`):**
   - Locks transaction via `SELECT pg_advisory_xact_lock(sha256(actorId:practiceId:operation:keyDigest))` (`acquireLock`).
   - Computes length-prefixed SHA-256 canonical body hash via `computeCanonicalBodyHash` (unsalted SHA-256 accepted for synthetic data until `D-72`).
   - Queries `idempotency_receipt` **without checking `expires_at`**: identical `body_hash` replays prior outcome regardless of age (`BookingHttpTest.java:143, 267` explicitly pin expired replay today); differing `body_hash` raises `IdempotencyConflictException` (`409`).
   - Persists `expires_at = CURRENT_TIMESTAMP + INTERVAL '24 hours'` (transaction start time, inconsistent with `clock_timestamp()` used in `appointment` and tests).
   - Eight operations currently store receipts in `idempotency_receipt`: `createPatient`, `registerSchedulingPatient`, `bookAppointment`, `bookOwnAppointment`, `cancelAppointment`, `cancelOwnAppointment`, `appointmentCheckIn`, `appointmentComplete`. *(Invitation activation and recovery use dedicated activation/recovery tokens in `V3` / `InvitationController` outside `idempotency_receipt`.)*

## 3. Observed Limitations & Real M3 Requirements

1. **M3 schema barrier:** Any M3 idempotent write (e.g. Story `4.5` visit preparation submission/acknowledgement, Story `5.2` bounded brief generation/acknowledgement, M4 `6.x` consultation/report) has `operation` outside the 6 scheduling operations. Under `ck_idempotency_receipt_scheduling_target` (`V19`), `response_appointment` must be `NULL`, leaving only `response_resource` — which `fk_idempotency_receipt_patient` constrains to `patient(practice_id, id)`. Therefore **no M3 non-patient resource can currently persist a receipt** without a schema change.
2. **No expiry enforcement or purge privilege:** Expired receipts replay indefinitely; `etaye_runtime` lacks `DELETE` (or a bounded delete function) and `PracticeIsolationTest.java:183` asserts `Set.of("SELECT", "INSERT")`.
3. **Clock mismatch & boundary precision:** `INSERT` uses `CURRENT_TIMESTAMP` (transaction start) while scheduling/tests use `clock_timestamp()`. ADR-015 requires fixing one clock (`clock_timestamp()`) and exact boundary operator (`expires_at <= clock_timestamp()`).
4. **Missing indexes:** No index exists on `expires_at` (for future `D-73` batch purge), `(practice_id, response_resource)`, or `(practice_id, response_appointment)` (relevant for `D-73` / future erasure `ON DELETE RESTRICT` checks).
5. **Dual response columns:** `response_resource` + `response_appointment` + future M3 resources risk per-epic migration churn unless a generic resource target (`type` + `id` + optional version/status/payload metadata) is adopted now.

## 4. Target Lifecycle Specification (ADR-015 / UD-106)

1. **24-hour window (`IDEMPOTENCY_TTL = 24h`):** Named constant in `IdempotencyService` and SQL `expires_at = clock_timestamp() + INTERVAL '24 hours'` so creation and lookup use the identical PostgreSQL clock (`clock_timestamp()`). Expired criterion: `expires_at <= clock_timestamp()`.
2. **Concurrency & locking strategy:**
   - Caller enters practice-scoped transaction (`PracticeTransaction.execute`, setting `etaye.practice_id`), rechecks capability/access as domain services require, and calls `acquireLock(practiceId, actorId, operation, keyDigest)` (`pg_advisory_xact_lock`).
   - Inside that lock, lookup reads `(id, body_hash, expires_at, ...)` **scoped by `practice_id`, `actor_id`, `operation`, `key_digest`** under `FORCE RLS`.
   - If present and `expires_at > clock_timestamp()` (active):
     - Same `body_hash` → return replayed result (rechecking current read authorization in caller).
     - Different `body_hash` → throw `IdempotencyConflictException` (`409 IDEMPOTENCY_CONFLICT`).
   - If present and `expires_at <= clock_timestamp()` (expired):
     - Delete ONLY that expired receipt row in the same transaction (`lazy deletion`) regardless of `body_hash` (UD-106 B1: key reused after 24h is a new request even if body differs).
     - Proceed cleanly to business validation/guards (`SLOT_CONFLICT`, `STALE_VERSION` `412`, `APPOINTMENT_NOT_CANCELLABLE`, `DUPLICATE_PATIENT`, etc.). No dedicated expiry error code.
     - If the business transaction subsequently rolls back (business refusal or failure), PostgreSQL rolls back the lazy `DELETE` too — no 500 occurs, and the expired row stays until next retry or `D-73` batch purge.
3. **Batch purge boundary (`D-73`):** `D-34` delivers `idx_idempotency_receipt_expires_at` + lazy deletion. Periodic batch purge awaits the `ADR-001` scheduled executor (`D-73`) with its own maintenance DB role and RLS policy.
4. **Body hash & real-data boundary (`D-72`):** Unsalted canonical SHA-256 remains acceptable for synthetic data within the 24h TTL; keyed HMAC (`D-72`) remains mandatory before any real patient data.

## 5. `tools/check_expand_only.py` Compatibility Analysis & Delivery Strategy

Exact inspection of [`tools/check_expand_only.py`](../../tools/check_expand_only.py) (lines 21–126) reveals two distinct technical paths for `D-34`:

### A. Statement-by-statement `check_expand_only.py` rules

| SQL change needed by D-34 | `check_expand_only.py` outcome | Exact rule in `tools/check_expand_only.py` |
| --- | --- | --- |
| `CREATE INDEX ... ON public.idempotency_receipt (expires_at)` (+ FK indexes) | **PASS** | `ADDITIVE` (`"create index"`, line 22) |
| `GRANT DELETE ON public.idempotency_receipt TO etaye_runtime` | **PASS** | `ADDITIVE` (`"grant "`, line 23) |
| `CREATE FUNCTION ... SECURITY DEFINER` + `REVOKE ALL ON FUNCTION ... FROM PUBLIC` + `GRANT EXECUTE` *(without `OR REPLACE`)* | **PASS** | `ADDITIVE` (`"create function"`, `"grant "`, lines 22–23) + `REVOKE_FROM_PUBLIC` (line 27) |
| `ALTER TABLE public.idempotency_receipt ADD COLUMN <nullable_col> <type>` | **PASS** | `ALTER_ADDITIVE` (line 32) when **no** `NOT NULL` without `DEFAULT` (line 105) |
| `ALTER TABLE public.idempotency_receipt ADD CONSTRAINT ck_... CHECK (...)` | **PASS** | `ALTER_ADDITIVE` (line 33); note PostgreSQL validates existing rows |
| `ALTER TABLE public.idempotency_receipt DROP CONSTRAINT ck_idempotency_receipt_scheduling_target` + `ADD CONSTRAINT ck_idempotency_receipt_scheduling_target ...` *(exact same name recreated in same file)* | **PASS** | `DROP_REPLACED` + `ADD_CONSTRAINT` same name (lines 36–39, 111–115) |
| **`ALTER TABLE public.idempotency_receipt DROP CONSTRAINT fk_idempotency_receipt_patient`** *(not recreated under same name)* | **REFUSED (`exit 3`, non-additive)** | Line 113: `a constraint is dropped and not created again in the same migration` |

### B. Two implementation/delivery options for Aymen's arbitration

1. **Option S1 (Strictly additive migration — `deliver-staging.yml` automatic path, zero `DROP CONSTRAINT`):**
   - Preserves `fk_idempotency_receipt_patient` and `response_resource` untouched for `createPatient` / `registerSchedulingPatient`, and preserves `ck_idempotency_receipt_scheduling_target` / `ck_idempotency_receipt_attendance_outcome` untouched for the 6 scheduling operations.
   - Adds **nullable** generic columns on `public.idempotency_receipt`: `response_target_type varchar(100)`, `response_target_id uuid`, `response_metadata jsonb` (keeping `response_version` strictly reserved for attendance under retained `ck_idempotency_receipt_attendance_outcome`, so any generic M3 version lives in `response_metadata` or a dedicated nullable column), plus a new additive `ADD CONSTRAINT ck_idempotency_receipt_m3_target` governing operations that use the generic columns, plus `expires_at` / FK indexes.
   - **Delivery & N-1 compatibility:** `check_expand_only.py` exits `0` (`PASS`), `deliver-staging.yml` backs up Neon, applies `V20`, validates, and smoke-tests before promotion. Applying this migration takes a table lock while checks and indexes are built. Existing `N-1` code continues inserting/reading `patient` and `appointment` receipts with `NULL` in new columns (verified by the compatibility rehearsal below).
2. **Option S2 (Drop `fk_idempotency_receipt_patient` in place — non-additive `exit 3`, requires **Option 2** `stage-staging-non-additive.yml`):**
   - Drops `fk_idempotency_receipt_patient` (`DROP CONSTRAINT`) so `response_resource` itself becomes the generic UUID column alongside a new `response_resource_type varchar(100)` (or unifies targets).
   - **Delivery & N-1 compatibility:** `check_expand_only.py` exits `3` (`migration-not-additive`), cleanly halting `deliver-staging.yml`. Delivery uses **Option 2 (`stage-staging-non-additive.yml`)** under `STAGING_DELIVERY_LOCK=true`, `pg_dump` backup + isolated restore proof, Ed25519 v2 receipt (`compatibilityMode: "n-1-compatible"`, `activeCompatible: true` because dropping an `INSERT` FK check never breaks `N-1` reads/writes), and authenticated smoke — **also delivering the first live positive Option 2 proof on `main`** if desired under Option P1.

### C. Least-privilege arbitration (`P-A`: `GRANT DELETE` vs `SECURITY DEFINER`)

- **Option A1 (`GRANT DELETE ON public.idempotency_receipt TO etaye_runtime`):** Directly implements `UD-106 D1` / `ADR-015` Choice 4 (`FORCE RLS` limits scope to current `etaye.practice_id`). Simple SQL; requires updating `PracticeIsolationTest.java:183` to expect `DELETE`. Trade-off: `etaye_runtime` could technically delete an active non-expired row in its own practice if a future bug issued an unguarded `DELETE`.
- **Option A2 (`CREATE FUNCTION public.consume_expired_idempotency_receipt(UUID, UUID, VARCHAR, VARCHAR) RETURNS BOOLEAN SECURITY DEFINER`, `SET search_path = pg_catalog, public`):** Keeps `etaye_runtime` table privileges strictly at `SELECT, INSERT` (`PracticeIsolationTest.java:183` unchanged!), enforces `practice_id = current_setting('etaye.practice_id', true)::uuid AND expires_at <= clock_timestamp()` inside PostgreSQL so no non-expired or cross-practice row can ever be deleted even via a buggy caller, and follows the repo's existing `lock_booking_grant` (`V16`) and `etaye_demo.reset_fixture` pattern (`ADR-015` independent review suggestion). Note: uses `CREATE FUNCTION` (never `CREATE OR REPLACE FUNCTION`) so `check_expand_only.py` accepts it.

## 6. M3 Delivery Order & Required Design Reviews (`D-34 → 4.5 → 5.2 → 5.3 → 5.4 → 5.1`)

Verified against `docs/design/coverage.csv` (with `2026-11-18` offline exception in `docs/design/design-system.md` §14; no M3 screen is treated as design-approved without recorded evidence):

| Order | Story | Design surfaces & current status in `coverage.csv` | Required before story authorization |
| --- | --- | --- | --- |
| 1 | **`D-34`** (platform) | No UI surfaces | Arbitration of `P-A` (`A1`/`A2`) and `P-B` (`S1`/`S2`) + written authorization for `D-34` |
| 2 | **`4.5`** | `S-17` (`Ready for design`, SAMPLED), `S-27` (`Ready for design`, SAMPLED), `I-05` (`Ready for design`, SAMPLED) | Design review of `S-17`, `S-27`, `I-05` + `D-34` landed + Phase 0 + written auth |
| 3 | **`5.2`** | `S-18` (`Approved by Aymen` CORE `UD-46`), `S-40` (`Ready for design`, SAMPLED), `I-14` (`Ready for design`, SAMPLED) | Design review of `S-40`, `I-14` (and `S-18` check) + Phase 0 + written auth |
| 4 | **`5.3`** | `S-13` (`Ready for design`, SAMPLED), `S-18` (`Approved`), `S-21` (`Approved` CORE), `I-09` (`Approved` CORE) | Design review of `S-13` (plus `D-42` source preview popover) + Phase 0 + written auth |
| 5 | **`5.4`** | `S-24`, `S-37`, `S-40`, `I-23` (all `Ready for design`, SAMPLED) | Design review of `S-24`, `S-37`, `S-40`, `I-23` + Phase 0 + written auth |
| 6 | **`5.1`** | `S-06`, `S-18`, `I-09` (all `Approved by Aymen` CORE `UD-46`) | Phase 0 check against `5.2` + `4.2` + written auth (desktop/tablet/mobile captures per AT-019-C) |

## 7. Draft Acceptance Criteria & Verification Plan for `D-34`

1. **AC-1 (24h expiry boundary & uniform clock):** Using `clock_timestamp()`, a receipt inserted with `expires_at = clock_timestamp() + interval '1 second'` (within 24h) replays identically (`200`/`201` original outcome) or returns `409 IDEMPOTENCY_CONFLICT` on changed body; a receipt with `expires_at <= clock_timestamp()` (`0s` or `-1s`) is deleted lazily in the same transaction under `pg_advisory_xact_lock`, and proceeds as a fresh request regardless of whether the new body matches or differs.
2. **AC-2 (Domain guards & rollback safety):** After lazy deletion of an expired receipt, business guards govern the result (`SLOT_CONFLICT`, `STALE_VERSION` `412`, `APPOINTMENT_NOT_CANCELLABLE`, `DUPLICATE_PATIENT`) with zero `500` responses; when the fresh business transaction fails and rolls back, the expired receipt row remains intact (`TestTransactionFailureHelper` / SQL check constraint failure test).
3. **AC-3 (Concurrency under `pg_advisory_xact_lock`):** Concurrent HTTP/transaction attempts sharing `(practice, actor, operation, key)` on an expired or fresh key serialize cleanly without duplicate business rows or `uq_idempotency_receipt` unique-constraint `500`s.
4. **AC-4 (Cross-practice isolation & minimal privilege):** Under `FORCE ROW LEVEL SECURITY` (`PracticeIsolationTest`), `etaye_runtime` cannot read or delete an expired receipt belonging to another practice (`0` rows affected / hidden), and catalog privilege assertions match the approved option (`A1` or `A2`).
5. **AC-5 (Generic M3 storage & backward compatibility):** Both existing `createPatient`/`registerSchedulingPatient` and all 6 scheduling operations preserve unchanged active-receipt behavior (explicitly excluding the two expired-receipt assertions in `BookingHttpTest` lines 143 & 267 updated under AC-6), AND `IdempotencyService` stores & replays a synthetic M3 non-patient/non-appointment generic resource receipt (`response_target_type`, `response_target_id`, `response_metadata`) with FK / `expires_at` indexes verified in PostgreSQL.
6. **AC-6 (Tests, contract & docs updates):** Update `BookingHttpTest` lines 143 & 267 (asserting expired keys no longer replay blindly and trigger fresh business evaluation instead), `PracticeIsolationTest`, `docs/contracts/openapi.yaml` (`IdempotencyKey` 24h TTL lifecycle text), and `docs/test-artifacts/test-strategy.md` (explicit lifecycle line per `ADR-015`).

## 8. Decisions Required Before Implementation Authorization

1. **P-A (Privilege model):** Choose **A2 (`SECURITY DEFINER` expired-only delete function, recommended)** keeping `etaye_runtime` at `SELECT, INSERT`, or **A1 (`GRANT DELETE` under `FORCE RLS`)**.
2. **P-B (Migration & delivery path):** Choose **S1 (strictly additive `V20` columns + new constraint, automatic `deliver-staging.yml`)** or **S2 (drop `fk_idempotency_receipt_patient` non-additively via Option 2 `stage-staging-non-additive.yml`)**.
3. **Story registration & authorization:** Confirm creating a tracked story/ID (e.g. Story `10.4` or `11.10` / `D-34` in `story-index.json` and `_bmad/custom/config.toml` `authorized_stories` with `development_authorized = false`) and granting written story authorization for `D-34`.

## 9. Approved choices and implementation clarifications

- **User decision.** A2, S1 and the platform identifier `D-34`. The global development gate remains false. The historical alternatives above retain their review context. D-72 and D-73 remain open.
- **Verified observation.** The V19 appointment and attendance checks permit a new operation with null legacy response columns. The historical patient foreign key accepts a null reference. The generic constraint uses that opening while preserving both checks and both foreign keys.
- **Implementation decision.** V20 uses the existing `etaye_owner` role under forced RLS and a fixed `pg_catalog` search path. The function checks the practice bound by the caller, the full unique key and expiry. The application acquires the historical advisory lock before lookup and rechecks access as before. The SQL lookup only calls the function for a row at or past expiry. A successful consume commits with the new outcome, or rolls back with a refusal or failure.
- **Implementation decision.** The insertion samples the database wall clock once and stores both `created_at` and `expires_at`. Generic types are `PREPARATION`, `DOCUMENT_VERSION` and `PROCESSING_TASK`, with an optional nonnegative 64-bit aggregate version as the entire metadata vocabulary. The metadata limit keeps clinical bodies out and leaves `response_version` reserved for attendance. Target existence, type and current resource access remain the responsibility of the owning service.
- **Rollback scope.** V20 retains the columns used by N−1. On a traffic rollback, N−1 still uses its historical unconditional replay behavior for receipts present at lookup. The applied schema and candidate receipts stay in place. Flyway V20 validation uses the candidate migration set. A traffic rollback does not run Flyway with the previous artifact or reverse Neon migrations.

## 10. Local implementation evidence

- **PostgreSQL 18.7 and Flyway 13.13.0.** The isolated rehearsal ran Spring packages from `96819dde031e3e04d5dc11e74ec2a5b2d35dd427` and the D-34 candidate. The earlier package has the same API sources as the serving SHA `0a7466567f781386c72304ebb4da7cc69c980d43`. Flyway validated V19, applied exactly V20 as `etaye_owner`, and validated V20 twice. A pre-migration logical backup was taken for the fixture. The historical receipt fingerprint was unchanged, seven primary/foreign/unique/check constraints validated, and the three new indexes were present. The runtime table ACL remained `INSERT,SELECT`. The isolated migration command reported `0.025s` for V20. A serving transaction can wait for V20's table lock, with duration dependent on data and concurrent load.
- **Application rollback compatibility.** The earlier API completed clinical and scheduling identity registrations, staff and portal booking/cancellation, and check-in on V19. It replayed all preexisting receipts and wrote new registrations and completion on V20. The candidate replayed both generations of N−1 receipts and committed legacy operations. An expired pre-migration registration reached the normal `DUPLICATE_PATIENT` guard and stayed expired after rollback. Routing requests back to the earlier API on V20 replayed both generations, including the old expired key under N−1's historical rule, and committed new registrations. Flyway still validated V20 after the return. The rehearsal is this migration's proof under D-34. D-80 remains the separate automated previous-release gate.
- **Real roles.** The application integration suite uses real PostgreSQL roles. It proves runtime and identity permissions, the non-superuser function owner, forced RLS, fixed search path, public EXECUTE revocation, expired-only and exact-scope deletion, scoped lookup, and metadata bounds. HTTP tests cover active replay, expiry, concurrent expired-key reuse and rollback after an injected outbox failure.
- **Browser retry after review.** First-send time travels only with the existing in-memory attempt. At the end of the window, booking opens the refreshed agenda, cancellation and attendance re-read the exact appointment, scheduling identity returns to the existing paginated directory, and the clinical identity form retains its existing unconfirmed state with instructions to consult the patient list. The old POST is withheld and a subsequent write requires a fresh action.
- **Delivery failure handling.** The V20 run takes and verifies the normal pre-migration backup and records the existing preflight checks. If the run fails after the backup, the build records `restore-withheld` and reads the Flyway state without dropping schemas or replaying the dump. This implements the mission's restore limit while keeping the existing Azure traffic rollback. The two-version rehearsal covers both V19 and V20. The backup remains local to the job and is removed by the existing cleanup.

## 11. Live delivery and closure — 2026-12-05

- [PR #176](https://github.com/Aymenchaghoub/etaye/pull/176) passed the nine required checks on exact HEAD `895adf638cb7ddbea0dc117600fc7c913bdd3ba3`. The [Web verification](https://github.com/Aymenchaghoub/etaye/actions/runs/47503148721) ran 195 unit tests and 305 browser scenarios with combined coverage of 97.30% of lines and 85.52% of branches. [SonarCloud](https://github.com/Aymenchaghoub/etaye/actions/runs/47503148719) passed its API, Web and tooling gates. API verification ran 349 tests with PostgreSQL; package verification ran 18 real-stack journeys and the proxy security checks. The local tooling suite passed 690 tests. The read-only Codex CLI review covered three lenses. CodeRabbit's findings from the completed review were corrected and its six threads resolved. The final manual CodeRabbit request was pending at merge. The added V20 guard was inspected locally and exercised on real PostgreSQL and on the checked HEAD.
- The first [post-merge Web run](https://github.com/Aymenchaghoub/etaye/actions/runs/47503942560/attempts/1) passed 304 of 305 scenarios and failed a focus assertion in the existing attendance confirmation flow. Its single-case diagnostic passed. The same HEAD passed all 305 local browser scenarios and eight repeated runs of the focus case. The [full CI rerun](https://github.com/Aymenchaghoub/etaye/actions/runs/47503942560/attempts/2) uses the same source and unchanged thresholds.
- GitHub squash-merged D-34 as `c6c6a49e3e10522edd05b9d4dcaae69ab44ac9a0`. The [automatic push delivery](https://github.com/Aymenchaghoub/etaye/actions/runs/47503942568) completed all five jobs. The build, scans, package verification, exact digest publication, image provenance and CycloneDX attestations, final release attestation, and independent staging input verification passed.
- The release scans reported zero High or Critical findings for the serving API and Web images. The one-shot migrator repeats the previous ten advisories (sixteen High occurrences, zero Critical). Its reports and existing [dispositions](../operations/deployment-readiness.md#7-sboms-trivy-0762-image-scans-and-ghcr-release-design) remain in scope for the PostgreSQL-only job.
- The [read-only Neon preflight](https://github.com/Aymenchaghoub/etaye/actions/runs/47503161162) passed 18 checks at V19. In the automatic run the expand-only gate admitted V20 and all 18 connection and privilege checks passed. The runner verified a 187,376-byte private logical backup before applying V20. Flyway validated the migrated schema and a second migrate reported zero changes. `migration-evidence.json` records V19 to V20 with only V20 pending before migration. The separate [read-only Neon verification after promotion](https://github.com/Aymenchaghoub/etaye/actions/runs/47505104145) passed all 18 checks and read Flyway V20.
- Azure promoted `ca-etaye-demo--git-c6c6a49e3e10-47503942568-1` to 100% in Multiple mode with the exact `SourceSha`. The eleven candidate smoke checks passed, including authenticated access to its own practice and denial through both cross-practice routes. The runner rule and candidate label were removed. Both operator rules and HTTPS-only SNI for `staging.etaye.app` were preserved. A separate Azure read confirmed the serving digest, domain and certificate `etaye-staging-20261203`. Direct TLS-verified GET checks returned 200 for `/connexion` and 401 for anonymous `/api/v1/session`.
- The previous revision `ca-etaye-demo--git-0a7466567f78-47341402334-1` remains active at 0%. The two-package rehearsal demonstrated application rollback on V20, including old and new receipts. An injected staging failure on isolated PostgreSQL with V20 applied withheld restore, read V20 through Flyway, and preserved the receipt fingerprint. A live database restore requires separate authorization. `STAGING_PROMOTE=true` and `STAGING_MIGRATE=true` were confirmed after deployment.

| Published image | Reference |
| --- | --- |
| API | `ghcr.io/aymenchaghoub/etaye-api@sha256:f6a50e255113607c7054d658c82c85e6e64f679a7990e6e17a8ef36a937f0a8d` |
| Web | `ghcr.io/aymenchaghoub/etaye-web@sha256:9768d3d5690ac0b165ec8f0922a2f119e1dad20507f0fc0329305fe4a02acc4e` |
| Migrator | `ghcr.io/aymenchaghoub/etaye-migrate@sha256:bf4a2ee9df6737efface81bc287649a9d999887d1513b5fcb00e6d85a17b082a` |

Evidence in the delivery run: `release-candidate-evidence-c6c6a49e3e10522edd05b9d4dcaae69ab44ac9a0`, `published-release-c6c6a49e3e10522edd05b9d4dcaae69ab44ac9a0`, `staging-deployment-input`, and the final `staging-delivery-evidence` artifact containing the deployment, migration, Azure revision and smoke JSON. D-34 is closed. D-72 and D-73 remain deferred. D-80 remains the separate repeatable CI gate and D-81 the live Neon restore rehearsal.
