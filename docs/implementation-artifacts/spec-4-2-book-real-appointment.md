---
title: 'Book a real appointment'
type: 'feature'
created: '2026-11-28'
status: 'done'
baseline_commit: '056b9835024f514cc145a3788bce99bec6ac8103'
route: 'dispatch'
review_loop_iteration: 0
context:
  - '{project-root}/docs/implementation-artifacts/story-4-2-context-packet.md'
  - '{project-root}/docs/design/reviews/2026-11-28-story-4-2-design-review.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

Ship increment-1 booking for staff and linked patients. Select a seeded future offer and receive one confirmed BOOKED appointment or an explicit refusal with recoverable input. Decisions UD-86 through UD-89 supply the scope, exact specimen approval, start authorization and Zcode review method.

## Boundaries & Constraints

**Always:** current practice and exact record authorization, transaction-local RLS, half-open practitioner and record constraints, atomic audit/receipt/outbox, distinct appointment status, in-memory private draft, and explicit same-key verification. Use approved French specimens and synthetic data in tests.

**Outside this slice:** availability editing, booking policy windows, reschedule/cancel/attendance writes, preparation, consultation, timeline, mail delivery and deployment.

## I/O & Edge-Case Matrix

| Scenario | Input / state | Expected behavior |
|---|---|---|
| Eligible booking | Current scheduling grant or exact own link, offered interval | One appointment and atomic side effects, visible after 201 |
| Competing booking | Same practitioner/time or same record/time | 409 SLOT_CONFLICT or PATIENT_OVERLAP, preserve choice and refresh offers |
| Ambiguous reply | Same body and operation key | Verify original outcome under current access, with no duplicate effect |
| Scheduler identity | Existing match or permitted demographic registration | Return to retained slot and confirm explicitly. Registration alone creates only identity and empty record |
| Denied booking | Missing grant, foreign record, revoked link | Scoped refusal with minimal disclosure and no business write |

</frozen-after-approval>

## Code Map

- `docs/contracts/openapi.yaml` and `apps/web/src/api/generated` carry the shared API. The declared booking endpoints and list projections need runtime semantics.
- `apps/api/src/main/java/dev/aymen/etaye/infrastructure` owns current request identity, scoped transaction and receipt services. Reuse existing audit and outbox services.
- `apps/api/src/main/java/dev/aymen/etaye/records/web/SchedulingPatientController.java` already serves demographic lookup and registration.
- `apps/web/src/auth/AuthApp.tsx`, `apps/web/src/api/browser.ts` and `apps/web/src/patients/PractitionerShell.tsx` own routing, credentialed transport and staff framing.

## Tasks & Acceptance

- [x] `docs/contracts/openapi.yaml` — establish minimal appointment and offer projections, overlap/error rules, bounded lists and own-link resolution. Regenerate SDK and sync indexes before implementation.
- [x] `apps/api/src/main/resources/db` and `apps/api/src/main/java/dev/aymen/etaye/scheduling` — implement slots, practice-safe appointment commands and reads, synthetic fixture and reset. Prove authorization, replay, rollback and concurrency with Testcontainers.
- [x] `apps/web/src/scheduling` and `apps/web/src/auth/AuthApp.tsx` — implement staff and patient journeys and the S-07/S-08 handoff using approved shells. Verify both audiences, keyboard and failures.
- [x] `apps/web/e2e` and `docs/implementation-artifacts` — exercise independent real sessions, capture matched visuals and record results. Obtain one Zcode GLM-5.4 three-lens review without Codex subagents and triage its findings.

Given current capability or own verified link and an eligible offer, when confirmation commits, then the authorized appointment detail shows the booked interval and no consultation exists.

Given concurrent conflicting requests, when the server commits one, then the other shows the typed refusal and retains the appropriate input. Given scheduling-only access, when registration is refused, then the user can return to the retained slot and book for an existing record.

Given loading, restricted, failed or long-content states, when operated by keyboard in supported viewports, then the user can read the date, zone and action and recover. AT-015-C visual evidence remains separate from functional evidence.

## Implementation Notes

The two current approvals authorize this plan within the phase-0 packet. Implementation and review are performed by the primary agent under the direct request. Apply migrations only to disposable test and local synthetic environments in this story.

## Spec Change Log

## Review Triage Log

Zcode GLM-5.4 reviewed `92243bbc8ecae7c46679572a899c3bb29886b4fe` under UD-89. The tool completed the same session after its first generation stalled.

| Finding | Verdict and disposition |
|---|---|
| Silent 1 · Portal has enabled controls that silently do nothing | **Medium, patched.** Controls are visibly unavailable during the request. After an ambiguous response, leaving opens a confirmation that states the possible committed result and the recovery consequence. The user can stay and verify the original request. |
| Silent 2 · Loss of access silently clears the draft | **Medium, patched.** The neutral restricted state explicitly announces that the draft was cleared. The protected values are removed. |
| Silent 3 · Dateless offer read could hide later slots | **Low, deferred with D-20/D-21.** V17 seeds no offer beyond day 20. The bounded default read includes the full approved grid; a longer or editable grid must change this read before exposing those dates. |
| Silent 4 · Replaying past `expires_at` causes a conflict | **False.** `IdempotencyService.checkReceipt` intentionally omits `expires_at` until the D-34 purge policy exists. The HTTP test now backdates the row and asserts replay of the original appointment. |
| Silent 5 · Scheduling hint may expose an inactive grant | **False.** The hint is attached only to the grant rows projected by `current_access_contexts` through `current_session_grants`; the transaction checks current DB authorization independently. |
| Edge · Same-record race, dual-overlap and CSRF evidence | **Verified gap, patched tests.** API now runs an independent race across practitioners for one record, asserts practitioner precedence for a dual conflict and verifies a CSRF-free booking is refused. The separate revoke-before-replay case remains verified. Concurrent revocation during a lock wait is checked by code inspection and is not explicitly driven by the test fixture. |
| Edge · Body mismatch after an ambiguous request | **False for the shipped UI path.** `BookingAttempt` preserves the original body and key. `confirm` takes that pair when verifying, and exact record loss invalidates the UI. The API separately rejects a caller that does send different input with the same key. |
| Edge · Rollback and database exclusion fallback | **Verified gap, patched tests for all atomic effects.** The same test now injects independent audit, outbox and receipt failures and verifies that all effects roll back. Advisory serialization makes the fallback `23P01` mapping exceptional. Both overlap outcomes are tested using real requests. |
| Edge · Exact recovery after an unanswered booking | **Verified gap, patched tests.** The real browser test drops the response after a successful API commit, then verifies the same key, body and appointment ID. The registration test independently proves restoration of the original request after same-account reconnection. |
| Edge · Old fixture and portal list horizon | **Low, documented.** The synthetic reset reanchors the fixed offers. The portal default list window covers every future appointment the approved grid can create. D-20/D-21 own widening those bounds. |
| AT-015-A · Exact detail read-back and consultation separation | **Verified gap, patched assertion.** Staff detail read-back now equals the original 201 body. V16 and the scheduling service create an appointment and its scheduling effects, with no consultation creation path. |
| AT-015-B · Lost response after a real commit | **Verified gap, covered** by the real reply-loss regression above. |
| AT-015-C · Incomplete accessibility results and sample widths | **Verified gap, partly closed.** The 768×1024 dark combobox capture exists. The 320 px width has real keyboard and viewport checks in both themes. Direct focus, modality and contrast checks complement axe. The manual screen-reader release check remains under D-49. |
| AT-015-D · Duplicate confirmation and clinical access | **Verified gap, addressed.** Browser regression covers local duplicate confirmation. Story 3.1 HTTP cases and the existing real package journeys retain proof of scheduling projection and denial of clinical access. |
| AT-015-E · Real registration denial and restricted return | **Verified evidence split.** Story 3.1's required real HTTP suite includes explicit `SCHEDULE_MANAGE`-only and administrator 403 results. The current UI uses the scheduling hint to render the restricted form and preserves the slot. The user can select an existing person via the restricted lookup. A separate admin UI capture was outside the selected risk sample. |
| Reviewed revision and diff base | **False as source mismatch.** The review packet was produced from `git diff 056b9835024f514cc145a3788bce99bec6ac8103 92243bbc8ecae7c46679572a899c3bb29886b4fe`. Git verified identical application and runtime files against `71dd7d1`, and identical API files against `74f3ddd`. Post-review checks are recorded separately. |

## Verification

- Java 25 `verify` passed 313 tests and 252/270 API changed lines on `bfc3777`.
- Node 26 verify and build passed 179 Vitest tests and 43/43 Web logic changed lines on `bc42ec6`. The eight scheduling Chromium scenarios passed on the same revision.
- The isolated real loopback package passed both booking journeys, including replay after a real commit, and the separate readiness outage run. The 41 matched visual comparisons and six keyboard checks are recorded separately from the behavioral tests. [Implementation record](story-4-2-implementation-record.md)

## GitHub delivery

BMAD status is `done`. Aymen approved final head `3a039da90f447ce62e5b5cd06ada1fa3a1f7cb1f` and authorized its squash merge under UD-91. The merged tree at `832bd7b3879d39edff45c0cd7359d9acb7a01b3f` matches that head exactly. [PR #111](https://github.com/Aymenchaghoub/etaye/pull/111) · [Final verification](story-4-2-implementation-record.md#final-approval-and-merge)
