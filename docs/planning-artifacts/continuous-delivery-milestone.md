# Continuous-delivery milestone (proposal)

Status: **Breakdown decided by Aymen on 2026-12-01 ([UD-110](decisions-assumptions.md#continuous-delivery-milestone-breakdown--2026-12-01), A1 to F1)**. It authorizes no story: he writes a separate authorization for each one, in order, starting with 11.1. The stories are registered as 11.1 to 11.7 in [epic 11](epics/epic-11.md) ([UD-111](decisions-assumptions.md#continuous-delivery-story-registry--2026-12-01)); the review pages of 2026-12-01 call them CD-1 to CD-7.

Sources: [UD-107](decisions-assumptions.md#environments-model--2026-12-01), [UD-108](decisions-assumptions.md#secrets-and-migrations--2026-12-01) and [UD-109](decisions-assumptions.md#access-and-domain--2026-12-01) with [ADR-016](../decisions/ADR-016-environments-and-continuous-delivery.md), [ADR-017](../decisions/ADR-017-secrets-identities-and-migrations.md) and [ADR-018](../decisions/ADR-018-access-and-domain.md); [ADR-007](../decisions/ADR-007-delivery-and-hosting.md); [CI/CD strategy](../operations/cicd-deployment-strategy.md); [cloud demo runbook](../operations/cloud-demo-runbook.md); [UD-105](decisions-assumptions.md#milestone-m2-closure--2026-12-01) for the measured effort. Each story's phase 0 re-reads the documents that the project policy requires before a story is written.

## Goal

Every merge to protected `main` that changes the application, the infrastructure, the migrations or the images reaches staging by itself, with a backup, a compatibility proof, smoke checks and a rollback, using the secrets and identities of the three ADRs. Prod is a dormant skeleton. M3 does not start until this milestone is closed (UD-107).

## Boundary with existing stories

Story 9.2 (real-stack quality and release evidence) and story 9.3 (recover unavailable services and releases) stay in milestone M6. This milestone builds the delivery chain and its guard rails; it does not take over the scripted journey in CI, the published isolation report or the failure-recovery demonstrations. Where a CD story needs a rollback, it uses the previous Azure revision and the migration backup of ADR-017 only.

## Proposed stories

| Id | Story | Depends on | Estimate | Approvals it needs from Aymen |
|---|---|---|---|---|
| 11.1 | Parameterize the infrastructure code by environment, tag the existing resources, add the prod skeleton (GitHub environment `production`, dormant promotion with its two preconditions), twin parameter sets with a parity test, a first configuration reference. No prod resource. | none | 2 to 3 sessions | Creating the GitHub environment and its reviewer rule |
| 11.2 | Staging identity: the `staging` GitHub environment, its federated credential and the minimal role to edit the staging app and its ingress restrictions. | 11.1 | 2 sessions | Each Azure and GitHub permission change, with its exact scope |
| 11.3 | Automatic release-to-staging chain: triggers with path filters, build once, sign, publish by digest, deploy the digest, one job per run, concurrency control. | 11.2 | 2 to 3 sessions | None beyond 11.2 |
| 11.4 | Migration and safety net in the chain: the signed migrator in the runner with the staging owner secret, a backup kept on the runner, Flyway validation, the CI proof that the previous release runs on the candidate schema, restore on failure. It also brings staging from V15 to V19. | 11.3 | 2 to 3 sessions | The staging database owner secret in the `staging` environment; the first live migration |
| 11.5 | Smoke checks and rollback: add and always remove the runner address, clear forgotten rules, readiness and exact-SHA checks, sign-in and a record read, a cross-practice denial, a refusal from a network that is not allowed, return to the previous revision on failure. | 11.4 | 2 sessions | The ingress-restriction permission of 11.2 |
| 11.6 | Guard rails and hygiene: the CI checks of ADR-018 (one replica at most, no public ingress without an approved profile, no address rule left open), secret detection and push protection checks, logs without values, the written rotation. | 11.5 | 2 sessions | Enabling a GitHub security setting, if it is not already on |
| 11.7 | Close-out: update the CI/CD strategy and the runbooks, retire the `demo` environment and the Basic fallback after a proven run, record the measured effort and the milestone report. | 11.6 | 1 to 2 sessions | Retiring `demo` and `visitor-auth` |

Estimate: seven stories at the 2.0 sessions per story measured on M2 give about 14 sessions, within a range of 13 to 17 after the additions of 2026-12-01 below. The cut rule of ADR-011 stops the milestone at 150 % of the budget, 21 sessions. These are unmeasured estimates [ASSUMPTION].

## Evidence expected for every story

- Executed gates of the repository (documents, the API and web suites when code changes) and the workflow runs, with their identifiers.
- For 11.4: a local rehearsal of the V15 to V19 upgrade on a restored dump of the staging database before the first live run, and a deliberately failing migration that proves the backup is restored.
- For 11.5: a deliberately failing smoke check that proves the rollback, and a killed run that proves the next run clears the leftover address rule.
- For 11.6: the guard-rail tests failing on a violating change.
- No secret value in any log, document or screenshot; the repository is public.

## Risks

The first live migration of staging runs from the chain and must have been rehearsed; the runner address rule can stay open if a run dies, which the first step of the next run and the CI check bound; the staging owner secret is the accepted risk of ADR-017; the student subscription and the Neon free quota are not verified for a second app; GitHub may not rename an environment, so `staging` is created and `demo` retired.

## Not in this milestone

The idempotency receipt platform story of D-34 (ADR-015) is a separate track and its placement is a decision of the breakdown page. Prod resources, a domain and a public showcase are not part of it (UD-107, UD-109).

## Practices adopted on 2026-12-01 (ideas only)

Aymen asked for a review of how a separate earlier project of his handled secrets, configuration and deployment, to take ideas and no content. Seven ideas were kept and attached to the stories: one home per setting and a configuration reference (11.1); twin parameter sets for staging and prod with a parity test (11.1); a promotion that requires every blocking check green for the exact SHA and a staging deployment of the same digest (11.1); a dry-run first and idempotent migration step (11.4); a per-environment manifest of secret names with a drift check, and required secrets that fail the startup (11.6); runbooks that orchestrate without reinventing; comments that give the reason of a constraint (already the project rule). Nothing of that project is copied, and its platform choices (Kubernetes, SSH deployment, token refresh) are not adopted: the OIDC chain of ADR-017 and ADR-018 is stronger.
