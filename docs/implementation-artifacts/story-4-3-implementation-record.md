# Story 4.3 — Cancel an appointment

Story 4.3 increment 1 is done and merged. The end-of-story review under UD-96 was triaged and its fixes verified, the running interface was approved under UD-97, and the final revision and merge under UD-98. Aymen authorized development under UD-95. The application and evidence use synthetic data. Rescheduling and patient move (I-11, `rescheduleAppointment`, `moveOwnAppointment`) stay with D-22 and staff cancellation after check-in stays with D-71. [Context packet](story-4-3-context-packet.md) · [BMAD spec](spec-4-3-cancel-appointment.md) · [Approved specimens](https://github.com/Aymenchaghoub/etaye/blob/ac74f7bf1b3c72b27c4a9bf7ce7120c850360a63/docs/design/reviews/2026-11-29-story-4-3-specimens/index.html)

## Implementation

- **Contract.** `Appointment.cancellationReason` is optional and appears only in the staff detail and the staff cancellation response. Two stable 422 codes, `APPOINTMENT_NOT_CANCELLABLE` and `CANCELLATION_CUTOFF`, and the check order (hidden, stale, state, cutoff) are documented in the [API guide](../contracts/README.md). Operation IDs and paths did not change and the generated SDK was regenerated. [OpenAPI](../contracts/openapi.yaml)
- **Persistence.** Migration V18 adds `cancellation_reason` and `cancelled_at` to `appointment`, a state-consistency check, a column-limited UPDATE grant for the runtime role and the cancel operations in the receipt target check. The managed-demo guard now accepts schema history through V18, and the privilege catalog and migration-count assertions follow the new migration. [V18](../../apps/api/src/main/resources/db/migration/V18__appointment_cancellation.sql)
- **API.** `SchedulingService.cancel` follows the booking lock order, resolves a committed receipt after authorization and before the version and cutoff checks, locks the row, classifies the refusal and repeats `version`, `BOOKED` and `start_at > clock_timestamp()` in the UPDATE. The row change, audit event (previous version, no reason), deduplicated outbox event and receipt commit together. A shared `IfMatchHeader` parser serves both controllers.
- **Web.** `cancellation.tsx` holds the I-12 dialog state machine of the approved v2 specimens (required, too long, pending, stale, refreshed, cutoff, terminal, limited, unavailable, uncertain, discard and exit-after-uncertain). S-16 gains the eligible action, the protected reason row and the read-only notices. S-26 moves future cancelled appointments to Historique. A stale or unverified exit leaves an explicit page-level refresh or verification.

## Disclosed differences from the specimens

| Difference | Reason |
|---|---|
| Detail title `Détail du rendez-vous`, no `Détail` panel heading, `Praticien`, white work canvas and the portal list layout | These come from the approved 4.2 running UI. Only the cancellation states were added. |
| Field error `Retirez les caractères non lisibles du motif.` | The server refuses control characters, which the specimens do not show. |
| Reason limit counts UTF-16 units | Same measure as the server's `@Size`. |
| The retry after 429 waits for `Retry-After` (1 to 60 s) | The specimen shows a disabled retry without a duration. |
| Specimen long patient name, practitioner role and the staff scheduler header are fixtures | The application shows the signed-in role and the stubbed synthetic fixture. |

## Verification

| Check | Executed evidence |
|---|---|
| API and persistence | After the review fixes, Java 25 `./mvnw -B -ntp verify` passed **326 tests** (13 in `CancellationHttpTest`) and every JaCoCo check. The new tests cover staff and own cancellation, hidden and foreign parity, CSRF, revoked link, administration-only denial, header, reason and state boundaries, elapsed start, same-key replay, changed-request conflict, old booking receipt replay, two competing cancellations, a booking racing a cancellation and rollback of audit, outbox and receipt failures. |
| Web | After the review fixes, Node 26.13.1 `pnpm verify` passed 26 files and **189 tests** with the SDK drift check, and `pnpm build` passed. The full Chromium smoke passed **269 tests** (21 in `tests/cancellation.spec.ts`) with automated axe-core on every dialog and detail state. Two earlier full runs each had one unrelated test fail under load (three in the first run); each passed alone and in the clean rerun. |
| Real stack | On a loopback package rebuilt from the post-review code, the three cancellation journeys and the two existing booking journeys passed. They cover a patient cancellation seen by a separate staff session, a stale staff cancellation after the patient cancelled first, and a lost reply verified with the original key and body. The existing real outage spec was not rerun. |
| Visual evidence | 48 matched application and specimen pairs: nine sampled selections at 1440×1024 and 390×844 in both themes, and three I-12 states at 1024×768 and 768×1024 in both themes. I opened 19 pairs across all nine selections at both widths and the tablet sizes, found the button order and the portal button size differing from the specimens and corrected them, then recaptured the set and reopened one portal pair. The comparison page is `../etaye-design-receipts/2026-11-30-story-4-3-runtime/index.html`. Application states use injected API responses on the Vite server. |
| Not run | The changed-line coverage gates, the compiler and ESLint debt checks, HawkScan (no API key) and the D-49 screen-reader pass. Application test results and visual evidence stay separate. |

## Review

One guarded Zcode review under UD-96 used CLI `4.0.0-50`, runtime `0.18.0` and model `GLM-5.4` (session `sess_581681d6-f5ba-4083-ae24-b1a740b04049`, seven model requests) in an isolated directory with execution, editing and delegation tools disabled. It read the complete diff against baseline `3f2322f341236ebaa7488b9de720fcece28149df` (SHA-256 `1e88151a13c75f9883344baacfcbf96f607cf64818d98fd6007d0629044b4339`), the story excerpt, the spec, the arbitration record, the executed checks and three context files. The report covers silent failures, edge cases and acceptance compliance. Its SHA-256 is `2462c79b843445721983552fe8369533f47b4693b44931fc8a8e6b270209eea8` and the local copy is `bmad-zcode-glm-5.4-review.md` in the review directory. [Finding-by-finding triage](spec-4-3-cancel-appointment.md#review-triage-log)

Of 16 triaged entries, 10 were fixed, 5 were rejected with a stated reason and 1 was not a code finding. The fixes cover the confirmation title of a replayed or re-read terminal row, the re-read offered after a 503, the CSRF rejection that wiped the reason, blank-looking and invisible-only reasons on the server, focus after recovery re-reads, the deterministic booking-versus-release test, replay binding, the field error for control characters and the pending, refresh-failure and partial-notice tests. The visual captures were taken before these fixes. The fixes change no layout except the page-level notices, which keep the approved wording.

## Pull request review

[CodeRabbit's full review](https://github.com/Aymenchaghoub/etaye/pull/121) returned eight threads, all triaged and fixed. The If-Match parser lost its unreachable overflow branch. A rate-limited retry after a 503 keeps the unconfirmed marker. Typing no longer moves focus out of the reason field after a validation error. A late re-read of one appointment is ignored once another is selected. The contract README states the real order of the staff checks. The real journeys now match the booked interval and assert that it is offered again. The approval record states that the comparisons predate the review fixes. The SonarQube Web gate reported 79.8% new-code coverage against 80%. The smoke suite now covers the refusal and stale-refresh recovery branches in separate tests so that their browser coverage is recorded.

## Running UI approval

On 2026-12-01 Aymen replied “Oui, je valide” to the running-interface approval request. [UD-97](../planning-artifacts/decisions-assumptions.md#story-43-running-interface-approval--2026-12-01) covers the interface as presented in the 48 matched comparisons, which were captured before the review fixes, and on the local package at port 4197, which was rebuilt from the post-review code, including the differences disclosed above. The tree was not yet committed. Its identity is baseline `3f2322f341236ebaa7488b9de720fcece28149df` plus a diff of `apps`, `infra` and `docs/contracts` with SHA-256 `8c603eaeb55b1876ed4497b6e5795d223a112e235fff39eef79580461ac31bca`. The comparison page has SHA-256 `56508fc40408033bc711084d66efb913350be304de646a2b4826d468123b8d8e`. The D-49 screen-reader pass, delivery and merge are separate decisions.

## Final approval and merge

Aymen authorized merging [PR #121](https://github.com/Aymenchaghoub/etaye/pull/121) under UD-98. The squash commit is `6ccc29fd5feee1abd97c267c6dcab08caae0dc9a`, merged from head `032c6050ead9cc2b074a3ab268df462114b3638c`.

| Check | Executed on the approved PR head |
|---|---|
| Required checks | 15 passed and 2 were not applicable (SonarQube Tooling and the CodeRabbit status). API verify, Web verify, Package verify, planning checks, dependency review, CodeQL and the SonarQube API and Web gates passed. |
| Changed-line coverage | Locally on the pushed head before the review fixes: API 70/72 and Web logic 12/12. SonarQube reported 95.0% new-code coverage for the API. The Web gate had reported 79.8% against 80% and passed after the added recovery tests. |
| Review | CodeRabbit's eight threads and CodeQL's thread on `IfMatchHeader` were answered and resolved. The CodeQL finding and CodeRabbit's request to drop the unreachable catch were reconciled by letting an oversized version reach a chained, tested catch. |
| Repository | A new critical advisory on `cross-spawn` failed the dependency audit on every pull request. [PR #123](https://github.com/Aymenchaghoub/etaye/pull/123) overrode it to 7.1.2 before this merge. Failed Sonar and CodeQL jobs on the first runs came from a missing Maven Central download and a version mismatch between the CodeQL init and analyze pins, fixed by [PR #124](https://github.com/Aymenchaghoub/etaye/pull/124). |

D-22 keeps rescheduling and patient move, D-34 the receipt retention decision, D-49 the screen-reader release pass and D-71 staff cancellation after check-in. The merge started normal CI only. No deployment was requested.

## Open

D-34 retention, D-49 and the measured M2 budget remain open.
