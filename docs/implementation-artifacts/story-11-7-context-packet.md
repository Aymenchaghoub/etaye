# Story 11.7 context packet — Close the continuous-delivery milestone

**Phase 0, 2026-12-02. Development authorized under [UD-126](../planning-artifacts/decisions-assumptions.md#story-117-authorization-and-close-out-choices--2026-12-02)** (his chat request, confirmed by him with “oui pour ça” within the limits below, revocable), **limited to the non-destructive work**. Choices H1 to H5 were taken under his delegation ([UD-127](../planning-artifacts/decisions-assumptions.md#story-117-authorization-and-close-out-choices--2026-12-02)): no review page was shown; every choice is a **Proposal taken under delegation**. Requirements FR-019, FR-020; rule BR-018; journey J-08; acceptance test design AT-052 (operational evidence, no visual review).

## Baseline and gate

- **Verified observation.** Stories 11.1 to 11.5 are merged on `main` (`4f828d7`); story 11.6 is committed on `feat/11-6-guard-rails` and its pull request waits for GitHub Actions (outage on 2026-12-02), as does #158. This story is built on the branch of 11.6 and cannot merge before it.
- **Gate.** One written authorization for 11.7 alone, `development_authorized` left false. The destructive retirement steps are **not** authorized by UD-126 and wait for his explicit confirmation of each exact scope.
- **Review.** Local review, then CodeRabbit. Branch: `feat/11-7-close-milestone`.

## Sources read for this packet

Story 11.7 and AT-052 (epic 11); the milestone proposal; the packets of 11.1 to 11.6; `deploy-demo.yml`, `deliver-staging.yml`, `verify-staging-identity.yml`, `tools/identity_workflow_policy.py`, `infra/azure/app.bicep`, `tools/configure_cloud_edge.sh`; the live app (revisions, read-only); the Git history of epic 11; the deferred register (D-79 to D-82). Not re-read in full: the PRD, business rules, access matrix, functional journeys, UX, data and API documents and the test strategy (no behavior, role, data or screen changes). [Proposal until Aymen accepts that reading depth.]

## Facts (read-only, 2026-12-02)

- **F-1 The Basic fallback revision is already gone.** The revision `ca-etaye-demo--git-8ea8b9826685`, named as the Basic fallback in the runbook, is no longer listed: Azure no longer lists it (most likely pruned: the template keeps at most three inactive revisions, [To verify]). The live app has the serving revision `ca-etaye-demo--review-ip-restricted-180152` (100 % of the traffic, created 2026-11-28, `ip-restricted` profile) and three candidates at weight 0 from the live runs of 2026-12-02. The Basic path survives only as code: the `basic` access profile of `app.bicep` (the `visitor-auth` secret and the edge Basic challenge), `configure_cloud_edge.sh` and the runbook text.
- **F-2 Nothing has been promoted by the chain.** The traffic switch with its rollback is proven by stand-in tests only; live, `STAGING_PROMOTE` is unset and the authenticated smoke does not exist (D-82). The serving revision is therefore the only revision that has served real traffic since 2026-11-28, and it is the only rollback target.
- **F-3 What `demo` still is.** The GitHub environment `demo` holds variables only (`DEMO_MIGRATION_PUBLIC_KEY` and the three Azure identifiers) and is used by the manual workflow `deploy-demo.yml` (signed release verification, optional staging with a signed migration receipt). The identity policy `identity_workflow_policy.py` and `verify-staging-identity.yml` check that the staging identity is distinct from the `demo` identity.
- **F-4 A guard rail of 11.6 lives in `deploy-demo.yml`.** The read-only live assertion on the staging ingress runs through `stage_azure_demo.sh` in the `stage=false` mode of `deploy-demo.yml`. Retiring that workflow without a replacement would remove the only run path of that assertion.
- **F-5 Measured effort available.** Git gives, for each story, the dates of its authorization and merge pull requests (listed below). The number of working sessions was not recorded; it is **unmeasured**, and this milestone report states no figure that was not taken.

| Story | Authorization merged | Delivery merged | Note |
| --- | --- | --- | --- |
| 11.1 | 2026-12-01 15:22 (#132) | 2026-12-01 (before 21:23, #133) | secrets and configuration reference |
| 11.2 | 2026-12-01 21:33 (#136) | 2026-12-01 (#137), records 22:41 (#138) | staging identity |
| 11.3 | 2026-12-02 01:22 (#140) | 2026-12-02 02:24 (#141) | chain to staging, no traffic |
| 11.4 | 2026-12-02 02:42 (#142) | 2026-12-02 09:13 (#144), then live-run fixes until 16:17 (#151 to #159) | migration with backup |
| 11.5 | 2026-12-02 09:22 (#145) | 2026-12-02 11:37 (#147), then live-run fixes until 16:38 (#159, #160) | smoke and rollback |
| 11.6 | UD-124 (this branch) | not merged | guard rails |

From the authorization of 11.1 (2026-12-01 15:22) to the first fully green delivery run (`46917083302`, 2026-12-02 15:38 UTC) about 25 hours of wall-clock elapsed. That span is a measurement of elapsed time, not of effort, and it includes the time spent waiting for CI and for Aymen.

## Scope

1. **Update the CI/CD strategy and the runbooks** so that they describe the chain as it runs (stages, switches, evidence, what is proven live and what is not), remove the statements that the live runs made false, and point to the rotation, the manifest and the guard rails of 11.6.
2. **Milestone report** (`docs/implementation-artifacts/milestone-cd-report.md`): what each story delivered with its runs and pull requests, the live findings, the measured elapsed time, what is **not** proven, the deferred items with their triggers.
3. **Retirement preparation, no retirement.** A retirement plan per element (the `demo` environment and its Azure credential, `deploy-demo.yml`, the `basic` profile and `visitor-auth`, the signed receipt path) with its proof condition, its rollback, who may do it, and the order; written as a runbook section and a deferred item with a resumption trigger. Nothing live is removed.
4. **Replacement of the one run path that must survive**: the read-only live assertion of 11.6 (F-4) gets a run path that does not depend on `demo`, to be decided at the retirement.
5. **Records**: the milestone state in the continuation note, the deferred register and the cockpit.

## Acceptance criteria (draft)

- **AT-052-A / AC-1.** The strategy and the runbooks describe the chain, and each claim that is not proven live says so; the milestone report lists the runs and pull requests of each story.
- **AT-052-B / AC-2.** No retirement step runs while it would remove the last rollback path or rest on an unproven claim. The packet and the report say which steps wait and for what; the measured effort contains only measured values.
- **AC-3.** The retirement plan states, for each element, the proof it waits for, the exact scope, the rollback and the confirmation it needs from Aymen.
- **AC-4.** The documentation checks of 11.6 (names, guard rails, log hygiene) and the document validation pass.

## Decisions taken under delegation (UD-127)

- **H1 What 11.7 does now.** **D1 (taken)** documents, report and retirement plan; no live removal. **D2** retire now (rejected: F-2, AT-052-B).
- **H2 The Basic profile.** **B1 (taken)** keep the `basic` profile and `visitor-auth` in the template until the retirement confirmation, because the guard rails and the rotation cover them and removing them changes the live app definition. **B2** remove now (rejected: not proven, destructive).
- **H3 The `demo` environment and `deploy-demo.yml`.** **E1 (taken)** keep both, mark them as retirement candidates, and plan the replacement of the read-only assertion run path first (F-4). **E2** delete now (rejected).
- **H4 The measured effort.** **M1 (taken)** report elapsed time from Git and state that sessions were not recorded. **M2** estimate sessions from the pull request count (rejected: would be an unmeasured figure presented as a measurement).
- **H5 Proof that unlocks the retirement.** **P1 (taken)** the authenticated smoke exists, `STAGING_PROMOTE` is on, and one automatic run has promoted a candidate and been rolled back or kept after the checks, with the evidence of both; a failure drill of the rollback is run once on staging. **P2** the unauthenticated smoke only (rejected: D-82).

## Approvals the story needs

For this phase none beyond UD-126. For the retirement, later: his explicit confirmation of each step (the `demo` environment, its Azure federated credential and role assignments, `deploy-demo.yml`, the `visitor-auth` secret and the Basic profile), and the smoke credentials and `STAGING_PROMOTE` of D-82.

## Risks and unverified points

The retirement order depends on D-82 and on a live promotion that has not happened. The Neon in-place restore is unproven (D-81). The cockpit is a local file outside this repository.

## Handoff

Phase 0 was followed by the documents listed in the implementation record below; nothing was retired.

## Implementation record — 2026-12-02

Developed on `feat/11-7-close-milestone` (stacked on `feat/11-6-guard-rails`) under UD-126 and the choices of UD-127. **Delivered:** the update of the strategy (state of the chain at the close of the milestone: what is proven live, what is proven by stand-in tests only, what is off) and of the runbook (the stale Basic-fallback paragraph corrected from the live read, F-1; the retirement plan in five ordered steps, each with its proof, rollback and confirmation); the [milestone report](milestone-cd-report.md) with the runs, the live findings, the effort that was measured (elapsed time from Git) and the effort that was not (sessions); the deferred item D-84 with its resumption trigger; the continuation note. **Not done, by design (AT-052-B):** no retirement. **Verified (local):** the document validation and the documentation checks of 11.6 pass. **Not verified:** the required GitHub checks (outage); the claims marked To verify in the runbook (the pruning of the Basic fallback revision, a sign-in on the serving revision after the V19 migration).

**Independent review (ZCode, read-only, 2026-12-02).** One guarded review of the stacked stories found stale or malformed statements, now corrected: the handoff of this packet; the register rows D-76 and D-82, whose appended text had fallen outside their last cell, and the stale Basic-credentials wording of D-82; the dependency of D-84 (the proof is story 11.9, not 11.8); D-79 (closed by run `46917083302`) and D-81 (secret confirmed, live migration done, restore still unproven); the statements that the chain stages no migrating release until story 11.4; and the name of the leftover runner rule of the first live run in the packet of 11.5 (attempt 2). No retirement step was taken.
