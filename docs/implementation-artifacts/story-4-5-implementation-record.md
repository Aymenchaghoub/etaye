# Story 4.5 implementation record

Story 4.5 implements private visit preparation and exact-version read acknowledgement. See the [Phase 0 packet](story-4-5-phase-0.md), [approved BMAD spec](spec-4-5-visit-preparation.md) and [story](../planning-artifacts/epics/epic-4.md#story-45-prepare-a-visit-and-inspect-patient-reports). Aymen approved A1, B1 and C1 under UD-147 and authorized development under UD-148. The global development gate remains false. The implementation was built in `feat/4.5-build` and fast-forwarded into the local story branch `feat/4.5-visit-preparation`, based on `05593bddea845a91c441955c25337c26c1932d5a` in `/home/aymen.chaghoub/Projets/etaye-story-4-5-build`.

## Implementation decisions

- V21 is the staging schema expansion. The exact appointment row serializes competing preparation writes and scheduling transitions. The draft's author and grant are immutable, and its private revision advances after submission. Visible cabinet versions are derived exclusively from submitted statements and acknowledgements. Each receipt resolves the original immutable effect under current access.
- Draft text is kept only in the authorized active page during a conflict or ordinary failure. Session recovery keeps the last confirmed save and unsaved or unconfirmed states distinct. The browser verifies the same account, grant and route before loading the saved draft again. A missing write reply requires reading the server before another explicit write.
- The clinician view uses the existing record identity banner and a separately authorized record read at the exact appointment's record. Statements keep their original source, author and date. The exact acknowledgement has its own author and date. No clinical validation, publication, clinician brief action or patient notification is part of 4.5. The encounter-start fence is available for story 6.1 to write atomically with its future command.
- V22 extends the disposable synthetic reset definition. The managed demo bootstrap reuses that definition after recognizing the exact V21 schema history. The staging migration image uses the schema-only location, so V22 is absent from staging Flyway history.

## PostgreSQL and compatibility

The isolated PostgreSQL 18 rehearsal used the V20 API binary served by staging before 4.5 and the migrator pinned to `sha256:376af5091805e07d163064dc592167dd3bb10d1bb2a981db21fdfc1e26ccb006`. The V20 API committed synthetic clinical and scheduling registrations, staff and patient booking and cancellation, and checked a patient in. Flyway applied one migration on V20, validated V21 and executed zero migrations on repeat. Existing receipt fingerprints and the direct `INSERT` and `SELECT` runtime grants on `idempotency_receipt` matched. The V20 API replayed its original outcomes and wrote new registrations and completion on V21. The candidate replayed the historical receipts and made new writes through D-34. Restarting the V20 API on V21 replayed both generations of legacy receipts and wrote new registrations. The rehearsal used local disposable containers. A second run submitted a real preparation and recorded its exact acknowledgement on the candidate. After restarting the old API and exercising legacy writes on V21, it restarted the candidate and recovered the unchanged statement, acknowledgement and exact outcomes from both receipts. This verifies application rollback and forward recovery with V21 retained.

The runtime-role catalogue asserts forced RLS, table ownership and the exact direct table and column grants for the new preparation tables. The API tests use real roles and check private projection, exact immutable outcomes, non-clinical and inter-practice denials, optimistic versions, concurrent saves and acknowledgement, expired receipt replay, closure, and transactional rollback after an injected outbox failure.

## Local verification and review input

Application revision `14e34f30f2a525a44af1bfc9b838c6e2c83dd41a` passed all 354 Maven tests, including five preparation integration cases. JaCoCo accepted the existing coverage floors. The changed API code covered 243 of 249 executable lines (97.6%). Web lint, SDK drift, TypeScript, 197 Vitest tests and the local Web image build passed. Both real preparation journeys passed with the packaged application. The focused stubbed browser checks passed for lost reply reconciliation and a stale acknowledgement followed by loss of record access. The additive guard accepted V21. The tooling suite passed 690 tests during this implementation. A full run on a newly provisioned package passed 20 real browser tests, with no skipped, failed or flaky result. The role initialization checks passed under the local and managed non-superuser provisioning patterns. The cloud reverse proxy passed the restricted ingress, session routing, rejected writes and invalid-configuration cases. Changed Web logic coverage reached 7 of 7 lines. The running review index loaded all 76 captures and had no horizontal overflow at 320 CSS px. The first full stubbed browser run passed 307 tests and reported 83.91% combined branch coverage against the existing 85% floor. This prompted the focused browser scenarios in the follow-up.

[Opened captures and dimensions](../test-artifacts/story-4-5-runtime/README.md) · [Running UI review](https://github.com/Aymenchaghoub/etaye/blob/ac74f7bf1b3c72b27c4a9bf7ce7120c850360a63/docs/design/reviews/2026-12-05-story-4-5-running-review.html)

The local package scan reported zero High or Critical findings for the API, Web and migration images. The disposable PostgreSQL image reported 90 High and two Critical occurrences. This package-only image retains the existing [PostgreSQL baseline exposure and review triggers](../operations/deployment-readiness.md#7-sboms-trivy-0762-image-scans-and-ghcr-release-design). Azure uses a managed PostgreSQL service. No deployment configuration was changed.

The required independent review uses one guarded Zcode run on GLM-5.4. The guarded review used local session `sess_63fe0868-b034-46f9-90ed-93e1171a4a5d`.


## Independent BMAD review

Zcode CLI runtime 0.18.0 ran one guarded GLM-5.4 review in an isolated directory on `f2e66b2dee776d324ab9655f42f31399c8551d93`. Editing, execution and delegation were disabled. Two interrupted streams were resumed in the same local session. The report covered silent failures, edge cases and acceptance criteria. The reviewer read the text diff and supporting records. The review did not execute checks or inspect binary captures, and unchanged dependency implementations were outside its file inputs. See the [finding triage](spec-4-5-visit-preparation.md#review-triage-log).

The follow-up explains answer validation failures, restores focus after comparison, carries the patient target-size token into the exit dialog, and verifies the acknowledgement rollback and receipt expiry alongside additional PostgreSQL and browser cases. This is the remediation of the single reviewed candidate. The original source SHA and follow-up revisions remain separately traceable.

The post-review source revision is `f5cea8fed4b0d80786703de1d53837d0b3ea2a14`. Both focused packaged browser journeys, all eleven stubbed preparation cases and all seven focused preparation API tests pass. The real PostgreSQL outage test passed through the Vite readiness page and the packaged API after a failed attempt against the demo warmup route, which redirects away from the readiness page. The full verification on that application revision is recorded below.


## Final local verification — 2026-12-06

| Check | Result at application revision `f5cea8fed4b0d80786703de1d53837d0b3ea2a14` |
| --- | --- |
| API `clean verify` | 356 passed with no failures, errors or skips. JaCoCo floors met. Changed executable lines 244 of 249, 98.0%. |
| Web lint, generated SDK check, types and packaged build | Passed with the pinned Node and pnpm versions. |
| Web Vitest | 197 passed across 26 files. Changed measured TypeScript lines 7 of 7. |
| Browser and combined coverage | 312 of 316 passed in the full instrumented run, including all 11 preparation tests. Four historical cases timed out during concurrent API/package checks. All four passed in the separate single-worker run. Combined reports from the two runs on the same sources reached 96.55% line and 85.15% branch coverage. The first run remains recorded as failed. |
| Fresh local package and cloud proxy | 20 real browser journeys succeeded without flakes or skips. The authenticated practice and portal journeys, verified security headers, cloud reverse proxy and invalid configuration refusals passed. The two preparation flows also passed separately. |
| Flyway | V21 passed the additive guard. The two-version PostgreSQL rehearsal verified legacy data and writes and persistence of both preparation receipts through an application rollback. |
| Image scan | Zero High or Critical findings for API, Web and the migrator. PostgreSQL's local development image retained 90 High and two Critical occurrences under the existing upstream reserve. |
| Documentation and workflow | Documentary validation and actionlint passed. The implementation tooling run passed 690 tests, and the final focused scope, validation and migration guard reruns passed 116 tests. |

The local Zcode report digest is `f7a9270f3716ef46e58459603f0bb78be04fddfcd7c09a95a42be9b63860dae2`. The running application is available from the [local review page](https://github.com/Aymenchaghoub/etaye/blob/ac74f7bf1b3c72b27c4a9bf7ce7120c850360a63/docs/design/reviews/2026-12-05-story-4-5-running-review.html) and the original [approval record](../planning-artifacts/decisions-assumptions.md#story-45-development-authorization-and-final-review--2026-12-05). Aymen approved the running interface and proceeding to the pull request under [UD-149](../planning-artifacts/decisions-assumptions.md#story-45-running-interface-approval--2026-12-06). [PR #180](https://github.com/Aymenchaghoub/etaye/pull/180) carries the GitHub checks. CodeRabbit skipped its initial head because 124 eligible files exceeded the 100-file limit. Copilot reported insufficient quota. The repository review filter now excludes only the binary running captures, preserving their index and the code, tests, migration and contract for review. Merge authorization remains separate.

## Pull request review and verification

The [CodeRabbit review](https://github.com/Aymenchaghoub/etaye/pull/180#pullrequestreview-6207197412) examined `45b53df0e4c3fef25e2d9dad988cf325d445887b`. Its eleven inline findings and two additional observations led to the following dispositions.

| Area | Follow-up |
| --- | --- |
| V21 lock order | Add the portal-link constraint before the appointment constraint, matching portal cancellation. Both historical relations and their new composite keys are retained. V21 has yet to reach the staging history. |
| Optimistic concurrency and privacy | Bind the patient ETag to its portal grant and draft revision. A replacement link invalidates all preconditions from its predecessor, including the empty revision. The cabinet projection and its ETag continue to depend only on submitted history. |
| Encounter fence | Story 6.1 owns the writer in the encounter-start transaction, as approved in [Phase 0](story-4-5-phase-0.md#approved-design-scope). Story 4.5 reads the fence and tests write refusal after it is set. Check-in preserves the open preparation window. |
| Patient recovery | Warn on unsaved input before expiry and when reloading or closing the tab. At expiry hide the form and recover the last confirmed draft through the existing access recheck. While the same grant remains authorized, preserve unsaved input when a visibility recheck discovers a closed visit and offer read-only comparison. |
| Agenda transition | Prevent leaving for preparation while an attendance form, pending request or uncertain attempt owns the workflow. |
| Contracts and visual evidence | Document the original If-Match for retries and the first private PATCH. Require sharing confirmation in OpenAPI. Record a receipt when a fresh acknowledgement key returns a prior reading, without duplicating audit or outbox events. Correct the failed-read and revoked-access reference links. |
| Build gates | Replace the deprecated AssertJ assertion with a typed list assertion. Add browser cases for preparation recovery and attendance navigation. The previous [API run](https://github.com/Aymenchaghoub/etaye/actions/runs/47587437324) failed the compiler debt check and the [Web run](https://github.com/Aymenchaghoub/etaye/actions/runs/47587437314) measured 84.94% against the required 85%. Coverage floors are unchanged. |

Eight focused API/PostgreSQL cases, twelve preparation browser cases, the attendance verification case and the Web package build passed locally on the corrected sources. Documentary validation passed against the revised OpenAPI contract. The exact-head CI and release evidence are tracked on the PR.

## Approval and merge — 2026-12-06

[UD-150](../planning-artifacts/decisions-assumptions.md#story-45-final-interface-and-delivery-approval--2026-12-06) approves the running additions and authorizes merge and automatic staging delivery. GitHub squash-merged [PR #180](https://github.com/Aymenchaghoub/etaye/pull/180) into `2a0b56a49c71f0ca052c52bc7eaf1298ddb3bd3a` with the same tree as the approved head `624a8c249e8ef585c54eafc31e1631493b25f8cd`. The update used branch protection and all 22 review conversations were resolved. CodeRabbit's quota limited the final incremental request. The [PR record](https://github.com/Aymenchaghoub/etaye/pull/180#issuecomment-7454418255) separates that limit from the two completed reviews.

- [API CI](https://github.com/Aymenchaghoub/etaye/actions/runs/47628077105) ran 358 tests and verified 99.3% changed Java coverage. The compiler debt check reported 42 unchanged diagnostics. The isolation report checked 40 scenarios with three documented pending capabilities.
- [Web CI](https://github.com/Aymenchaghoub/etaye/actions/runs/47628077147) ran 205 unit/component tests and 317 browser scenarios. Combined coverage reached 97.16% of lines and 85.89% of branches, with 100% of changed executable Web logic lines.
- [Package CI](https://github.com/Aymenchaghoub/etaye/actions/runs/47628077161) passed the 20 real-stack browser tests, PostgreSQL role provisioning and cloud proxy checks. The report-only scan found zero High or Critical results for the API, Web and migrator. The disposable PostgreSQL image retains its documented baseline.
- All nine mandatory checks and all three [SonarQube gates](https://github.com/Aymenchaghoub/etaye/actions/runs/47628077136) passed. The [final running comparison](https://github.com/Aymenchaghoub/etaye/blob/ac74f7bf1b3c72b27c4a9bf7ce7120c850360a63/docs/design/reviews/2026-12-05-story-4-5-running-review.html) shows the approved warning and exact revision provenance.

## Staging recovery guard — 2026-12-06

The automatic [run for the initial squash](https://github.com/Aymenchaghoub/etaye/actions/runs/47629033010) was cancelled during publication after the delivery library was found to protect V20 alone from automatic backup replay. Its Azure stage executed no steps. Azure held the previous revision at 100%, and the [read-only Neon verification](https://github.com/Aymenchaghoub/etaye/actions/runs/47629928513) passed 18 checks at V20.

[PR #181](https://github.com/Aymenchaghoub/etaye/pull/181) extended the failure guard to V21, so the workflow records Flyway read-back on failure and keeps the existing database. The local 690-test tooling suite, the nine required checks and the applicable SonarQube gate passed on `7ac66fc66e74d81d7f159be53b40a6b7778efcf4`. CodeRabbit answered the manual request with a quota limit. The targeted review and regression tests cover V21 both before and after application and when read-back is unavailable. The merge `c3324be7e70c7b4b5d248c2065618b8082ba5a7f` carries the application and migration SQL of PR #180 and starts the [replacement delivery](https://github.com/Aymenchaghoub/etaye/actions/runs/47630242438).

## Staging delivery

The [automatic delivery](https://github.com/Aymenchaghoub/etaye/actions/runs/47630242438) succeeded in all five jobs for `c3324be7e70c7b4b5d248c2065618b8082ba5a7f`. The candidate ran 11 release journeys with no skips or failures. Its API, cloud Web and migrator image scans reported zero High or Critical findings. The publish and verify jobs validated build provenance, three CycloneDX SBOM attestations, the final release record signature and the exact image subjects.

Flyway preflight passed all 18 checks. The workflow verified a 192,290-byte private logical backup, applied only V21, validated the schema and confirmed a second migrate executed zero changes. The backup was scoped to the runner under the existing retention policy. The authenticated smoke passed all eleven checks, including successful sign-in, a permitted practice read and both cross-practice refusals.

Azure read-back confirmed `ca-etaye-demo--git-c3324be7e70c-47630242438-1` healthy at 100%, with exact `SourceSha` and matching image digests. The candidate label and temporary runner rule were cleared. The two operator rules, Multiple mode, HTTPS-only ingress and the existing staging domain and certificate were preserved. Direct HTTPS verification with valid TLS returned 200 for `/connexion` and 401 for the anonymous session endpoint. Both staging switches read back as `true`. The prior revision `ca-etaye-demo--git-2cccde6ea1d4-47508586331-1` remains healthy and active at 0%. The rehearsal confirmed application rollback to that generation while keeping V21 and the preparation data in Neon.

| Published image | Digest |
| --- | --- |
| API | `sha256:748bdce5beb5ff831edf4843c2d2b665c3a3be821a8b2fbccb717efc5ed70f1f` |
| Web | `sha256:51cf377c9f21f972b8dd68bfc3e6d4e9a1831c64ed1b5192328e3cb023692004` |
| Migrator | `sha256:58f5ac8f0470e0540d045717a81d3bf8db65a4734142ad13527bb35deeef04db` |

The run retained `staging-delivery-evidence-1` with Azure, migration and smoke JSON, `staging-deployment-input` with the verified manifest, and the published release and candidate reports.
