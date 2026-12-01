---
title: 'Record arrival or completion'
type: 'feature'
created: '2026-12-01'
status: 'in-review'
baseline_commit: '3f2322f341236ebaa7488b9de720fcece28149df'
route: 'dispatch'
review_loop_iteration: 0
context:
  - '{project-root}/docs/implementation-artifacts/story-4-4-context-packet.md'
  - '{project-root}/docs/design/reviews/2026-11-30-story-4-4-design-review.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

The staff detail has no attendance commands. Deliver check-in and explicit completion on S-16/I-13 under UD-97, the exact approved offline v1 specimens under UD-98, and written development authorization under UD-99.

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
- [ ] Run the one Zcode CLI GLM-5.4 review under UD-100, verify findings and prepare the PR. Obtain running-UI approval and independent merge authorization.

Given an eligible staff appointment and current version, when either attendance command commits, then only scheduling state advances. Given a refusal or a lost response, when the client refreshes or verifies, then the original appointment and authorization boundary hold, and recovery never assumes success. Given long, loading, restricted or failed states, when staff operates by keyboard at a supported viewport, then appointment identity, date, zone, status and actions stay readable with correct focus and recovery.

## Implementation Notes

The web command uses the selected appointment and exact ETag. Receipt recovery compares the original outcome and then reads the current detail. Direct completion keeps the arrival time absent. The [implementation record](story-4-4-implementation-record.md) identifies the migration order, verification commands, tested revisions and opened captures.

## Spec Change Log

## Review Triage Log
