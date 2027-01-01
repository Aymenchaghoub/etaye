# Story 4.2 — Book a real appointment

Story 4.2 is done and merged. Aymen approved the initial running interface under UD-90 and the final revision and merge under UD-91. The application and evidence use synthetic data. [Context packet](story-4-2-context-packet.md) · [BMAD spec](spec-4-2-book-real-appointment.md) · [Approved specimens](https://github.com/Aymenchaghoub/etaye/blob/ac74f7bf1b3c72b27c4a9bf7ce7120c850360a63/docs/design/reviews/2026-11-28-story-4-2-specimens/index.html)

## Implementation

- Aymen approved the v1 design under UD-87, authorized this story under UD-88 and specified the Zcode GLM-5.4 review under UD-89. The contract landed first at `4da0ee0`. It defines the fixed offers, staff and own-record booking, minimal projections and scoped retry. [Decision register](../planning-artifacts/decisions-assumptions.md#story-42-scope-and-archived-reference-approval--2026-11-28) · [Contract](../contracts/README.md)
- V16 adds practitioner profiles, exact offers and appointments. Two PostgreSQL exclusion constraints enforce non-overlap for the practitioner and the patient record. A successful commit writes the appointment, audit, outbox and scoped idempotency receipt. V17 seeds and restores the synthetic offer grid. The local Compose start and managed preparation provision `btree_gist` under the database administrator before the Flyway owner uses it. [Local package](../../infra/demo/README.md)
- Staff can book from the agenda or the patient lookup and registration handoffs. The linked patient chooses a day, slot and optional reason, then reviews a separate summary before confirming. A rejected conflict keeps the reason and, for staff, the chosen patient. The recovery action for an ambiguous result uses the original key and body. [Staff and portal UI](../../apps/web/src/scheduling/SchedulingArea.tsx)

## Verification before review

| Check | Executed evidence |
|---|---|
| API and persistence | Java 25 Maven `verify` passed **312 tests** and the Java changed-line gate (**252/270**, 93.3%) on commit `74f3ddd`. The six booking HTTP tests cover independent staff and patient transactions, exact offered slots, both overlap rules, access and replay, scoped cursors and rollback of all effects after a forced outbox failure. The managed fixture test exercised fresh provisioning, the staged V11 → V13 → V15 → V16 upgrade, seed and reset, and restore. |
| Web verification | Node 26 `pnpm verify` and `pnpm build` passed on the `71dd7d1` application tree, including the 179 Vitest tests, generated SDK check, and the Web changed-line gate (**43/43**). A full 232-test smoke pass started at `a5e9303`. All six scheduling smoke scenarios reran on `71dd7d1`, including the keyboard calendar, restricted handoff, loading, failures, hidden detail, read-only statuses, ambiguous confirmation and reconnect/replay. |
| Real browser | The `71dd7d1` loopback package passed both real booking cases at port 4194. The independent staff and linked-patient sessions produced one 201 and one 409 for the same offer. The losing session kept its reason and booked a different offer. Another case registered a synthetic patient, proved registration alone requested zero appointments, then explicitly booked the retained interval for the resulting record. Earlier package verification passed 14 companion journeys and the header/foreign Host checks. |
| Real outage | The standard built Web entry proxied to the isolated API while the existing Playwright spec stopped, started, paused and unpaused the actual PostgreSQL container. It passed with 503/DOWN and 200/UP and recovered. The packaged demo entry redirects on readiness, so its first outage attempt did not reach the expected READY assertion. |

[API booking tests](../../apps/api/src/test/java/dev/aymen/etaye/scheduling/BookingHttpTest.java) · [Chromium smoke tests](../../apps/web/tests/scheduling.spec.ts) · [Real booking tests](../../apps/web/e2e/booking.spec.ts) · [Real outage](../../apps/web/e2e/outage.spec.ts)

## Running UI

The initial comparison exposed a portal confirmation screen that kept the slot controls in the summary and moved confirmation below the first mobile viewport. Revision `71dd7d1` separates the offer picker from the confirmation summary. Conflict recovery returns to the offer picker with the previous interval indicated and the reason preserved. The capture set also checks the approved staff canvas and portal paper backgrounds, logos and both themes. [Approved design record](https://github.com/Aymenchaghoub/etaye/blob/ac74f7bf1b3c72b27c4a9bf7ce7120c850360a63/docs/design/reviews/2026-11-28-story-4-2-design-review.md)

Chromium 159.0.8154.6 captured ten matched states at 1440×1024 and 390×844 in both themes and the open combobox at 768×1024 dark. The final 41 captures use the exact approved offline v1 specimens and application code `bfc3777`. The application scans found zero axe-core violations. Seventeen scans had incomplete automated checks for contrast, hidden focus, navigation bypass or visible labels. The failure captures use browser-injected responses and the race itself is separately verified against real PostgreSQL.

| Family | Opened comparisons in the local evidence |
|---|---|
| S-14 | Planning agenda, open month calendar and offer outage with booked visits still visible. |
| S-16 | Authorized detail and detail outage. |
| S-26 | Own list, read-only booking summary and return from a taken offer. |
| I-10 | Focused input and open suggestions, including the dark tablet review. |
| S-08 | Create-only identity form with retained date, interval and zone. |

The staff and portal canvases use the approved `--fond` and `--papier` colors in both themes. The live views reflect the synthetic session, current fixture clock, exact cabinet access and availability, which differ from the prepared examples. Differences retained for runtime approval include the visible role/context controls, calendar paging buttons, typography and responsive placement of secondary actions. At 1440, 390 and 320 px in both themes, real keyboard checks confirmed that the focused combobox and its active option were outside hidden or inert content, Escape closed the popup first, Tab stayed in the modal and dismissal restored focus. Native agenda selects measured text contrast of 17.26:1 light and 14.07:1 dark. Their rendered border contrast was 3.58:1 and 4.01:1.

The comparison page, captures and scan records are in `../etaye-design-receipts/2026-11-28-story-4-2-runtime/`. The dated offline specimen exception applies. A manual screen-reader pass remains pending under D-49. [Deferred work](../planning-artifacts/deferred-work.md)

## Three-lens review

The single guarded review under UD-89 used Zcode CLI `4.0.0-50`, runtime `0.18.0` and model `GLM-5.4` on `92243bbc8ecae7c46679572a899c3bb29886b4fe`. It used the complete diff from `056b983`, the current epic excerpt, context packet, spec and executed checks. The session resumed after the first generation stalled. It produced one report covering silent failures, edge cases and acceptance compliance. The report is `bmad-zcode-glm-5.4-review.md` in the local evidence directory and its SHA-256 is `257b19c9885c15651e757f848802769048ac5d87ef0b4a8e14baecf162bd1965`. [Finding-by-finding triage](spec-4-2-book-real-appointment.md#review-triage-log)

The fixes visibly hold portal navigation during the request and allow informed exit after an ambiguous result. Loss of access now announces the removal of the private draft. The reported expiry failure was refuted by the receipt lookup and verified with a past expiry HTTP case. Wider scheduling and list horizons stay with D-20/D-21.

## Post-review verification and acceptance

| Check | Executed evidence |
|---|---|
| API | Java 25 `verify` on `bfc3777` passed **313 tests** with all JaCoCo gates, including 7 booking scenarios. The changed-line check passed at **252/270**. The races cover both exclusion keys, and forced audit, outbox and receipt failures separately roll back the whole operation. |
| Web | Node 26 `pnpm verify` and `pnpm build` on `bc42ec6` passed **179 Vitest tests**, SDK drift and the logic gate at **43/43**. All **8 scheduling smoke scenarios** passed on that revision. These include the new guarded portal exit, the cleared-draft notice and explicit duplicate disambiguation. |
| Real booking | Both booking scenarios passed on the updated loopback package with the `bfc3777` application code. The second test drops the browser response after the server commits the booking, then verifies the identical request and receives the same appointment ID. The full 16-case package pass and security header/Host checks preceded the final UI and test changes. |

- **AT-015-A/B.** Real scoped HTTP and independent browser sessions demonstrate a distinct `BOOKED` appointment, exact detail read-back, one commit in each race, atomic rollback, a typed refusal with visible retained input and same-key recovery after response loss.
- **AT-015-C.** The opened sample and browser checks cover the high-risk display, focus, loading, conflict and recovery paths. The complete static design matrix is recorded separately. The runtime verification uses a targeted state set and leaves native screen-reader evidence pending under D-49.
- **AT-015-D/E.** The 3.1 real API cases verify minimal identity, 403 for missing registration permission and hidden foreign context. The 4.2 browser cases verify the restricted UI and return with the slot intact, separate confirmation after real registration and explicit duplicate handling.

## Running UI approval

On 2026-11-29 Aymen replied “Oui je valide” to the running-UI approval request. UD-90 covers the interface shown in the 41 matched comparisons, application revision `bfc377778f30fdce366e338ce6bf938b098f12d9` and presented branch head `2d8c092efa573a1a0cee09add89dbb5e30282d88`. The local review page is `../etaye-design-receipts/2026-11-28-story-4-2-runtime/index.html`. Its SHA-256 at approval was `35d45b54cc5f7665601c993f5642f13c20ceaa60cc337f4d3fb31532b6b7aa76`. The D-49 screen-reader check and merge approval remain separate. [Decision UD-90](../planning-artifacts/decisions-assumptions.md#story-42-running-interface-approval--2026-11-29)

## Final approval and merge

Aymen approved the final revision `3a039da90f447ce62e5b5cd06ada1fa3a1f7cb1f` under UD-91. All nine required checks and three SonarQube gates passed. All 17 review threads were resolved, including 16 CodeRabbit threads and one CodeQL thread. The squash commit `832bd7b3879d39edff45c0cd7359d9acb7a01b3f` has the exact approved tree. [Decision UD-91](../planning-artifacts/decisions-assumptions.md#story-42-final-approval-and-merge--2026-11-29) · [PR #111](https://github.com/Aymenchaghoub/etaye/pull/111)

| Check | Executed on the approved PR head |
|---|---|
| API | 313 Java 25 tests, compiler checks, isolation matrix and coverage gates passed. [API verify](https://github.com/Aymenchaghoub/etaye/actions/runs/46255775802/job/141323973062) |
| Web | 184 Vitest and 248 Chromium tests passed. Combined coverage was 97.06% lines and 86.84% branches. Changed executable Web logic lines were covered at 43/43. [Web verify](https://github.com/Aymenchaghoub/etaye/actions/runs/46255775806/job/141323998298) |
| Real stack | 16 browser journeys, both reverse-proxy modes and the four-image scan step passed. The two booking journeys cover one winner and retained input, the registration handoff and replay. The separate database-outage test was verified locally. [Package verify](https://github.com/Aymenchaghoub/etaye/actions/runs/46255775827/job/141323980254) |
| SonarQube | The API, Web and Tooling gates passed with zero open PR findings. [SonarQube Cloud](https://github.com/Aymenchaghoub/etaye/actions/runs/46255775800) |

The two archived specimen interaction limitations remain documented. D-34 stays open with the receipt-policy review now triggered and awaiting Aymen's decision. D-49 stays open for the screen-reader release pass and the remaining drawer checks. The merge did not request a deployment. [Design review](https://github.com/Aymenchaghoub/etaye/blob/ac74f7bf1b3c72b27c4a9bf7ce7120c850360a63/docs/design/reviews/2026-11-28-story-4-2-design-review.md) · [Deferred work](../planning-artifacts/deferred-work.md)
