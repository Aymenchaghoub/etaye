# Story 11.3 context packet — Deploy to staging automatically after a useful merge

**Phase 0, 2026-12-01. Development authorized under [UD-116](../planning-artifacts/decisions-assumptions.md#story-113-development-authorization--2026-12-02).** Design choices Q1 to Q6 decided under [UD-115](../planning-artifacts/decisions-assumptions.md#staging-delivery-choices--2026-12-02). Milestone: continuous delivery ([milestone](../planning-artifacts/continuous-delivery-milestone.md), [UD-110](../planning-artifacts/decisions-assumptions.md#continuous-delivery-milestone-breakdown--2026-12-01)). Registered as story 11.3 in [epic 11](../planning-artifacts/epics/epic-11.md) (formerly CD-3) under [UD-111](../planning-artifacts/decisions-assumptions.md#continuous-delivery-story-registry--2026-12-01). Scope source: [ADR-016](../decisions/ADR-016-environments-and-continuous-delivery.md) choices 3 and 4, [ADR-017](../decisions/ADR-017-secrets-identities-and-migrations.md) choices 1, 2 and 4, [ADR-018](../decisions/ADR-018-access-and-domain.md) choice 6. Acceptance design: AT-048 in the [acceptance scenarios](../test-artifacts/acceptance-scenarios.md). Requirements: FR-019, FR-020; rule BR-018; journey J-08. No visual surface.

## Baseline and gate

- **Verified observation.** `origin/main` is `032964e` on 2026-12-01 (stories 11.1 and 11.2 merged). Story 11.2 gave the environment `staging`, its identity `id-etaye-staging-delivery` and the proof workflow.
- **Gate (UD-110 C1).** One written authorization for 11.3 alone, with `development_authorized` left false: the allowlist entry, the recorded sequence and the decision id, as for 11.1 and 11.2. Each GitHub or Azure change is asked again with its scope when it is made.
- **Review (UD-110 F1).** One guarded read-only Zcode GLM-5.4 review through `zcode-task review`, then CodeRabbit. Branch proposed at authorization: `feat/11-3-staging-delivery`.

## Sources read for this packet

Read in full by me: story 11.3 and AT-048 (epic and acceptance scenarios); the three ADRs; the [milestone proposal](../planning-artifacts/continuous-delivery-milestone.md); the packets of 11.1 and 11.2 (findings F-1 to F-8 of 11.1 and the implementation record of 11.2); `.github/workflows/deploy-demo.yml`; the identity workflow and its policy (`tools/identity_workflow_policy.py`, `tools/workflow_pinned_steps.py`). Spot-checked by me against the files, after delegation: `.github/workflows/release.yml:74-88` (reviewer check on `ghcr-release`), `tools/stage_azure_demo.sh:44-62` (revision mode, traffic pin, migration gate), the path rules of `tools/ci_scope.py`, the protection of the environment `ghcr-release`, and the live app (read-only `az`).

Inventoried by two read-only ZCode GLM-5.4 sessions through `zcode-task headless` (Bubblewrap read-only mount, no shell, no web; brief A `sess_4c7ddded-63b9-457f-8547-2e68dece45bd`, brief B `sess_a59f5869-354d-4c3a-9a79-c46315bd4f90`), with `file:line` evidence that I checked only where stated above; the rest is Proposal or To verify: the full text of `release.yml`, `package.yml`, `tools/check_workflow_policy.py` (the rules specific to the release and deploy workflows), `tools/ci_scope.py` and its tests, `tools/promote_release.py`, `tools/release_artifacts.py`, `tools/verify_published_demo.sh`, `tools/test_promote_release.py`, `tools/test_release_artifacts.py`, `infra/azure/app.bicep` and the delivery sections of the CI/CD strategy and the runbook. Read in part: the PRD (FR-019 and FR-020), BR-018, the access matrix and the security document, as for 11.2. Searched without a hit for delivery constraints: the architecture spine, the non-functional requirements and the test strategy. Not read: the data model, API contract and UX documents.

## Verified facts (read-only, 2026-12-01)

- **Live app.** `ca-etaye-demo` is in **Single** revision mode, with one active revision `ca-etaye-demo--review-ip-restricted-180152` at 100 % traffic, tag `SourceSha` `5a71c40ec434cf36b0ab08cabac7471b1bb9ed4f`, 0 to 1 replica. The staging script requires **Multiple** mode with traffic pinned to a named revision.
- **Schema.** `main` carries migrations up to V19 (`V19__appointment_attendance.sql`); the live database is at V15 (UD-110, ADR-016).
- **Publication gate.** The publish job of `release.yml` is bound to the environment `ghcr-release`, whose protection is one required reviewer (Aymen) and the branch policy `main`; its run step fails unless that reviewer exists (`release.yml:76-87`).
- **Migration gate.** `stage_azure_demo.sh` compares `apps/api/src/main/resources/db` between the active source and the candidate: no difference means no receipt; any difference requires a signed migration receipt that `verify_demo_migration_receipt.sh` verifies (`stage_azure_demo.sh:56-62`).

## What the ZCode inventories reported (Proposal until checked)

- **Release chain.** `release.yml` is manual (inputs `source_sha`, `publish`); its `candidate` job builds, tests, scans and verifies through `tools/prepare_release_candidate.sh`; its `publish` job stages the exact OCI manifests to GHCR by digest, attests provenance and three CycloneDX SBOMs, verifies them and writes `published-manifest.json` (`promote_release.py` stage and finalize). `deploy-demo.yml` consumes the artifact `published-release-<sha>` and re-verifies it.
- **Policy.** `tools/check_workflow_policy.py` pins `release.yml` and `deploy-demo.yml` to manual dispatch with exact inputs, exact job sets, serialized concurrency and the protected-main guard; any new workflow binding the environment `staging` fails until it is added to `STAGING_ENVIRONMENT_WORKFLOWS`. No rule checks an environment's reviewers: that lives in run steps.
- **Scope.** `ci_scope.py` has scopes `api`, `web`, `package`, `pnpm` and the three Sonar ones; `docs/**`, `.github/**` (except named workflows) and `tools/**` map to no verification scope; `apps/**`, the workspace and lock files, `infra/**` and the build and release scripts select `package`. No scope exists for the Azure delivery.
- **Evidence.** The published manifest is tied to the staged digests by `require_registry_manifest` (`promote_release.py:129-135`) and re-checked at deploy time; **no check compares the digest of the created Azure revision with the manifest**, which AT-048-A needs. "Signed" means GitHub artifact attestations, not image signatures. A failed staging leaves a candidate revision, unchanged traffic and an unchanged `SourceSha` tag, and writes no evidence artifact.
- **Concurrency.** `release-candidate` and `etaye-demo-delivery` never cancel; GitHub's handling of a third pending run in a group is not established from the repository.

## What the story changes (proposal)

1. **A new workflow `deliver-staging.yml`** triggered by `push` to protected `main` (S1), with a first job that decides from the changed paths whether the change is useful (Q3), then candidate build and checks, publication by digest, and the staging step of the existing script, in one run; no `workflow_run`, no pull-request trigger, no secret, `contents: read` by default. `release.yml` and `deploy-demo.yml` stay manual and untouched.
2. **Publication without a click** (P1): a new environment `ghcr-staging` for the publication job.
3. **A delivery scope** in `tools/ci_scope.py` (Q3), with tests, so that documentation-only and tooling-only changes start nothing.
4. **The staging step** bound to the environment `staging` and its identity, signing in as in the verification workflow, staging the candidate **without moving traffic** (Q4), after an **assertion that the digest of the created revision equals the published manifest** and an evidence artifact kept on success and on failure.
5. **Serialization** in one concurrency group that never cancels a running deployment (Q5).
6. **A fail-closed migration gate** (Q6): the chain stops before staging, with a recorded message, when the migration folder differs from the active source.
7. **Policy rules and tests** for the new workflow, pinned like `promote-prod.yml` and the identity workflow: exact trigger, jobs, environments, permissions, keys and the digest of each security-relevant step; the new workflow added to `STAGING_ENVIRONMENT_WORKFLOWS`; violating-example tests.
8. **Records:** the CI/CD strategy, the runbook (the one-time switch of the app to Multiple revision mode with a pinned revision, and how to read an evidence artifact), the configuration reference, the security record of the new environment, and the deferred register.

## Out of scope

The database backup, compatibility proof and automatic migration (11.4); smoke checks, the runner address rule, the traffic switch and rollback (11.5); the CI guard rails and secret detection (11.6); retiring `demo`, `deploy-demo.yml` and the Basic fallback (11.7); production resources and the promotion; any change to the application code, its ingress or its secrets.

## Findings that affect this and the later stories

- **F-1.** The live app is in Single mode and the script requires Multiple mode with a pinned revision, so a one-time change of the app's revision mode is needed before the first staging. It is an Azure change on the live app, asked with its scope at that moment.
- **F-2.** Every release is blocked by the migration gate until 11.4: the active source `5a71c40` is at V15 and `main` is at V19, so the migration folder differs. Without a receipt, no automatic run can stage anything now. Decision Q6 states how 11.3 is proven in that situation.
- **F-3.** A merge of the 11.3 pull request itself changes `.github/workflows` and the scope rules; with decision U1 it is a useful merge and starts the first real run, which publishes images to the public registry and then stops at the migration gate. That first run is an approval of its own.
- **F-4.** Dependabot and other bot merges that change `apps/**` or the lock files will also publish a release. The frequency and the registry storage are not measured [To verify].
- **F-5.** `deploy-demo.yml` stays bound to the environment `demo`, its reviewer and its variables, as a manual fallback, until story 11.7.
- **F-6.** GitHub keeps one pending run per concurrency group and cancels the older pending ones (documented behavior, not verified here [To verify]): with Q5 K1, an intermediate merge may be skipped and staging follows the newest `main`.
- **F-7.** The environment `staging` has no reviewer and a job bound to it may sign in to Azure: the policy must keep the delivery workflow's jobs and steps pinned, as D-77 records.

## Draft acceptance criteria

- **AT-048-A / AC-1.** Given a merge to protected `main` that changes the application, the infrastructure, the migrations or the images, when the chain runs, then one release is built once, scanned, attested and published by digest, and the digest of the staged revision equals the digest in the published manifest (asserted by the workflow and recorded in the evidence).
- **AT-048-B / AC-2.** Given a merge that changes only documentation or tooling that builds no image, then no delivery job runs after the scope job and Azure is not contacted.
- **AC-3.** Given a second merge while a run is in progress, then the runs are serialized, the running deployment is not cancelled, and staging ends on the newest `main` (Q5).
- **AC-4.** Given a verification that fails (scan, attestation, manifest or digest assertion), then nothing is staged and a read-back shows the active revision, traffic and `SourceSha` tag unchanged.
- **AC-5.** Given a migration folder that differs from the active source, then the chain stops before the staging step with a stated reason and changes nothing (Q6).
- **AC-6.** Given the policy tests, then they fail on a version of the workflow that gains another trigger (`pull_request`, `workflow_run`, `workflow_dispatch` without the approved inputs), a secret, a job outside the approved set, a deployment step without the assertion or the scope guard, or a step edited without its pinned record.
- **AC-7.** Given `release.yml`, `deploy-demo.yml` and the environments `demo` and `ghcr-release`, then they are unchanged and still manual and protected.
- **AC-8.** Given the documents, then they describe the chain, its scope rule, the one-time mode switch and the evidence consistently with ADR-016 to ADR-018, with identifiers only.
- **AT-048-C.** Not applicable: operational evidence only.

## Evidence plan

Unit and policy tests for the scope rules and the workflow policy; stand-in tests of the digest assertion and the migration gate script; the run identifiers of the first live run (publication by digest, the stop at the gate, the evidence artifact) and of a documentation-only merge that starts nothing; read-backs of the app before and after; the repository gates (`validate_docs`, the tooling tests, `actionlint`, `zizmor`, the Bicep check); the pull request checks; a guarded Zcode review (`zcode-task review`); CodeRabbit. Under Q6 M1, the proof that a digest is really staged waits for the first successful run after 11.4 and is recorded as a deferred item.

## Approvals the story needs from Aymen

1. Creating the GitHub environment `ghcr-staging` and its branch policy (Q2 P1), or changing the protection of `ghcr-release`.
2. The one-time change of the live app to Multiple revision mode with the serving revision pinned at 100 % (F-1), an Azure change with read-backs and no traffic effect.
3. The first live run at the merge of the story pull request (F-3): it publishes images to the public GHCR and stops at the migration gate.
4. Each further read-only run or dispatch that signs in to Azure.

## Decisions taken under UD-115 (all recommendations: S1, P1, U1, R1, K1, M1)

- **Q1 · Structure.** **S1 (decided)** a new workflow `deliver-staging.yml` that shares the scripts of `release.yml` (`prepare_release_candidate.sh`, `promote_release.py`, `stage_azure_demo.sh`) and leaves `release.yml` and `deploy-demo.yml` as they are. **S2** make `release.yml` callable and have the new workflow call it: no duplication, but the release workflow's strict policy (manual only, one environment with a reviewer) must be loosened. **S3** keep everything manual (does not meet ADR-016).
- **Q2 · Publication gate.** **P1 (decided)** a new environment `ghcr-staging` (branch `main` only, no reviewer) for the publication job of the new workflow; `ghcr-release` keeps its reviewer for manual releases. **P2** remove the reviewer of `ghcr-release` and the check in `release.yml` (one environment, but every manual release also loses its click). **P3** keep a reviewer: every merge waits for a click, which is not automatic.
- **Q3 · A useful merge.** **U1 (decided)** a new `delivery` scope in `ci_scope.py` made of the same rules that select the image build (`apps/**`, the workspace and lock files, the image and cloud configuration under `infra/`, the build and release scripts and workflows): documentation, tooling that builds no image and other workflows start nothing. **U2** every change outside documentation deploys (more releases, more registry storage). **U3** a path filter written in the workflow file (a second list to keep in step with `ci_scope.py`).
- **Q4 · Traffic.** **R1 (decided)** the chain stages the candidate revision without traffic, the existing safe shape; the traffic switch arrives with the smoke checks and the rollback of story 11.5. **R2** the chain switches traffic after the readiness probe (staging follows `main` at once, with no smoke check until 11.5).
- **Q5 · A second merge during a run.** **K1 (decided)** one run at a time, never cancelled; the latest pending run wins and an intermediate merge may be skipped. **K2** cancel the run in progress when a newer merge arrives (risky in the middle of a deployment).
- **Q6 · Migrations before 11.4.** **M1 (decided)** fail closed: the chain stops before staging when the migration folder differs, records it, and the proof that a digest is staged for real completes with the first successful release after 11.4 (a deferred item). **M2** migrate the staging database by hand first (the runbook's one-shot procedure and a signed receipt, with your approvals) so that 11.3 can stage for real now. **M3** swap the order of 11.3 and 11.4 (a change to UD-110).

## Risks and unverified points

The build of a full release takes the time of the existing release rehearsal and meets the known Maven Central 429 on shared runners [To verify the duration on a merge]; the first run publishes images to a public registry; a failed publication after the registry copy leaves published images with no staged revision; the GHCR storage of one release per useful merge is unmeasured; GitHub's pending-run behavior is documented but not tried here; the readiness probe is database-free, so a candidate that starts against an older schema would look ready (this is why the migration gate fails closed); the student subscription and the Neon free plan are not known to restrict a staged candidate [To verify].

## Handoff

Aymen decided Q1 to Q6 on the [review page](../design/reviews/2026-12-01-staging-delivery-review.html) (UD-115); he then writes the authorization of 11.3 alone. The proof that a digest is staged for real is deferred to the first successful release after 11.4 (D-79). Nothing in this packet is applied: no GitHub setting, Azure resource, permission or workflow was changed while writing it.

## Implementation record — 2026-12-02

Developed on `feat/11-3-staging-delivery` from `main` at `7a1221b`, under [UD-116](../planning-artifacts/decisions-assumptions.md#story-113-development-authorization--2026-12-02). Sources read for the code: the three ADRs, `release.yml`, `deploy-demo.yml`, `verify-staging-identity.yml`, `tools/stage_azure_demo.sh`, `tools/verify_published_demo.sh`, `tools/promote_release.py`, `tools/ci_scope.py`, the identity policy and its tests; the acceptance criteria above were not changed.

| Piece | Files | Acceptance criteria |
| --- | --- | --- |
| Delivery scope: `delivery` in the classifier, the classifier and its tests excluded, `infra/local/**` excluded, unknown paths fail closed | `tools/ci_scope.py`, `tools/test_ci_scope.py` | AC-1, AC-2 |
| The workflow: push to `main`, five jobs, environments `ghcr-staging` and `staging` | `.github/workflows/deliver-staging.yml` | AC-1 to AC-5 |
| Staging script: assertion that the created revision runs the manifest digests, exit `3` at the migration gate under `ETAYE_MIGRATION_GATE=stop`, the wrapper that writes the evidence for every outcome | `tools/stage_azure_demo.sh`, `tools/deliver_staging.sh`, `tools/test_stage_azure_demo.py` | AC-1, AC-4, AC-5 |
| Signer workflow chosen from a closed list (`release.yml` default, `deliver-staging.yml`) so the chain's own attestations verify while the manual chain is unchanged | `tools/promote_release.py`, `tools/verify_published_demo.sh`, `tools/test_promote_release.py` | AC-1, AC-7 |
| Comparison base: the head of the latest evaluated run, so a cancelled pending run never hides a delivered change | `tools/delivery_base.py`, `tools/test_delivery_base.py` | AC-3 |
| Policy: one trigger, five jobs, every step pinned, the two environments reserved, packages write only for this `publish` job | `tools/delivery_workflow_policy.py`, `tools/identity_workflow_policy.py`, `tools/check_workflow_policy.py`, `tools/test_delivery_workflow_policy.py` | AC-6, AC-7 |
| Documents | strategy, runbook, configuration reference, GitHub security record | AC-8 |

**Verified observation (local, 2026-12-02).** `python3 -m unittest discover -s tools -p 'test_*.py'` ran 423 tests, all passing; `python3 tools/check_workflow_policy.py` passes for 13 workflows; `bash tools/run_actionlint.sh` exits 0; zizmor 1.33.1 (default persona) reports no finding; `python3 tools/validate_docs.py` reports no error (documentary checks only); `git diff --check` is clean. The stand-in tests of the staging script cover the digest assertion (another digest, an extra container), the migration stop with and without the flag, an unpinned app, and the three outcomes of the wrapper. The mutation tests of the policy cover 47 breakages, each rejected with its reason.

**Decision during development (not in UD-115).** The scope job compares with the latest *evaluated* run (success or failure) instead of the `before` revision of the push. Reason: with K1 GitHub keeps one pending run and cancels older pending ones; with `before`, a documentation-only merge after a cancelled delivery merge would hide the changes that run never delivered, and AC-3 (staging ends on the newest `main`) would fail. A failed run counts as evaluated, so a red run at the migration gate does not make every later merge rebuild. [Proposal: Aymen may prefer the `before` comparison; it removes one API call and one script but accepts the gap.]

**Not verified.** No live run: no GitHub environment was created, no Azure setting changed, nothing published or staged. The duration of a full run on a shared runner and the GHCR storage per release stay unmeasured. The first live run is asked separately.

**Guarded review — 2026-12-02.** One read-only ZCode GLM-5.4 session through `zcode-task review` (Bubblewrap read-only mount, no shell, no web; effort max; record directory private and outside the checkout), on the uncommitted tree of this branch, with a brief naming the scope and seven questions. It reported no blocking defect and checked the relevance gate, the digest chain, the trigger isolation, the injection safety of the base, the policy completeness, the migration gate and the acceptance criteria as sound (it ran no code and could not recompute the digests; a test does that against the live file). I verified each finding against the files and acted:

| Finding | Verdict | Action |
| --- | --- | --- |
| I-1 When the thirty newest runs contain none that was evaluated, the base fell back to the push's `before` | Confirmed | `tools/delivery_base.py` now returns a word no revision resolves to, so the classifier fails closed and delivers; tests added in `test_delivery_base.py` and `test_ci_scope.py` |
| M-4 A re-run reused the revision suffix | Confirmed | The suffix carries `GITHUB_RUN_ATTEMPT`; test added |
| M-5 No read-back evidence for a failed staging (AC-4) | Confirmed | The staging script records `digest-assertion-failed` or `not-ready` evidence with the traffic and the `SourceSha` tag; tests assert it |
| M-6 The policy did not pin runner and timeout | Confirmed | Pinned per job; three mutation tests |
| M-1 `uses` compared by action name, not by commit | Accepted | Documented tradeoff: the generic rule requires a full commit SHA; which commit is a review matter, and a bump needs no policy change |
| M-2 A run that failed before classification counts as evaluated | Accepted | Documented model (a red run is retried by re-running it, and the next relevant merge carries the change anyway); [Proposal] a later refinement can read the jobs of the run |
| M-3 The files that decide a delivery do not trigger one | Accepted | Deliberate (the classifier and the policy are verified by tests, not shipped); recorded here as a residual |

**CodeRabbit — 2026-12-02.** Twelve inline comments on the first head; each was checked against the files. Fixed: a failed lookup of the runs now delivers instead of failing the scope job (a failed scope run counted as evaluated and could hide image changes); the base must be a strict ancestor of the revision (a re-run of an older merge no longer takes a newer merge as its base) and the no-base state is an explicit exit code, not a revision name that a tag could shadow; evidence uploads overwrite on a retried attempt; the staging input is kept seven days and the runbook states the retry window; a fallback step writes a failed outcome when the wrapper never ran; every abort path of the staging script leaves evidence (refused update, unreadable app or revision, traffic moved, never ready), with tests for each; the reservation of the staging environments ignores case; the guard of `verify`, `publish` and `stage` each has its own mutation test; the receipt test asserts the receipt message; the documents separate what must stay unchanged (traffic, `SourceSha`) from the candidate revision, and name the manual `release.yml` publication that the `deploy-demo.yml` fallback needs.

Second CodeRabbit pass on the follow-up head: four points still valid, fixed: an ancestry check that times out or cannot start now delivers (exit 3); an environment that is not a name is reported by the reservation rule instead of ignored; the runbook states the thirty-day limit of a re-run and the fallback; the stage evidence artifact is named per attempt (`staging-delivery-evidence-<attempt>`), so a retry no longer overwrites the evidence of the failed attempt (the candidate evidence keeps `overwrite`, because a later job downloads it by its stable name).

## Live runs — 2026-12-02

Verified observations from the runs of `deliver-staging.yml` on `main`, with the environments `ghcr-staging` and `staging` created and the app switched to Multiple revision mode with its traffic on `ca-etaye-demo--review-ip-restricted-180152` (all read back).

| Run | Source | Result |
| --- | --- | --- |
| [46786987649](https://github.com/Aymenchaghoub/etaye/actions/runs/46786987649) | `ff4f3da` (the merge of story 11.3) | `scope` delivered, the candidate was built, then the publish job **stopped before any publication** at the vulnerability review of the web image (CVE-2026-124709, OpenSSL 3.5.9-r1 on the pinned nginx base). The gate worked as designed (AC-4: nothing staged). |
| [46837967254](https://github.com/Aymenchaghoub/etaye/actions/runs/46837967254) | `da4cdb5` (OpenSSL upgrade) | Stopped at the same review on a new advisory of the same base (busybox, CVE-2026-140044); nothing published. |
| [46845649215](https://github.com/Aymenchaghoub/etaye/actions/runs/46845649215) | `2c26c15` (all Alpine packages upgraded, nginx configuration kept) | `scope`, `candidate`, `publish` and `verify` **succeeded**: the three images were published to GHCR by digest with provenance and SBOM attestations, then verified again (manifest attestation, per-image digest, SLSA and CycloneDX), and the `stage` job signed in to Azure with the staging identity through OIDC, passed the mode and traffic-pin checks, and stopped at the migration step with `outcome: not-staged`, `reason: migration-secrets-missing`, exit 3 (the expand-only gate had passed the additive migrations V16, V18 and V19). |

Published digests of run 46845649215 (source `2c26c1513a78c7944015d9fe704a23a0f0fc2da5`): API `sha256:91c148b67daea1cf65c4b88aa912d510c0e1543d2f92220c3b4609438b48ae03`, web `sha256:3e226fac31d53456765e982a3e2ea37673bbfc4b52b93d92013c2b83324e5b31`, migrator `sha256:a09a6e8cca5ab754ec8f7a0d7db7982e1aad28b07652d2cb501c60f45be87dcd`; provenance `verified`.

**Read-back after run 46845649215.** The app is in Multiple mode, one revision, 100 % of the traffic on the serving revision, the tag `SourceSha` is still `5a71c40ec434cf36b0ab08cabac7471b1bb9ed4f` and the only ingress rule is `demo-operator`: AC-4 holds on a real stop (nothing changed).

**Findings of the live runs that were not in the design.** The pinned nginx base ages: each new Alpine advisory stops the chain at its vulnerability review (the gate is strict: zero findings for the API and web images). The fix upgrades every Alpine package at build time, which replaces the official image's nginx configuration and stopped the web container in CI (found on the Package check, reproduced locally, fixed by keeping `/etc/nginx` around the upgrade, PR #146).

**Closed by run `46917083302` (source `4f828d7`, 2026-12-02).** The run reached the staging step: the candidate revision `ca-etaye-demo--git-4f828d77d33a-46917083302-1` runs the two image digests of the publication manifest (the script asserts the equality before it records `staged-no-traffic`), the serving revision `ca-etaye-demo--review-ip-restricted-180152` kept 100 % of the traffic, and the ingress read back with only `demo-operator`. D-79 is therefore verified live for the staging step. Evidence: the artifact `staging-delivery-evidence-1` of that run.
