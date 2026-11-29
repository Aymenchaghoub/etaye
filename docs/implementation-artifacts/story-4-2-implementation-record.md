# Story 4.2 — Book a real appointment

Status: local implementation and review. The application and evidence use synthetic data. [Context packet](story-4-2-context-packet.md) · [BMAD spec](spec-4-2-book-real-appointment.md) · [Approved specimens](../design/reviews/2026-11-28-story-4-2-specimens/index.html)

## Implementation

- Aymen approved the v1 design under UD-87, authorized this story under UD-88 and specified the Zcode GLM-5.4 review under UD-89. The contract landed first at `4da0ee0`. It defines the fixed offers, staff and own-record booking, minimal projections and scoped retry. [Decision register](../planning-artifacts/decisions-assumptions.md#story-42-scope-and-archived-reference-approval--2026-11-28) · [Contract](../contracts/README.md)
- V16 adds practitioner profiles, exact offers and appointments. Two PostgreSQL exclusion constraints enforce non-overlap for the practitioner and the patient record. A successful commit writes the appointment, audit, outbox and scoped idempotency receipt. V17 seeds and restores the synthetic offer grid. The local Compose start and managed preparation provision `btree_gist` under the database administrator before the Flyway owner uses it. [Local package](../../infra/demo/README.md)
- Staff can book from the agenda or the patient lookup and registration handoffs. The linked patient chooses a day, slot and optional reason, then reviews a separate summary before confirming. A rejected conflict keeps the reason and, for staff, the chosen patient. The recovery action for an ambiguous result uses the original key and body. [Staff and portal UI](../../apps/web/src/scheduling/SchedulingArea.tsx)

## Verified behavior

| Check | Executed evidence |
|---|---|
| API and persistence | Java 25 Maven `verify` passed **312 tests** and the Java changed-line gate (**252/270**, 93.3%) on commit `74f3ddd`. The six booking HTTP tests cover independent staff and patient transactions, exact offered slots, both overlap rules, access and replay, scoped cursors and rollback of all effects after a forced outbox failure. The managed fixture test exercised fresh provisioning, the staged V11 → V13 → V15 → V16 upgrade, seed and reset, and restore. |
| Web verification | Node 26 `pnpm verify` and `pnpm build` passed on the `71dd7d1` application tree, including the 179 Vitest tests, generated SDK check, and the Web changed-line gate (**43/43**). A full 232-test smoke pass started at `a5e9303`. All six scheduling smoke scenarios reran on `71dd7d1`, including the keyboard calendar, restricted handoff, loading, failures, hidden detail, read-only statuses, ambiguous confirmation and reconnect/replay. |
| Real browser | The `71dd7d1` loopback package passed both real booking cases at port 4194. The independent staff and linked-patient sessions produced one 201 and one 409 for the same offer. The losing session kept its reason and booked a different offer. Another case registered a synthetic patient, proved registration alone requested zero appointments, then explicitly booked the retained interval for the resulting record. Earlier package verification passed 14 companion journeys and the header/foreign Host checks. |
| Real outage | The standard built Web entry proxied to the isolated API while the existing Playwright spec stopped, started, paused and unpaused the actual PostgreSQL container. It passed with 503/DOWN and 200/UP and recovered. The packaged demo entry redirects on readiness, so its first outage attempt did not reach the expected READY assertion. |

[API booking tests](../../apps/api/src/test/java/dev/aymen/etaye/scheduling/BookingHttpTest.java) · [Chromium smoke tests](../../apps/web/tests/scheduling.spec.ts) · [Real booking tests](../../apps/web/e2e/booking.spec.ts) · [Real outage](../../apps/web/e2e/outage.spec.ts)

## Running UI

The initial comparison exposed a portal confirmation screen that kept the slot controls in the summary and moved confirmation below the first mobile viewport. Revision `71dd7d1` separates the offer picker from the confirmation summary. Conflict recovery returns to the offer picker with the previous interval indicated and the reason preserved. The capture set also checks the approved staff canvas and portal paper backgrounds, logos and both themes. [Approved design record](../design/reviews/2026-11-28-story-4-2-design-review.md)

Chromium 159.0.8154.6 captured ten matched states at 1440×1024 and 390×844 in both themes and the open combobox at 768×1024 dark. The 41 captures use the exact approved offline v1 specimens. The application scans found zero axe-core violations. Seventeen scans had incomplete automated checks for contrast, hidden focus, navigation bypass or visible labels. The failure captures use browser-injected responses and the race itself is separately verified against real PostgreSQL.

The local evidence and comparison page are in `../etaye-design-receipts/2026-11-28-story-4-2-runtime/`. The dated offline specimen exception applies. A manual screen-reader pass remains pending under D-49. [Deferred work](../planning-artifacts/deferred-work.md)

## Three-lens review

UD-89 selects one guarded Zcode review on GLM-5.4 covering silent failures, edge cases and acceptance compliance. The implementation agent triages the findings and reruns affected checks. Running-UI approval and merge remain separate.
