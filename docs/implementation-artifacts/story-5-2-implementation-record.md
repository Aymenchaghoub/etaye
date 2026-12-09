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
| API `./mvnw -B -ntp verify`, Java 25 | 371 tests, 0 failures, BUILD SUCCESS, coverage checks met; JaCoCo 94.77 % lines, 86.04 % branches |
| Web `pnpm verify` | ESLint, SDK drift, `tsc -b`, 222 Vitest tests, coverage floors met, no new lint debt |
| Web `pnpm build` | passed |
| Web `test:smoke:coverage` (stubbed) | 357 passed, 0 failed, 0 flaky |
| Web combined LCOV | 97.06 % lines, 86.57 % branches (gate 90 % / 85 %) |
| `python3 tools/validate_docs.py` | no errors (documentary checks only, not application behavior) |

The first full stubbed run of the pass had one failure, `attendance.spec.ts` "verifying a lost reply…" (focus assertion timed out at 5 s). It passed 3/3 alone, the whole spec passed 21/21, and the next two full runs were green: a focus-timing flake under load, not a regression. The earlier real-stack run of 12:28 failed once on a Playwright `ENOENT` while writing traces to `test-results` and passed 2/2 on retry.

Evidence files (local, not committed): `/tmp/etaye-story-5-2-evidence/` (API and Web logs, migration upgrade, N−1 and recovery rehearsals recorded by the earlier agents, JSON reports) and `/tmp/etaye-story-5-2-web-evidence/` (visual captures including `i-14-defilement-1280-clair.png`). The N−1 and recovery logs were produced before this pass; this pass re-read only the upgrade and validation tails.

## Residual risks and limits

- Visual evidence is Playwright captures of the stubbed UI against the offline S-18/S-40/I-14 specimens. Figma was readable only partially (Starter quota), so original tokens beyond those specimens are unverified and running-UI approval is not given.
- Keyboard scrolling of the I-14 source list depends on the heading focus and the browsers' native scroller focus; it was exercised in Chromium only.
- The non-additive migration is authorized for development, isolated rehearsal and review only. The staging gate, live Neon, delivery lock, promotion and merge remain outside the authorization.
- No clinical validation or compliance claim is made. Briefs are deterministic compositions from synthetic data, drafts for clinicians, never published.
