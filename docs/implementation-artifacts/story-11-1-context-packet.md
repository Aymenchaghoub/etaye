# Story 11.1 context packet — Parameterize the infrastructure and add the prod skeleton

**Phase 0, 2026-12-01. Development authorized under [UD-112](../planning-artifacts/decisions-assumptions.md#story-111-development-authorization--2026-12-01).** Milestone: continuous delivery ([milestone](../planning-artifacts/continuous-delivery-milestone.md), [UD-110](../planning-artifacts/decisions-assumptions.md#continuous-delivery-milestone-breakdown--2026-12-01)). Registered as story 11.1 in [epic 11](../planning-artifacts/epics/epic-11.md) (formerly CD-1) under [UD-111](../planning-artifacts/decisions-assumptions.md#continuous-delivery-story-registry--2026-12-01). Scope source: [ADR-016](../decisions/ADR-016-environments-and-continuous-delivery.md) (UD-107), [ADR-017](../decisions/ADR-017-secrets-identities-and-migrations.md) (UD-108), [ADR-018](../decisions/ADR-018-access-and-domain.md) (UD-109). The story changes no screen and no application code.

## Baseline and gate

- **Verified observation.** `origin/main` is `94bf826` on 2026-12-01. ADR-016 to ADR-018 and UD-107 to UD-110 are in the open documentation pull request #130, which is not yet merged: merge it before this story starts, since the story cites them.
- **Gate (UD-110 C1).** One written authorization for 11.1 alone, with `development_authorized` left false. Authorizing a story needs the allowlist in `_bmad/custom/config.toml`, the recorded sequence and decision id in `tools/validate_docs.py` and its test (gap G-1).
- **Review (UD-110 F1).** One guarded read-only Zcode GLM-5.4 review at the end of the story, then CodeRabbit on the pull request. Branch: `feat/cd-1-environment-parameters` (name to confirm at authorization).

## Sources read for this packet

Read in full: `infra/azure/foundation.bicep`, `environment.bicep` and `app.bicep` (revision `84ed759`); `.github/workflows/deploy-demo.yml`; `tools/stage_azure_demo.sh`; `docs/operations/github-security.md`; `docs/operations/cicd-deployment-strategy.md` (sections on the promotion graph, the candidate rehearsal, rollback); `docs/operations/cloud-demo-runbook.md`; the three ADRs above and ADR-007. Read in part, with the part named: `tools/check_workflow_policy.py` (the workflow-specific rules, lines 100 to 170), `tools/ci_scope.py` (header and path classification), `docs/operations/cloud-demo-access.md` (the first 30 lines), `release.yml` (the triggers). Not read for this story, as they do not bear on infrastructure parameterization: the PRD, the business rules, the access matrix, the functional journeys, the UX and the data model. **Live observations of 2026-12-01 by `az`, `gh` and `neon`, read-only:** names and counts only, no secret value.

## What the story changes (proposal)

1. **Bicep by environment.** A parameter `environmentName` and a names map drive the resource group, the Container Apps environment, the app, the database name and the tags. For staging the map returns today's names exactly (`rg-etaye-demo`, `cae-etaye-demo`, `ca-etaye-demo`, `etaye_demo_cloud`, the rule name `demo-operator`), because Azure cannot rename them and a name change would recreate them. The only live-visible difference is the tag `Environment`, from `demo` to `staging`. `environment.bicep` and `app.bicep` take their names as parameters instead of writing them.
2. **Prod skeleton in the code.** The prod entries of the names map exist (`rg-etaye-prod` and the like) so that the parameterization is proven for two environments, but nothing deploys them. See choice Q2.
3. **GitHub environment `production`.** Created with Aymen as required reviewer, deployment limited to `main`, no secret and no variable.
4. **Dormant promotion.** A workflow `promote-prod.yml` that runs only by manual dispatch, only on protected `main`, only when the repository variable `PROD_ACTIVATED` equals `true` (it does not exist), holds no `id-token` permission and no Azure step. Until activation it ends in a no-op that says so.
5. **Policy and tests.** `tools/check_workflow_policy.py` gains rules for `promote-prod.yml` (manual only, `contents: read`, environment `production`, the activation guard, no federation) and `tools/test_check_workflow_policy.py` gains the matching cases, with violating examples that must fail.
6. **Bicep verification.** No workflow builds Bicep today. A `tools/run_bicep_check.sh` in the style of `run_actionlint.sh` (pinned release, checksum verified) builds and lints every template and parameter set, and runs in `Planning package checks`.
7. **Twin parameter sets.** The staging and prod parameter files carry the same keys in the same order, and only their values differ; any structural difference (the prod entries that stay inactive) is named in a comment. A test fails when the key sets drift apart.
8. **Configuration reference.** A first `docs/operations/configuration-reference.md` gives every setting a single home (a Bicep parameter, a GitHub environment variable, a GitHub environment secret, an Azure secret, or an application property), per environment, names only, with the reason in prose and one-line headers in the files themselves.
9. **Promotion checks written, dormant.** The dormant promotion states its two preconditions: the exact SHA has every required status check green (read from the GitHub API), and a successful staging deployment record exists for the same image digest. A check that only lists the stages is not enough, because a job can skip a stage barrier. The policy tests assert that the steps exist and stay behind the activation guard.
10. **Documents.** The runbook and the CI/CD strategy describe the model and the skeleton; `github-security.md` records the new GitHub environment with its date; the access document uses staging for the former demo, and the configuration reference of item 8 is added.

## Out of scope

Any prod resource, any federated credential or role (11.2), any automatic trigger (11.3), the switch of the live app to Multiple revision mode (11.3), migrations (11.4), the smoke checks and the runner address rule (11.5), the CI guard-rail checks of ADR-018 and secret detection (11.6), retiring `demo` (11.7), and the D-34 platform story.

## Findings that affect the later stories

- **F-1.** `check_workflow_policy.py` requires `release.yml` and `deploy-demo.yml` to use only `workflow_dispatch` with exact inputs, a serialized concurrency group, and the environment `demo`. Automatic deployment (11.3) is forbidden by that policy today: 11.3 amends the policy and its tests deliberately.
- **F-2.** The live app is in **Single** revision mode, while `stage_azure_demo.sh` requires **Multiple** mode, a traffic pin on a named revision, and stages a candidate revision with **no traffic**; the operator tests it, then promotes traffic separately. An automatic chain can keep this safer shape: stage the candidate, smoke it on its own revision address, then switch the traffic, so a failed candidate never receives traffic. That refines the "restore the previous revision" wording of ADR-016 and is for 11.3 and 11.5 to settle.
- **F-3.** `deploy-demo.yml` checks that its environment has at least one required reviewer. A staging environment without reviewers (automatic deployment) breaks that check: 11.3 changes it.
- **F-4.** Repository Actions are limited to GitHub-owned actions and `astral-sh/setup-uv`, with SHA pinning. No third-party Azure login action is possible; the existing script exchanges the OIDC token with `curl` and `az`, and 11.2 and 11.5 do the same.
- **F-5.** The live ingress rule is named `demo-operator`. 11.5 names its temporary runner rules with a distinct prefix so that the cleanup step can find and remove only them.
- **F-6.** The cloud app runs with `ETAYE_DEMO_ENABLED=false`; the word "demo" also names that application feature flag, the local demonstration package and the database. It keeps naming the synthetic dataset and the package, as ADR-016 says.
- **F-7.** Neon keeps a `production` default branch in the project `etaye`, which the runbook puts out of the deployment scope. 11.1 does not touch it.
- **F-8.** `application.yml` declares the identity datasource password as `${ETAYE_IDENTITY_PASSWORD:}`, an empty default. Whether a missing secret fails the startup or only the first identity query is **To verify**. A required secret without a default fails fast and keeps a misconfigured environment from starting; if the check shows the empty default, the fix is a small application change that belongs to story 11.6 or its own story, not to this one.

## Draft acceptance criteria

- **AC-1.** Given the staging parameter set, when the template is compared with the live resources by a provider-level what-if, then the only differences are the tag values (`Environment`: `staging`), and no resource is created, deleted or recreated.
- **AC-2.** Given the prod parameter set, when it is built and linted, then it compiles and no workflow, script or documented command deploys it.
- **AC-3.** Given the repository, when `promote-prod.yml` is dispatched while `PROD_ACTIVATED` is absent, then no job step reaches Azure and the run ends in a documented no-op; the policy tests fail on a version that gains `id-token`, a trigger other than manual dispatch, or the environment `demo`.
- **AC-4.** Given GitHub, when the environment `production` is read back, then it has one required reviewer, a branch policy limited to `main`, and no secret or variable.
- **AC-5.** Given every template, when the Bicep check runs in `Planning package checks`, then it builds and lints them and fails on a deliberate error.
- **AC-6.** Given the documents, when they are validated, then they describe dev, staging and the prod skeleton consistently with the three ADRs.
- **AC-7.** Given the staging and prod parameter files, when one key is added to or removed from only one of them, then the parity test fails with the key named.
- **AC-8.** Given the configuration reference, when a setting used by a template, a workflow or the application is missing from it, then the review of the story lists it; and no secret value appears in the reference.
- **AC-9.** Given the dormant promotion, when its policy tests run, then they fail on a version that loses the required-checks precondition or the staging-deployment precondition, or that runs either outside the activation guard.

## Evidence plan

The repository gates for the documents and the workflow tools (`validate_docs`, the policy tests, `actionlint`, `zizmor`), the Bicep check on every template, the provider-level what-if for AC-1 run by the operator CLI under Aymen's approval, the read-back of the GitHub environment, the pull request checks, a Zcode GLM-5.4 read-only review, and CodeRabbit. No application suite changes. Nothing is applied to Azure by this story except what Q3 allows.

## Approvals the story needs from Aymen

1. Creating the GitHub environment `production` (a persistent repository configuration change).
2. Applying the tag change to the live resources, if Q3 chooses to do it in this story.

## Choices decided under UD-111

- **Q1 · Story registry (gap G-1), decided R2.** The registry had no continuous-delivery identifier: `story-index.json` lists 45 stories and `validate_docs.py` hard-codes the authorization sequences and decision ids. **R1** keep 11.1 to 11.7 and teach the validator to accept them. **R2 (decided)** create an epic 11 "Continuous delivery" with stories 11.1 to 11.7, the story index entries, their acceptance scenarios (AT-046 onward), the milestone row in the delivery order, and the validator sequences. R2 keeps one numbering scheme, and the cockpit reads the same index.
- **Q2 · Decided P1.** How the prod skeleton is held in the template.** **P1 (decided)** `environmentName` allows `staging` only; the prod names live in the names map and a prod parameter file that the CI builds, and the template refuses `prod` until an activation story widens the allowed values. **P2** both values are allowed with an `prodActivated` boolean that makes a prod deployment create nothing.
- **Q3 · Decided T1.** The tag change. **T1 (decided)** the story prepares the change and proves it by what-if, and the live tag update rides on the first deployment of 11.3, with your approval then. **T2** apply it in this story, by a subscription-scope deployment of the foundation under your approval.

## Risks and unverified points

The what-if has not been run for this packet. Whether GitHub can rename an existing environment is unverified; the plan creates `staging` in 11.2 and retires `demo` in 11.7 either way. A dormant workflow named `promote-prod.yml` is visible in the Actions tab and must say plainly that prod is a skeleton. The Bicep pinned-release check adds a download to the planning job, with a checksum like the existing linter.

## Handoff

Aymen decided Q1 to Q3 (R2, P1, T1) on 2026-12-01. The pull request #130 is merged first. The authorization record (the allowlist, the decision id, the validator and its test) are one documentation pull request. Then Aymen writes the authorization of 11.1, alone, and development starts on its own branch.
