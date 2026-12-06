---
title: 'Prepare a visit and acknowledge the patient submission'
type: 'feature'
created: '2026-12-05'
status: 'done'
baseline_commit: '05593bddea845a91c441955c25337c26c1932d5a'
route: 'dispatch'
review_loop_iteration: 0
context:
  - '{project-root}/docs/implementation-artifacts/story-4-5-phase-0.md'
  - '{project-root}/docs/design/reviews/2026-12-04-story-4-5-visual-evidence.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

A linked patient prepares an exact appointment privately and explicitly shares an immutable statement. An authorized practitioner reads and acknowledges the exact version, with dated patient and reader provenance. Implement A1, B1 and C1 under UD-147 and UD-148.

## Boundaries & Constraints

**Always.** Current patient link or clinical capability, exact practice, record and appointment, forced RLS, optimistic versions, scoped receipts, and atomic writes and effects. Preserve S-17, S-27 and I-05 within the approved shells and token system. Use synthetic data.

**Outside scope.** Rescheduling and encounter commands, clinician brief, clinical validation, publication, patient notifications, D-72 and D-73. The global development gate remains false. Running UI approval precedes merge.

## I/O & Edge-Case Matrix

| Scenario | Accepted behavior |
| --- | --- |
| Private save | Optional answers distinguish absent, yes, no, unknown and declined. Existing submissions stay visible. The cabinet projection, counts and history stay identical before and after a private save. |
| Explicit send | Server checks sharing confirmation and exact draft revision, snapshots the text, original actor, time and appointment, and appends the next submission. Empty content is an explicit submission without information. |
| Read and acknowledge | The practitioner may acknowledge the latest exact submission once. The durable acknowledgement holds actor, timestamp and submission version. Later versions start unread. Authorized history stays readable. |
| Concurrent edit | Stale writes return 412. Keep authorized text in memory and show the new server version for comparison. Only an explicit write can use the refreshed version. |
| Expiry or revocation | Neutral recovery distinguishes the last confirmed draft from unsaved or unconfirmed work. Hide private content and restore only the saved draft after checking the same account, grant, practice, record and visit. No automatic replay. |
| Appointment boundary | Check-in preserves editing. Cancellation, completion or encounter fence closes writes. Prior submissions stay readable. A change of time preserves the appointment association and both times. |

</frozen-after-approval>

## Code Map

- `docs/contracts/openapi.yaml` already identifies the five preparation operations. Regenerate the SDK through `apps/web/package.json`.
- `apps/api/src/main/java/dev/aymen/etaye` contains `records`, `scheduling`, `PracticeSecurityService`, `PracticeTransaction`, `IfMatchHeader`, `IdempotencyService`, `AuditService` and `OutboxService`. Reuse scope, transactions and responses. Records owns the data. Scheduling exposes the appointment read/lock, independently of staff scheduling permissions.
- `apps/web/src/api/browser.ts`, `auth/AuthApp.tsx`, `auth/session-work.ts`, `patients/attempt-key.ts` and `patients/leave-guard.ts` provide transport, re-entry and guarded writes. Use the exact S-16/S-26 appointment links, the practitioner shell and portal paper shell.

## Tasks & Acceptance

- [x] `docs/contracts/openapi.yaml` and contract indexes. Separate cabinet and patient projections. The patient ETag binds the active portal grant to its revision, starting at zero. Keep the revision monotonic after sending. The cabinet ETag starts at `"0"` and advances only with submitted data and acknowledgements. Require If-Match for mutation and CSRF on browser writes. Bind send and acknowledgement to the existing Idempotency-Key contract.
- [x] `apps/api/src/main/resources/db/migration/V21__visit_preparation.sql` and the `records`/`scheduling` modules. Add scoped draft, encounter fence, immutable submissions and append-only acknowledgements. Establish composite ownership and forced RLS. Lock in receipt-key, current grant, appointment and preparation order. Reuse the exact portal grant lock and add a scoped clinical grant guard. Keep drafts bound to the author even if the record receives a new link. Resolve typed `PREPARATION` receipts to the original outcome under current access. Include no preparation text in receipt, audit or outbox payloads.
- [x] `apps/web/src/scheduling`, `auth`, and a preparation workspace. Keep clinical read independent of SCHEDULE_MANAGE. Connect authentic appointments and present empty, loading, read-only, long, error and restricted states. Preserve conflict input and focus. Reconcile unresolved writes before retry, including expired receipts.
- [x] `apps/api/src/test`, `apps/web/tests`, `apps/web/e2e`, and `tools/run_package_smoke.sh`. Given an exact linked patient, when they save or send, then only explicit sharing changes the cabinet projection. Given concurrent writes, revoked access, receipt expiry or a failed atomic effect, then the final database state and response honor the matrix. Given an authorized keyboard user in either theme, then all applicable states preserve shell, focus and readable controls at the audited sizes.
- [x] `docs/implementation-artifacts/story-4-5-implementation-record.md`. Record test, migration and opened comparison evidence. Run the final three-angle review once via guarded Zcode GLM-5.4 per UD-148. Verify and disposition its findings.

## Implementation Notes

Aymen approved this exact draft at `cd2c301e31aeecaf17e1a71d1909550cce370f99`. The build handoff implements and verifies before the final review step. The primary agent runs the single Zcode review during that step from the integrated candidate and handles the delivery checkpoints.

## Spec Change Log

## Review Triage Log

One guarded GLM-5.4 review covered `f2e66b2dee776d324ab9655f42f31399c8551d93`. The implementing agent checked the findings against current sources and tests.

| Angle | Finding | Verdict and disposition |
| --- | --- | --- |
| Silent failures | Unsupported characters leave users without a useful message. | Confirmed, low. The patient sees the validation reason category and keeps the entered text. Tests cover server refusal and the visible notice. |
| Silent failures | Status of invalid parameter and missing preconditions lacked confirmation. | Evidence gap closed. HTTP tests assert 400 for an unsupported character and 428 for draft save, submit and acknowledge without a precondition. |
| Silent failures | An acknowledgement outbox failure lacked an atomic rollback test. | Evidence gap closed. An injected outbox refusal rolls back the acknowledgement, cabinet ETag, audit and receipt. |
| Silent failures | The 24-hour acknowledgement retry had no test. | Evidence gap closed. An expired receipt with the old ETag returns 412 and the durable acknowledgement count stays at one. |
| Silent failures | Draft existence stays invisible to the cabinet. | Verified by identical cabinet responses and ETags and zero preparation events on draft save. |
| Edge cases | A future appointment state could be unknown to `Window.valueOf`. | No reachable failure with the current V16 state constraint. The enum covers completed, cancelled and no-show, and the encounter fence is handled separately. A future schema change introducing another state must define its window. |
| Edge cases | Replacement grants cannot read prior portal submissions. | Confirmed scope. The patient contract already binds history and draft to the current grant and author. The cabinet can still read submitted history. The replacement-grant test verifies the boundary. |
| Edge cases | Whitespace-only changes can yield an idempotency conflict. | Expected exact-body semantics under the approved scope and D-34. Storage normalizes blank text to absent; reusing an active key with changed request input returns 409. |
| Edge cases | Choosing a version in the comparison drops keyboard focus. | Confirmed, low. Focus goes to the first editable response or the heading. Reopening an already-sent statement shows its read view. The existing `ErrorSummary` already focuses itself for sharing errors, and browser assertions cover both behaviors. |
| Edge cases | Share locks on reads can make cancellation wait. | Accepted to preserve consistent lifecycle and projection reads in the scoped transaction. Each read performs bounded local queries while holding the lock. |
| Edge cases | The expiry notice is based on the last save this tab confirmed. | Expected. The neutral notice describes local confirmation. A fresh exact-scope read after reconnect determines recovery. |
| Acceptance | Alternate portal identity, completed appointment, concurrent sends and stale send lacked direct evidence. | Evidence added for a replacement identity, completed appointment and simultaneous sends (201 and 412). The expiry test also asserts stale submit directly. |
| Acceptance | Capture revision, tablet sample and target size were uncertain. | The original capture revision and reviewed commit have identical application sources. Tablet captures cover the two key responsive states; the sampled desktop and mobile take the state-specific evidence. The patient exit modal now uses the approved target token, verified at 48 px in Chromium. |
| Acceptance | Review input did not contain several unchanged dependencies or live captures. | Scope limit recorded. The implementation verification covers the shared command outcomes and the opened runtime comparisons. |
| Acceptance | The continuation names a different branch from the implementation record. | The two names referred to separate planning and build worktrees. Continuation records each role and the implementation head explicitly. |

## Verification

- Run API `./mvnw -B -ntp verify`, Web `verify`, `build` and smoke, exact real package journeys, tooling and document checks. Exercise 409, 412, 428 and 422 refusals and 24-hour retry reconciliation.
- Run `tools/check_expand_only.py`. Rehearse V20-to-V21 on isolated PostgreSQL with the historical and candidate applications and real roles. Check constraints, RLS, rollback and old receipts.
- Open matching 1440 × 1024, 1024 × 768, 768 × 1024 and 390 × 844 captures in both themes and verify 320 px reflow and keyboard interaction. Compare the approved samples with the actual package.
