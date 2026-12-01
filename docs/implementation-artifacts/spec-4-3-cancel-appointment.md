---
title: 'Cancel an appointment'
type: 'feature'
created: '2026-11-30'
status: 'in-review'
baseline_commit: '3f2322f341236ebaa7488b9de720fcece28149df'
route: 'dispatch'
review_loop_iteration: 0
context:
  - '{project-root}/docs/implementation-artifacts/story-4-3-context-packet.md'
  - '{project-root}/docs/design/reviews/2026-11-29-story-4-3-design-review.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Booked appointments (4.2) cannot be cancelled. UD-95 authorizes increment-1 cancellation for staff and linked patients under UD-92 (A1–G1) and the specimens of UD-93.

**Approach:** Contract first, then one atomic command per audience that moves an eligible BOOKED appointment to CANCELLED with a protected reason, followed by S-16, S-26 and I-12 as approved. Rescheduling and patient move stay with D-22, staff cancellation after check-in with D-71, receipt retention with D-34 and mail delivery with 8.3.

## Boundaries & Constraints

**Always:** Current practice and exact own-record authorization before any disclosure, transaction-local RLS, exact quoted `If-Match`, 16–128 character idempotency key, required reason of 1–1000 readable characters, `start_at > server clock` and `state = BOOKED` enforced in the write statement, atomic row change, audit, outbox and receipt, one appointment identity with original interval and zone. Booking reason and cancellation reason stay separate. Only authorized staff detail and the staff confirmation expose the cancellation reason. Explicit verification replays the original attempt under current access, bound to appointment, version and reason. Use approved v2 shells, tokens and French copy with synthetic data.

**Never:** `rescheduleAppointment`, `moveOwnAppointment`, I-11, no-show, check-in, completion, preparation, consultation changes, configurable cutoffs, mail or reminder delivery, receipt purge, new availability rules, edits of applied migrations, lowering gates, deployment.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Staff or own cancel | BOOKED, future start, current version, valid reason | 200, state CANCELLED, version +1, new ETag, same ID and interval, slot offerable again if still eligible | N/A |
| Stale or missing version | Old, malformed or absent `If-Match` | Nothing changes | 412 `STALE_VERSION`, 400 `INVALID_PARAMETER`, 428 `PRECONDITION_REQUIRED` |
| Terminal or elapsed | Not BOOKED, or start not after server now | Nothing changes | 422 `APPOINTMENT_NOT_CANCELLABLE` or `CANCELLATION_CUTOFF` |
| Bad reason | Blank, over 1000, unreadable control characters | Nothing changes | 400 or 422 with field message |
| Hidden or foreign | Missing, other practice, other record, revoked link or grant | Generic refusal, no business effect | 404 hidden, 403 for visible missing capability or CSRF |
| Same key replay | Same body, committed receipt | Recorded outcome under current access, no new effect | Changed target, version or reason: 409 `IDEMPOTENCY_CONFLICT` |
| Races | Two cancels, or booking versus cancel | One winner. A booking before release conflicts, the first eligible booking after release wins | Loser gets 412 or 409 and refreshes |

</frozen-after-approval>

## Code Map

- `docs/contracts/openapi.yaml`, `operation-index.json`, `README.md` and `apps/web/src/api/generated` -- `cancelAppointment` and `cancelOwnAppointment` are declared with `Reason`. Add optional staff-only `cancellationReason`, stable 422 codes and field errors, regenerate the SDK and check drift.
- `apps/api/src/main/resources/db/migration` -- next shared Flyway version after V16 (V17 lives in `db/demo`). Add nullable cancellation columns on `appointment` with a state-consistency check, column-limited UPDATE for the runtime role, and widen the receipt target check to the two cancel operations. TRUNCATE in the demo reset already covers the table.
- `apps/api/src/main/java/dev/aymen/etaye/scheduling` -- `SchedulingService.bookScoped` is the pattern (lock order, receipt, audit, outbox). `SchedulingController` and DTOs need the two POST routes, `If-Match` parsing reused from `PatientController.parseIfMatch`, and the new refusal reasons in `SchedulingRefusalException`.
- `apps/api/src/test/java/dev/aymen/etaye/scheduling/BookingHttpTest.java` -- HTTP/Testcontainers harness to extend; `PracticeIsolationTest` and `DemoFixtureManagedTest` for regressions.
- `apps/web/src/scheduling` (`SchedulingArea.tsx`, `scheduling.ts`, `SchedulingIdentity.tsx`, css), `src/api/browser.ts`, `tests/scheduling.spec.ts`, `e2e/booking.spec.ts` -- existing staff agenda, own list and detail, scoped in-memory drafts. S-16 detail and I-12 dialog extend them.
- `docs/design/reviews/2026-11-29-story-4-3-specimens` -- approved v2 reference. Do not edit it.

## Tasks & Acceptance

**Execution:**
- [x] `docs/contracts/*`, generated SDK -- settle both operations, codes, `cancellationReason`, replay notes -- contract precedes code (10.2, ADR-009)
- [x] `apps/api/.../db/migration`, `scheduling` -- migration, guarded UPDATE, receipt replay, audit and outbox `APPOINTMENT_CANCELLED`, both routes -- AT-016-A/B
- [x] `apps/api/src/test` -- actors, hidden parity, CSRF, version and transition boundaries, same- and cross-key races, booking versus cancel, rollback, old booking replay, migration upgrade -- real PostgreSQL proof
- [x] `apps/web/src/scheduling`, `src/api/browser.ts` -- S-16 eligible action and cancelled detail, S-26 own detail, cancellation, Historique group, I-12 for both audiences, held input, unknown-outcome verification, refresh of detail, agenda, list and offers -- approved specimens
- [x] `apps/web/tests`, `apps/web/e2e` -- Vitest, Playwright and axe-core for every state, real staff and portal cancellation with lost reply -- AT-016-C and real stack
- [x] `docs/implementation-artifacts`, `docs/continuation.md`, `docs/test-artifacts` -- implementation record, opened matched visuals, results with limits -- evidence stays separate

**Acceptance Criteria:**
- Given a current scheduling grant or exact own link and an eligible BOOKED appointment, when the reason is confirmed, then the same appointment shows CANCELLED with its original interval and the slot returns to offers only if still eligible.
- Given a stale version, elapsed start, terminal state or hidden resource, when cancellation is attempted, then the booking stays at its last committed state with the reason reported.
- Given long content, keyboard-only use and failure states on S-16, S-26 and I-12, when reviewed, then no essential date, zone or action is clipped and focus and recovery match the catalog.

## Implementation Notes

Implemented by the primary agent directly from this spec (no subagent, none authorized for delegation).

- Contract: optional staff-only `Appointment.cancellationReason`, two stable 422 codes (`APPOINTMENT_NOT_CANCELLABLE`, `CANCELLATION_CUTOFF`), documented check order (hidden, stale, state, cutoff) and replay semantics in the API guide. Operation IDs and paths are unchanged, so the operation index is unchanged. The generated SDK was regenerated.
- Persistence: forward migration V18 adds `cancellation_reason` and `cancelled_at` to `appointment`, a state-consistency check, a column-limited UPDATE grant and the widened receipt target check. The demo reset needed no change because it truncates `appointment`.
- API: `SchedulingService.cancel` locks the row (`FOR UPDATE`), classifies after authorization and replay, and repeats `version`, `BOOKED` and `start_at > clock_timestamp()` in the UPDATE. A shared `IfMatchHeader` parser replaces the private one in `PatientController` (delegating, behavior unchanged).
- Web: `cancellation.tsx` holds the dialog state machine (I-12 phases of the approved v2 specimens), the explicit verification and the page-level stale, partial and unverified notices. `AppointmentDetail` gained the eligible action, the protected reason row and read-only notices. The portal list shows "Historique" instead of "Passés" and keeps a future cancelled appointment there.
- Disclosed deviations from the specimens: an extra field error `Retirez les caractères non lisibles du motif.` for control characters (the server refuses them); `Praticien` stays generic instead of the specimen's `Praticienne`; the reason limit counts UTF-16 units like the server; 429 waits for `Retry-After` (at least 1 s, at most 60 s) before enabling the retry.
- Real-stack runs reuse the demo package on a loopback port with a disposable database. The booking journeys are not repeatable without clearing appointments, as in 4.2.

## Spec Change Log

## Review Triage Log

One guarded Zcode review (CLI `4.0.0-50`, runtime `0.18.0`, model `GLM-5.4`, session `sess_581681d6-f5ba-4083-ae24-b1a740b04049`) under UD-96 on the diff against baseline `3f2322f341236ebaa7488b9de720fcece28149df` (SHA-256 `1e88151a13c75f9883344baacfcbf96f607cf64818d98fd6007d0629044b4339`). Report SHA-256 `2462c79b843445721983552fe8369533f47b4693b44931fc8a8e6b270209eea8`. Every finding was checked against the code. `patch` rows were fixed by the primary agent.

| # | Finding | Verdict and route | Evidence and outcome |
|---|---|---|---|
| 1 | A replayed or re-read terminal row keeps the title "Rendez-vous confirmé" | medium, patch | `confirm()` set `confirmed` on any 201 and `verifyDetail` never cleared it. Now derived from `state`. Two smoke tests cover a replayed CANCELLED booking and a found cancelled row after a lost cancellation reply. |
| 2 | A 503 is treated as not applied and the key is dropped without a re-read | medium, patch | The booking path treats every 5xx as uncertain. A 503 keeps its retry of the same key, and leaving now re-reads the appointment (`sent`). Smoke test added. |
| 3 | A CSRF rejection is reported as lost access and wipes the reason | low, patch | `CSRF_REJECTED` now keeps the draft and offers a retry with the same key. The 4.2 booking path keeps its approved behavior. Smoke test added. |
| 4 | The client clock hides the action early | low, reject | The cutoff read-only state of the specimens depends on the displayed time. The server still decides at commit. A fast clock costs at most the skew at the boundary. |
| 5 | The server accepts separator-only or invisible-format-only reasons and lone surrogates | medium, patch | `Character.isWhitespace` excludes NBSP, so the server stored a blank-looking reason. Now refused (400 `INVALID_PARAMETER`) on the server and the Web. ZWJ inside visible text stays valid. HTTP test added. The lone-surrogate guard is unit-level only. |
| 6 | The state check lets CANCELLED rows have no reason | low, reject | Legacy and owner-seeded rows may lack it. The command always writes both columns, and the Web shows the status without a reason row. |
| 7 | Focus is lost after "Quitter quand même" and after a refusal re-read | medium, patch | `verifyDetail` now claims the result heading after a successful re-read. Two smoke tests assert focus. |
| 8 | Check order in the README differs from the code | low, patch | The README now says shape validation (400, 428) runs first. |
| 9 | A 401 leaves the dialog pending | maybe-false, reject | `expire()` leaves the area. It would need a case where the area survives expiry, which none of the audited routes has. |
| 10 | The booking-versus-cancel race test accepts 201 or 409 | low, patch | A deterministic test holds an uncommitted cancellation (409 `SLOT_CONFLICT`), then commits and books the freed interval (201). |
| 11 | Changed-target replay and revoked-link replay are untested | low, patch | `replayIsBoundToTheAppointmentAndFollowsCurrentAccess` added. |
| 12 | `cancelled_at` is never read | false, reject | The approved specimens show the appointment date and status only. The column carries lineage for later stories. |
| 13 | The "slot returns only if still eligible" negative is untested | low, reject | Needs an offer removal flow that belongs to availability editing (4.1 and increment 2). |
| 14 | No pending-state, partial, unverified, refresh-failure or long-content tests | medium, patch | Added: pending with Escape and axe, refresh failure, page-level partial notice with retry, unbroken 1000-character reason at 320 px, short-dialog scrolling. A 401 test is not added (see 9). |
| 15 | Control-character refusal has no field message | low, patch | `@Pattern` on the reason now returns `VALIDATION_FAILED` with the `reason` field error. |
| 16 | Screen catalog not attached, D-49, outage spec, coverage and debt gates not run | not a code finding | The catalog check relies on the specimens. The other items are listed as not run in the implementation record. |

## Design Notes

Cancellation columns live on `appointment`, not a new table: the demo reset truncates the explicit table list, and the audit event with versions 0→1 plus the row carry lineage. Booking receipts rehydrate the current appointment, so a replay after cancellation returns CANCELLED and the Web must show it as terminal, never as newly active. The write statement is the guard: `UPDATE … WHERE version = :v AND state = 'BOOKED' AND start_at > clock_timestamp()`, and a miss is classified after authorization (hidden, stale, state, cutoff) in that order.

## Verification

**Commands:**
- `cd apps/api && ./mvnw -B -ntp verify` -- expected: all tests, compiler debt and coverage gates pass
- `corepack pnpm install --frozen-lockfile`, then in `apps/web` `corepack pnpm verify`, `corepack pnpm build`, `corepack pnpm test:smoke` -- expected: pass with SDK drift clean
- `python3 tools/validate_docs.py` -- expected: zero errors (documentary only)

**Manual checks (if no CLI):**
- Open matched desktop and mobile captures, both themes, for the nine-state sample and the I-12 tablet pairs against the v2 specimens. Real stack lost-reply recovery and the D-49 screen-reader pass remain separate evidence.
