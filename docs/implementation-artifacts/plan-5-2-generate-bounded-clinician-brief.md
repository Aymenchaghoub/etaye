---
title: 'Generate a bounded clinician brief'
type: feature
ticket: ''
created: '2026-12-09'
status: in-progress
baseline_revision: '26a3aa5d823ceb14e1c7a61032da0837e124e283'
route: full
route_source: auto
risk: high
review: ''
review_source: ''
lenses_ran: []
review_loop_iteration: 0
context:
  - AGENTS.md
  - docs/planning-artifacts/epics/epic-5.md
  - docs/implementation-artifacts/story-5-2-phase-0.md
  - docs/planning-artifacts/development-gate.toml
  - docs/planning-artifacts/decisions-assumptions.md
  - docs/implementation-artifacts/spec-d84-non-additive-staging-migrations.md
  - docs/operations/delivery-rules.md
  - docs/contracts/openapi.yaml
  - docs/design/design-system.md
  - docs/design/reviews/2026-12-07-story-5-2-specimens/README.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

Practitioners need a dated, sourced brief for consultation preparation. Deliver the single Story 5.2 journey (FR-011, FR-013, J-02, AT-020) from request to exact-version acknowledgement, under UD-151 A1–G1 and defaults D-1–D-7. The success signal is an authorized browser journey producing, reading and acknowledging a new sourced draft, with preserved history and demonstrated cross-practice denial.

## Boundaries & Constraints

**Always:** Recheck current capability, practitioner and resource scope. Keep task status, draft status, freshness and acknowledgement separate. The deterministic composer uses immutable record evidence, treats gaps explicitly and preserves all prior versions. Follow the [authorized scope](../planning-artifacts/decisions-assumptions.md#story-52-development-authorization--2026-12-07).

**Never:** Provider/rephrasing, source drawer/mechanical checks (5.3), retry/changed-source workflows (5.4), daily workspace (5.1), editing (6.3/D-86), publication, PDF (8.1), timeline contributions (D-61) or deployment in this session.

**Migration decision (UD-159):** Aymen approved option A and this amended checkpoint on 2026-12-09. Use the genuine non-additive migration strictly required for C1/D1 in development, tests, isolated rehearsal and PR review. Keep the automatic `expand-only` refusal, existing protections and applied Flyway files intact. Follow D-84 Option 2 and UD-143/144/145 for any later staging decision. The present scope excludes merge, live Neon migration, the non-additive staging workflow, delivery-lock changes and Azure promotion.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
| -- | -- | -- | -- | -- |
| AT-020-A | Compose | Exact watermark and current practitioner grant | Scoped source snapshot, bounded new DRAFT with dated citations, gaps and contradictions | No usable previous completion means no changes section. Missing and incompatible observations stay explicit. |
| AT-020-A | Read and acknowledge | Exact version, current grant, fresh or stale | Append reader, time, version and freshness. Regeneration preserves earlier content and marks. | Missing or stale `If-Match` is refused. |
| AT-020-B | Reject invalid scope/input | Foreign object, revoked access, client subset, stale watermark or brief review request | No disclosure or write | Existing `403`/`404`, typed input/watermark refusal or `422 BRIEF_NOT_REVIEWABLE`. |
| AT-020-B | Bound async work | Replay, duplicate, quota, cancellation, deadline or expired lease | Same key/body or active duplicate reuses task. Only queued tasks cancel. Late results cannot commit. | Key/body mismatch conflicts. Quota and failure are visible. Prior content survives. |

| UD-159 | Upgrade and recover | Empty schema and representative V21 synthetic database | Clean install, complete duplicate-free historical sources, surviving history, N−1 writes on the candidate and a tested backup/restore | Concurrent inserts increment atomically and rollback changes neither counter nor projection. Report unproven N−1 outcomes and recovery consequences explicitly. |

</frozen-after-approval>

## Code Map

- `apps/api/src/main/java/dev/aymen/etaye/records/service/` — `PreparationService` projection and `RecordEvidenceService` evidence. Expose a scoped records service/DTO port using `SectionStateRule`. `SchedulingService` supplies the exact record's latest `attendance_completed_at` for a completed visit.
- `apps/api/src/main/java/dev/aymen/etaye/infrastructure/` — reuse `PracticeSecurityService`, `PracticeTransaction`, `IfMatchHeader` and `IdempotencyService` typed receipts. The records module internals stay private under `ArchitectureTest`.
- `apps/api/src/main/resources/db/` — V20 receipts, V21 preparation and V22 demo reset establish the baseline. Use V23 schema and V24 demo to avoid duplicate Flyway versions. Check managed bootstrap migration inventory.
- `apps/web/src/` — reuse `AuthApp` scoped routing, `PractitionerShell`, `SourceDisclosure`, `RecordPage`, `StaffAppointmentDetail` and `PreparationArea`.

## Tasks & Acceptance

**Execution**

- [x] `docs/contracts/openapi.yaml`, contract README/index and generated SDK — document the existing operations' brief behavior, purpose filter, structured statements and acknowledgement history. Reuse `Record.recordRevision` and existing source reads for the read-only I-14 preview.
- [x] `apps/api/src/main/resources/db/` and `apps/api/src/main/java/dev/aymen/etaye/{records,ai,documents,scheduling}/` — build the first persisted source-to-task-to-draft path. Enforce transactional evidence watermark and preparation projection with backfill, scoped foreign keys/RLS and immutable versions. Complete the matrix with guarded replay, quota, lease fencing, audit, acknowledgements and demo reset.
- [x] `apps/web/src/brief/` and entry points — connect S-18, S-40 and I-14 from S-09, S-16 and S-17. Use the existing practitioner shell, `fond` navigation, `surface` content and original tokens. Bound scoped polling and clear access on session/practice change.
- [x] `apps/api/src/test/`, `apps/web/{src,tests,e2e}/`, `tools/run_package_smoke.sh` — prove every matrix row, including permission revocation in flight, transaction rollback, 24-hour receipts, concurrent generation/evidence and legacy writes on the candidate schema. Add nonzero real-stack cases.

**Acceptance Criteria**

- AT-020-A and B retain their [original story wording](../planning-artifacts/epics/epic-5.md#story-52-generate-a-bounded-clinician-brief). The matrix translates their behavior into executable checks without changing the criteria.
- AT-020-C requires unobstructed source, date, unit, action and keyboard recovery for long, loading, failure and restricted states. Open S-18 CORE comparisons at 1440×1024, 1024×768 and 390×844, with 320 CSS px reflow and both themes. Assert all S-40/I-14 states functionally and with axe. Open 8–10 sampled states at desktop and mobile against the approved specimens. Preserve the running UI evidence separately.

## Implementation Notes

The plan is in the dedicated story worktree. Resolve project paths from its root and work there only. Keep the local worktree free of changes outside story scope. Return the code and executed evidence to the parent for inspection and delivery. Keep user-owned intent frozen. Where useful, delegate bounded Web or migration work within this shared dedicated story worktree with disjoint file ownership and the same project sources. Do not start a separate methodological workflow.

## Plan Change Log

## Review Triage Log

## Design Notes

Authorities are the context files and their linked Phase 0 sources as tracked at `26a3aa5d823ceb14e1c7a61032da0837e124e283` on 2026-12-09. UD-152 specimens supersede older imported actions. Figma metadata for S-18 `30:21640` and S-40 `32:65271`, the S-18 section screenshot and its empty comment result were read. Starter quota blocked rich properties and additional frames. Use the approved offline specimens and verified tokens, with Figma reconciliation pending. The legacy epic is the workflow input under UD-154.

Claim opaque practice work through a bounded dispatcher, then fence and read in scoped transactions around the pure composer. Compute freshness by watermark comparison. Render fact provenance from immutable source revisions and source-free gaps from explicit evidence basis. Keep quota/deadline configurable at Phase 0 working values and test low limits.

## Verification

- Run Maven `clean verify` on Java 25 with Docker and the compiler-debt, isolation, architecture and changed-line checks. On isolated PostgreSQL 18, exercise clean install and representative V21 upgrade. Verify historical source cardinality, linkage and immutable fields, concurrent increments and failure rollback. Run the prior API against the upgraded copy and exercise previous-version submission writes. Capture backup, restore and recovery proofs. Explicitly classify any compatibility result that cannot be reproduced. Demonstrate the static gate rejects the genuine non-additive candidate without modifying the gate.
- Run locked Node 26 pnpm `verify`, `build`, `test:smoke`, combined and changed-line coverage, and isolated `tools/run_package_smoke.sh`. Run documentary and workflow gates from the [verification commands](../operations/cicd-deployment-strategy.md#verification-gates-and-local-commands).
- Record the exact diff, executed acceptance evidence and visual pairs for one independent review after build. The invocation pins `review none`.
