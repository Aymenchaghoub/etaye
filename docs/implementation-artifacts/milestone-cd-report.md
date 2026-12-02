# Milestone report — Continuous delivery (epic 11), state at 2026-12-02

Written by story 11.7 (UD-126). Facts only: identifiers come from Git and from the workflow runs; no figure appears that was not taken. **Status: not closed.** The milestone closes when the retirement plan of the [runbook](../operations/cloud-demo-runbook.md#retirement-plan-of-the-demonstration-path-story-117) is done, and that waits for a live promotion and a rollback drill (D-82, AT-052-B).

## What each story delivered

| Story | Delivered | Merged / state | Live evidence |
| --- | --- | --- | --- |
| 11.1 | Environments, secrets and configuration reference (ADR-016 to ADR-018) | merged, #133 | none (documents and templates) |
| 11.2 | The `staging` environment, its federated credential and minimal role | merged, #137 | identity verification workflow |
| 11.3 | Automatic release-to-staging chain, no traffic | merged, #141 | run `46917083302`: candidate staged, digests equal the manifest, traffic unchanged |
| 11.4 | Migration of the staging database with a backup, expand-only gate, restore | merged, #144 and live-run fixes | run `46905958467`: V15 to V19 applied; verification runs `46905971155`, `46909945421` |
| 11.5 | Smoke checks and gated traffic switch with rollback | merged, #147 and live-run fixes (#159, #160) | run `46917083302`: smoke passed, runner rule added and removed |
| 11.6 | Secret manifest and drift check, written rotation, infrastructure and log guard rails, scanner self-test, fail-fast on a blank database secret | on branch `feat/11-6-guard-rails`, pull request not opened (GitHub Actions outage) | none yet |
| 11.7 | Strategy and runbook updates, this report, the retirement plan | this branch, rebuilt from `main` after 11.6 | none |

## Live findings that were not in the design

The pinned nginx base ages and fails the vulnerability review (fixed by upgrading the Alpine packages at build time); the pinned PostgreSQL client needs the root certificates of the host; the administrator role needs membership of the owner role and the `btree_gist` extension; the edge answers 421 on the revision address, not 401; Azure Resource Manager answers 503 now and then (reads are retried); a run can leave a runner rule open (removal retried, the next run clears it first); the restore of the database failed once and its cause is unknown.

## Measured effort

Taken from Git: the authorization of story 11.1 was merged on 2026-12-01 at 15:22 (UTC+1) and the first fully green delivery run (`46917083302`) started on 2026-12-02 at 15:38 UTC, about 25 hours of wall-clock. That is elapsed time, including waits for CI and for the operator, not working effort. **The number of working sessions was not recorded and is not stated** (the estimate of the milestone proposal, 13 to 17 sessions, stays an unmeasured estimate).

## Not proven

The traffic switch and its rollback live; the authenticated checks (D-82); the in-place restore on Neon (D-81); the dynamic proof that the previous release runs on the candidate schema (D-80); the push protection setting is read by hand; the required GitHub checks on stories 11.6 and 11.7 (outage).

## Deferred, with resumption triggers

D-80, D-81, D-82 and the retirement steps (D-84 of the deferred register); story 11.8 (domain) after 11.6, with its own phase 0 and authorization.
