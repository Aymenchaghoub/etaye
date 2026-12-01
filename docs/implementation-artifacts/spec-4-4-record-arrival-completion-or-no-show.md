---
title: 'Record arrival or completion'
type: 'feature'
created: '2026-12-01'
status: 'done'
baseline_commit: '3f2322f341236ebaa7488b9de720fcece28149df'
route: 'dispatch'
review_loop_iteration: 0
context:
  - '{project-root}/docs/implementation-artifacts/story-4-4-context-packet.md'
  - '{project-root}/docs/design/reviews/2026-11-30-story-4-4-design-review.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

The staff detail has no attendance commands. Deliver check-in and explicit completion on S-16/I-13 under UD-99, the exact approved offline v1 specimens under UD-100, and written development authorization under UD-101.

## Boundaries & Constraints

**Always:** Current SCHEDULE_MANAGE and exact appointment practice scope, transactional forced RLS, exact version, scoped idempotency, server time and appointment zone, atomic audit and internal outbox. Preserve appointment/consultation/report separation and existing booking projections.

**Outside scope:** No-show marking (D-22), cancellation after check-in (D-71), receipt retention changes (D-34), appointment editing, consultation or report actions, new patient controls, notifications to patients and deployment.

## I/O & Edge-Case Matrix

| Scenario | Input / state | Expected outcome |
|---|---|---|
| Check in | BOOKED with current version after authorization | CHECKED_IN with recorded arrival time, including before scheduled start |
| Complete | BOOKED or CHECKED_IN, current version, positive confirmation, scheduled start reached | COMPLETED with server completion time. Direct completion leaves arrival absent |
| Wrong state, time, grant, version | Malformed/missing version, stale write, terminal appointment, pending or withdrawn access | Typed refusal, preserved authorized state, no effects and no private data beyond scope |
| Ambiguous response | Same target, version, action, body and key | Original durable command outcome under current access, then independent detail refresh |
| Concurrent requests | Same appointment/version across writes | One committed transition and one effect per action. Distinct contenders get the proper refusal |

</frozen-after-approval>

## Code Map

- `docs/contracts/openapi.yaml` declares planned attendance routes. `apps/web/src/api/generated` must match the pinned contract first.
- `apps/api/src/main/java/dev/aymen/etaye/scheduling` holds the appointment reads, booking and current-access boundary. Reuse scoped transaction, audit, receipt and outbox services. Migrations append to main's V17 baseline.
- `apps/web/src/scheduling/SchedulingArea.tsx` contains S-16 detail and schedules. `apps/web/src/api/browser.ts` wraps generated routes, CSRF, timeout and typed problems.
- `apps/web/tests/scheduling.spec.ts`, `apps/web/e2e/booking.spec.ts` and `BookingHttpTest.java` supply scheduling fixtures and real operations.

## Tasks & Acceptance

- [x] Pin the two existing routes and immutable outcome in OpenAPI. Regenerate and check the SDK. No changes to the planned no-show operation.
- [x] Add constrained persistence and implement both atomic commands, minimal staff-only timestamps, current authorization and no-store versioned responses. Exercise HTTP with PostgreSQL for A/B, including replay after a newer version and rollback.
- [x] Add attendance to staff S-16 with I-13 inline confirmation and scoped recovery. Match the approved shell, tokens and French labels. Preserve focus and guard duplicate and uncertain work.
- [x] For C, cover applicable states with browser assertions and axe. Open 8–10 sampled desktop/mobile states in both themes and targeted tablet comparisons. Run an isolated real browser journey including lost reply and the existing outage test. Record executed verification separately.
- [x] Run the one Zcode CLI GLM-5.4 review under UD-102, verify findings and prepare the PR.
- [x] Obtain running-UI approval ([UD-103](../planning-artifacts/decisions-assumptions.md#story-44-running-ui-approval--2026-12-01)) and merge authorization ([UD-104](../planning-artifacts/decisions-assumptions.md#story-44-final-interface-approval-and-merge--2026-12-01)).

Given an eligible staff appointment and current version, when either attendance command commits, then only scheduling state advances. Given a refusal or a lost response, when the client refreshes or verifies, then the original appointment and authorization boundary hold, and recovery never assumes success. Given long, loading, restricted or failed states, when staff operates by keyboard at a supported viewport, then appointment identity, date, zone, status and actions stay readable with correct focus and recovery.

## Implementation Notes

The web command uses the selected appointment and exact ETag. Receipt recovery compares the original outcome and then reads the current detail. Direct completion keeps the arrival time absent. The [implementation record](story-4-4-implementation-record.md) identifies the migration order, verification commands, tested revisions and opened captures.

## Spec Change Log

## Review Triage Log

| Zcode report item | Verdict | Verification and disposition |
|---|---|---|
| Replay might wrongly claim no write after a 24-hour expiry | False for this implementation | Versioned attendance checks the retained receipt before version and state guards, independent of `expires_at`. The real HTTP case backdates expiry and replays after a newer version. Receipt removal remains D-34. |
| Pending navigation can look enabled | Low, patched | Context and sign-out were already marked unavailable. Agenda and Patients now expose the same disabled state. The visible pending status and Back interception preserve the request until the response or explicit recovery. |
| Evidence and smoke are not pinned to the review candidate | Low, resolved | The record now includes the completed full smoke and explicit tested revisions. The capture and test revisions contained the same production sources as `916d533`. Reopened evidence and focused regressions cover subsequent changes. |
| Advisory lock could outlive a failure | False | `IdempotencyService` calls `pg_advisory_xact_lock` on the scoped connection. The rollback test retries after rejected audit, outbox and receipt inserts. |
| Device clock can hide completion after the authoritative start | Medium, patched | Detail now uses the HTTP server `Date` when present. The existing timer applies the offset and PostgreSQL still enforces the final boundary. Added a skewed-clock browser and axe smoke case. |
| Missing denial for an actual practitioner without scheduling authority | Low, covered | The grant regression now creates an active practitioner profile with only CLINICAL_READ and verifies 403. |
| Occupancy release after completion had no direct oracle | Low, covered | A PostgreSQL insertion at the same practitioner and record interval is rejected while CHECKED_IN and succeeds after COMPLETED. Offer listing continues to enforce its future time window. |
| V19 introduced while V18 is awaiting integration | Verified delivery risk | 4.3 PR #121 owns V18. Both migrations must be applied in order on persistent environments. The combined tree needs conflict resolution and verification before migration. |
| Browser fixtures seed past visits directly | Accepted evidence design | The real booking journey still runs in the package. Past visit seeding makes the attendance boundary reproducible. Java covers real booking followed by attendance with the same target. |
| Reused non-owner connection and cancellation race not separately shown for attendance | Evidence limit | HTTP uses `etaye_runtime` under forced RLS and covers wrong scope and current capability. The existing reuse suite passes. Cancellation is on the parallel branch and post-arrival cancellation remains D-71. |
| Visual, native zoom and screen-reader limits | Evidence limit | Opened all 44 matched captures outside the CLI. Browser-tested 320 px reflow, touch, keyboard and sampled failure injection. Native zoom and D-49 screen-reader verification remain explicit release follow-up. Running-UI approval is a separate human decision. |
| Access loss behavior during an uncertain attempt | Clarified | A 403/404 at the detail clears hidden data and the attempt. An expired session retains only the original in-memory command for the same account and grant, without automatic replay. |
