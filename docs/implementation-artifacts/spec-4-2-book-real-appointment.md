---
title: 'Book a real appointment'
type: 'feature'
created: '2026-11-28'
status: 'in-progress'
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

- [ ] `docs/contracts/openapi.yaml` — establish minimal appointment and offer projections, overlap/error rules, bounded lists and own-link resolution. Regenerate SDK and sync indexes before implementation.
- [ ] `apps/api/src/main/resources/db` and `apps/api/src/main/java/dev/aymen/etaye/scheduling` — implement slots, practice-safe appointment commands and reads, synthetic fixture and reset. Prove authorization, replay, rollback and concurrency with Testcontainers.
- [ ] `apps/web/src/scheduling` and `apps/web/src/auth/AuthApp.tsx` — implement staff and patient journeys and the S-07/S-08 handoff using approved shells. Verify both audiences, keyboard and failures.
- [ ] `apps/web/e2e` and `docs/implementation-artifacts` — exercise independent real sessions, capture matched visuals and record results. Obtain one Zcode GLM-5.4 three-lens review without Codex subagents and triage its findings.

Given current capability or own verified link and an eligible offer, when confirmation commits, then the authorized appointment detail shows the booked interval and no consultation exists.

Given concurrent conflicting requests, when the server commits one, then the other shows the typed refusal and retains the appropriate input. Given scheduling-only access, when registration is refused, then the user can return to the retained slot and book for an existing record.

Given loading, restricted, failed or long-content states, when operated by keyboard in supported viewports, then the user can read the date, zone and action and recover. AT-015-C visual evidence remains separate from functional evidence.

## Implementation Notes

The two current approvals authorize this plan within the phase-0 packet. Implementation and review are performed by the primary agent under the direct request. Apply migrations only to disposable test and local synthetic environments in this story.

## Spec Change Log

## Review Triage Log

## Verification

- API Java 25 wrapper verify, including Testcontainers and coverage.
- Web Node 26 frozen install, verify, build and meaningful Playwright with axe-core.
- Isolated real-stack booking, scheduler handoff and separate outage spec. Open matching specimen comparisons and record limitations.
