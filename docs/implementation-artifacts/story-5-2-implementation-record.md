# Story 5.2 implementation record

2026-12-09. Branch `feat/5.2-generate-bounded-clinician-brief`, based on `main` at `26a3aa5` (no pull request existed at baseline). Authorization: UD-153 (story) and UD-159 (migration option A and the amended [BMAD plan](plan-5-2-generate-bounded-clinician-brief.md)); the global development flag stays false. The invocation pinned `review none`: the independent review is a separate step after the pull request. Work was done by three agents in turn on the same worktree (Codex, Antigravity, Claude); this record covers the final verification run on the exact candidate. Nothing in it is a design approval, a running-UI approval or a merge authorization.

## Delivered scope

- Contract: brief behavior documented on the existing operations (purpose filter, structured statements, citations, acknowledgements, stale-watermark and quota outcomes) with the regenerated Web SDK.
- API: Flyway `V23__bounded_clinician_briefs.sql` (non-additive, UD-159 option A) and the demo-only `V24__reset_bounded_clinician_briefs.sql`; evidence projection, bounded deterministic brief composer, scoped task claim with quota and safety deadline, acknowledgement of one exact version, and server-derived source selection.
- Web: `apps/web/src/brief/` (S-18 brief, S-40 tasks, I-14 generation dialog) connected from the record, patient and scheduling pages, using the shared practitioner shell.

## Corrections made in the final pass

- `BriefComponents.test.tsx` (added by the previous agent) failed four Vitest cases. All four causes were in the tests: the `fetch` stubs had no `/csrf` branch, so every mutation was answered 404 before the simulated outcome; one assertion expected copy that does not exist ("Échec du calcul" instead of "Tâche en échec"); a fixture removed `recordId` from a brief task, which `taskBelongsTo` rightly rejects as an invalid scope; and the "Tâches" link exists twice. No assertion was weakened. The HTTP semantics were checked against the contract: generation stale watermark and idempotency conflict are 409 (`STALE_RECORD_REVISION`, `IDEMPOTENCY_CONFLICT`); a stale optimistic version on acknowledge or cancel is 412 (`STALE_VERSION`).
- `BriefBranches.test.tsx` adds 33 business-branch tests: practice and record scope checks, 401/403/404 refusals while previewing and polling, quota (429), outage, stale watermark, the 24-hour receipt-expiry rule, reused-request notice, existing-version notice, citation labels and stale-brief reading marks.
- I-14 modal: `brief.css` overrode the shared dialog layout so the whole overlay scrolled and the footer left the screen. The three overriding rules were removed; the body now scrolls inside the modal, the footer stays visible and the keyboard stays trapped (new Playwright case). The scrolling body is a named region and its source heading is focusable, which clears the axe `scrollable-region-focusable` rule without a lint suppression.

## Executed verification (candidate with the changes above)

| Check | Result |
|---|---|
| API `./mvnw -B -ntp verify`, Java 25 | 372 tests, 0 failures, BUILD SUCCESS, coverage checks met (371 tests, JaCoCo 94.77 % lines and 86.04 % branches before the review fixes below) |
| Web `pnpm verify` | ESLint, SDK drift, `tsc -b`, 269 Vitest tests, coverage floors met, no new lint debt |
| Web `pnpm build` | passed |
| Web `test:smoke:coverage` (stubbed) | 357 passed, 0 failed, 0 flaky |
| Web combined LCOV | 97.06 % lines, 86.57 % branches (gate 90 % / 85 %) |
| `python3 tools/validate_docs.py` | no errors (documentary checks only, not application behavior) |

The first full stubbed run of the pass had one failure, `attendance.spec.ts` "verifying a lost reply…" (focus assertion timed out at 5 s). It passed 3/3 alone, the whole spec passed 21/21, and the next two full runs were green: a focus-timing flake under load, not a regression. The earlier real-stack run of 12:28 failed once on a Playwright `ENOENT` while writing traces to `test-results` and passed 2/2 on retry.

## Review triage of PR 204 (CodeQL and CodeRabbit)

| Finding | Decision |
|---|---|
| CodeQL XSS and URL redirect on `href` in `BriefUi.Link` and `EntryHeader` | Fixed: links pass through `internalHref`, which keeps only local paths and anchors. Unit-tested with `javascript:`, `//host` and `/\host`. |
| CodeQL missing enum case in `BriefEvidenceService` | Fixed: the multi-label cases are split so each `SourceKind` has its own case. |
| `returnTo` longer than the 128 characters the sign-in endpoint accepts (exact-version brief link, 143 characters) | Fixed: `serverReturnTo` omits a longer path; the client restores the direct brief link itself. Unit-tested. |
| Mixed-unit statement named a unit it did not cite | Fixed: only cited units are named, the rest are counted. Tested with three units. |
| "No change since the visit" shown for a brief cut by its limits | Fixed: a `BRIEF_LIMIT_REACHED` gap switches the message to a limited-output one. Tested. |
| Freshness and acknowledgement marks read from two statements | Fixed: the watermark is read after the marks and only grows, so a stale mark is never shown beside a current version. Not covered by a deterministic race test. |
| Task-list read failure hidden behind "Pas encore de brief" | Fixed: a notice with a retry, and no new request offered while the list is unknown. Tested. |
| Receipt expiry reported as "Dossier modifié" | Fixed: a distinct "Délai de reprise dépassé" state. Tested. |
| Task detail hid failed record or draft reads | Fixed: local notices with a retry, task kept visible. Tested. |
| Choice-only preparation projects no source excerpt | Deferred as D-89 (source revisions are immutable and V23 must not be edited); the brief citation is not affected. |
| Record lacked the N−1 and recovery outcomes | Documented in the section below. |

## Independent review (Zcode, GLM-5.4)

One guarded read-only review with three angles ran on head `8dcdfa3` through the `review` profile (maximum effort, Bubblewrap read-only mount, only Glob, Grep, Read and TodoRead visible; a probe confirmed that no tool can write). The installed ZCode CLI was 0.18.3 while the wrapper pins 0.18.0, so the profiles were revalidated with a copy of the wrapper pinned to 0.18.3 (doctor, tool inventory and a write attempt) without changing the shared ecosystem. The reviewer ran no code, so test results, the running UI and the specimens were not inspected by it. It reported four findings and no blocker. The implementing agent verified each against the code:

| Finding | Verification and decision |
|---|---|
| 1. After a calculation succeeds on a record without a brief, the page keeps "Pas encore de brief" and offers a new generation, because the version list is never reloaded (important) | Confirmed in `BriefPage.receiveTask`. Fixed: a terminal polled task reloads the version list. A unit test reproduces the scenario and fails without the fix. |
| 2. A replay that adds `sourceRevisionIds` is answered with the existing task | Refuted. `BriefTaskService.request` throws `BRIEF_SOURCE_SELECTION_FORBIDDEN` for `customSources` before the receipt lock, so a replay carrying a subset is refused like a first request. |
| 3. The citation `excerpt` is the composer's fact text, not the text of the cited source revision | Behavior confirmed and deliberate for structured facts; the web brief opens the real excerpt from the source. Deferred as D-90 because the mechanical support check of stories 5.3 and 6.3 must not compare a statement with itself. |
| 4. Contract wording: the cancel permission label `AUTHORIZED_TASK_CANCELLER` is undefined and the acknowledge text says "exact current version" | Confirmed, wording only. Fixed in the contract, its README and the regenerated SDK comments; the server behavior (the version named by the path, matched by `If-Match`) is unchanged. |

The full reviewer report is local at `/tmp/etaye-story-5-2-evidence/zcode-review-report.md`.

## Upgrade, N−1 and recovery outcomes (UD-159)

Rehearsed in throwaway PostgreSQL 18 containers by the earlier implementation sessions; this pass re-read the result lines of their logs. The migration files rehearsed are byte-identical to the committed ones (SHA-256 `6406e8c7…` for V23 and `a44c937a…` for V24, recorded in `n-minus-one-candidate-migrations.sha256`).

| Outcome | Observed result |
|---|---|
| Upgrade from V22 | Flyway applied V23 and V24, validated 24 migrations, and left the running prior API container untouched. A first attempt on a throwaway database was refused with `permission denied to set parameter "etaye.brief_dispatch"` at V23 line 263; its cause was not re-analysed in this pass and the later run succeeded. |
| Prior API (N−1) on the upgraded database | The prior API image booked, wrote and replayed one preparation version, staff read it and acknowledged it; the record revision advanced by 2. Exact preparation projections went from 3 to 4 after that write. |
| Prior API after backup and restore | The prior-schema backup, archive catalogue and single-transaction restore matched the data and Flyway fingerprints; the prior API then repeated the journey with a revision delta of 0. |
| Prior API with history | Two versions written and replayed, staff read and acknowledged, delta 0. |
| Failed candidate | A deliberately failed candidate was fully rolled back, including the Flyway history and business data. |
| Expand-only staging gate | `review_sql` refuses V23 (a `DO` block and five `CREATE TRIGGER` statements) with gate exit 3. This is expected under UD-159 and is why the staging gate and live Neon stay outside the authorization. |

Not proven: the exact revision of the prior API is not recorded inside its exported tree (it is the baseline checkout of this story, `main` at `26a3aa5`); no V21 database was re-run in this pass; concurrent-insert atomicity is covered by the committed migration tests rather than by the rehearsal logs. A choice-only preparation projects no source excerpt (D-89).

Evidence files (local, not committed): `/tmp/etaye-story-5-2-evidence/` (API and Web logs, migration upgrade, N−1 and recovery rehearsals recorded by the earlier agents, JSON reports) and `/tmp/etaye-story-5-2-web-evidence/` (visual captures including `i-14-defilement-1280-clair.png`). The N−1 and recovery logs were produced before this pass; this pass re-read only the upgrade and validation tails.

## Residual risks and limits

- Visual evidence is Playwright captures of the stubbed UI against the offline S-18/S-40/I-14 specimens. Figma was readable only partially (Starter quota), so original tokens beyond those specimens are unverified and running-UI approval is not given.
- Keyboard scrolling of the I-14 source list depends on the heading focus and the browsers' native scroller focus; it was exercised in Chromium only.
- The non-additive migration is authorized for development, isolated rehearsal and review only. The staging gate, live Neon, delivery lock, promotion and merge remain outside the authorization.
- No clinical validation or compliance claim is made. Briefs are deterministic compositions from synthetic data, drafts for clinicians, never published.
