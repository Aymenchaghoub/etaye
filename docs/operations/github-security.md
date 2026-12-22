# GitHub security and initial CI

Updated: 2026-11-02. Aymen explicitly authorized making etaye public, initial documentation CI/first PR, and useful free security/quality features. Application implementation remains forbidden. Never enable a paid trial, billing plan or unbounded paid AI usage under this authorization.

## Current integrated verification — 2026-11-27

The active strict [main ruleset 26390376](https://github.com/Aymenchaghoub/etaye/rules/26390376) enforces nine contexts: `Planning package checks`, `Analyze tooling`, `Analyze API (Java)`, `Analyze Web (TypeScript)`, `CodeQL` (`57789`), `API verify`, `Web verify`, `Dependency review` (`15368`), and `Package verify` (`15368`). Eight are GitHub Actions jobs (`tools/check_workflow_policy.py`) and the aggregate `CodeQL` context is emitted by GitHub code scanning independently. Pull request checks are required on the final assessed PR head, and the squash commit has its own workflow evidence. [CI observation and active governance decisions](ci-observation.md#dependency-review-and-delivery-scope)

GitHub returned zero open CodeQL, Dependabot and secret-scanning alerts at `5b38f3c`. All three CodeQL analyzers, Gitleaks, native coverage ratchets and SonarQube Cloud ran on `main` (`5b38f3c`). Trivy found upstream Flyway and PostgreSQL occurrences and produced per-image reports, with zero HIGH/CRITICAL findings in API and Web. The SonarQube API project retains nine open historical findings pending Aymen's manual false-positive review. [Final main metrics](quality-baseline.md#final-verified-consolidation-baseline-at-5b38f3c) · [Container observations](deployment-readiness.md#exact-integrated-main-image-evidence) · [API dispositions](api-quality-remediation.md#final-independent-review-at-b4e8ff9)

## Planned and observed controls

The current post-consolidation settings and earlier dated records appear below. A local file is configuration, not proof that GitHub executed it.

- Documentation CI: typed contract validation, links/anchors/fixture/traceability/asset checks, BMAD spine lint, Ruff fatal/undefined-name checks and full-history Gitleaks CLI. Python dependencies and scanner checksums pinned; no app build or fake coverage.
- CodeQL full-stack setup: Java 25 (`apps/api`), TypeScript (`apps/web`), and Python (`tools/`, `design/corrections/`) static analysis using the `security-and-quality` query suite (UD-49). Full SHA-pinned actions; contents:read by default and security-events:write only for the analyzers.
- Dependabot alerts/security updates and weekly GitHub Actions/Python-tool update configuration; dependency graph public-repository support.
- Main branch rules target PRs, actual required checks, conversation resolution, no force push/deletion; solo workflow does not demand an impossible self-approval. Existing branch work must be preserved.
- GitHub secret scanning/push protection and private vulnerability reporting enabled and verified after public transition. These are separate from Gitleaks; neither proves all credentials impossible to leak.
- PR template and SECURITY/CONTRIBUTING policies; actual third-party licenses retained. No app-wide license is invented merely because the repository is public.

## AI review access

[CodeRabbit's current public-repository offer](https://www.coderabbit.ai/oss) provides free reviews; [official setup](https://docs.coderabbit.ai/getting-started/quickstart) uses a GitHub App installation. No CodeRabbit connector was available and `gh` OAuth cannot list/grant GitHub App installations (403); that is an app-authorization capability, not a missing deployment/API key. Aymen was asked to install [coderabbitai](https://github.com/apps/coderabbitai) for **etaye only** and confirmed installation. A manual full-review request received a [real bot acknowledgement](https://github.com/Aymenchaghoub/etaye/pull/1#issuecomment-6585677680) and a completed [review with nine inline findings](https://github.com/Aymenchaghoub/etaye/pull/1#pullrequestreview-5741890622). This verifies repository review access; verified dispositions are recorded in docs/review-report.md. The run reported a partial-coverage warning for the large OpenAPI and raw Figma snapshot; see review-report.md for compensating checks and limits. The run reported plan label Advanced; that label alone is not a billing record. The official public-repository offer explicitly requires neither application nor card. The public app metadata reports fixed permissions including contents/workflows/PR/issues/checks/status write and actions/metadata/discussion/member read. This was disclosed; do not silently grant access to other personal or professional repositories. No card/paid plan needed for this public-review offer; paid agents/usage-based scans remain off.

The committed .coderabbit.yaml was validated against the current official JSON schema. It points to AGENTS.md, uses English review text, preserves French UI copy, disables automatic approvals/code-generation finishing actions/post-merge actions and treats AI advice separately from required CI checks. No paid agent or deep-scan command was invoked. Copilot Free does not include GitHub PR code review; no paid Copilot plan was activated by this setup. An existing automatic Copilot request on PR1 returned an insufficient-quota message, not a completed review. [Current Copilot plans](https://docs.github.com/en/copilot/get-started/plans). The old free Gemini consumer GitHub review service is shut down; it is not a valid alternative now. [Official sunset](https://developers.google.com/gemini-code-assist/docs/deprecations/consumer-code-review).

An existing Qodo integration also reacted automatically to PR1, producing a summary. This is not proof of a completed independent review or a permanently free entitlement. [Current Qodo pricing](https://www.qodo.ai/pricing/) has a trial/credit model; qualified open-source projects can apply for free access. Aymen was asked to verify the existing account entitlement; no subscription, overage setting or paid review request was enabled here. Do not add Qodo as a required check or promise unlimited free usage. CodeRabbit is the selected free reviewer. The repository-level .pr_agent.toml sets pr_commands/push_commands empty and handle_push_trigger=false to suppress redundant Qodo automation for subsequent PRs after merge, following the [official command reference](https://docs.qodo.ai/configuration/configuration-and-command-reference). This does not uninstall or alter the account subscription and is not claimed to stop the already-running PR1 request. Resume automatic Qodo only after explicit selection and verified free entitlement.

## Official capability evidence

Consulted: 2026-11-02: [public CodeQL availability](https://docs.github.com/en/code-security/concepts/code-scanning/code-scanning), [security products/free features](https://docs.github.com/en/get-started/learning-about-github/about-github-advanced-security), [ruleset availability](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets), [secure workflows](https://docs.github.com/en/actions/reference/security/secure-use). Standard hosted runners for public repositories are currently free under [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions); do not infer unlimited storage or paid AI entitlement.

## Remote execution record

Verified through authenticated GitHub API read-back on 2026-11-02:

- Repository visibility is public, under Aymenchaghoub/etaye.
- Secret scanning, push protection and Dependabot security updates enabled; Dependabot alerts enable request and subsequent read-back both returned 204. Automated fixes read-back: enabled=true, paused=false.
- Private vulnerability reporting: enabled=true.
- Actions: enabled; selected actions only (GitHub-owned actions and astral-sh/setup-uv); verified marketplace actions are not broadly allowed. Full commit SHA pinning is required.
- Default GITHUB_TOKEN permissions: read; workflow pull-request approval permission disabled.
- Squash merging only; automatic deletion of merged head branches enabled.
- Local full-history Gitleaks 8.30.1 scan: no leaks. 38 generic-pattern candidates were individually verified as public Figma identifiers/publishing keys and an upstream BMAD document SHA256. .gitleaks.toml keeps defaults and restricts exceptions to exact verified values AND paths; it does not exclude whole asset/vendor directories.
- Active [main ruleset 26390376](https://github.com/Aymenchaghoub/etaye/rules/26390376): PR required, resolved review threads, linear history, no force push/deletion and no bypass actors. Zero mandatory approvals accommodates a solo maintainer; this does not waive documented review evidence.
- Required checks are bound to their actual GitHub apps: Planning package checks and Analyze tooling (GitHub Actions 15368), plus CodeQL results (GitHub Advanced Security 57789). Strict up-to-date checks enabled. The results check blocks errors/high/critical security findings under GitHub's default threshold; the analyzer job alone is not treated as a quality gate.
- [First documentation run 41505033436](https://github.com/Aymenchaghoub/etaye/actions/runs/41505033436) and [CodeQL run 41505033501](https://github.com/Aymenchaghoub/etaye/actions/runs/41505033501) succeeded on ed96cabb065ce3b5c32daac1cbe2c0eca6f34b2c. CodeQL results check succeeded; open code-scanning alerts for refs/pull/1/merge returned an empty array. Retained documentary evidence is attached to the run, with seven-day retention. See [PR1](https://github.com/Aymenchaghoub/etaye/pull/1) for current-head check/merge status.

Verified through GitHub API read-back on 2026-11-20 (UD-47, D-40):

- Ruleset 26390376 is active and strict. It additionally requires `API verify` and `Web verify`, both bound to GitHub Actions (15368).
- [API run 44768135842](https://github.com/Aymenchaghoub/etaye/actions/runs/44768135842) and [Web run 44768135907](https://github.com/Aymenchaghoub/etaye/actions/runs/44768135907) succeeded on PR #41 before the ruleset update. Each PR starts both jobs. Changed-path detection determines whether each job runs its application tests.
- GitHub reports [Dependabot alert 54](https://github.com/Aymenchaghoub/etaye/security/dependabot/54) for `soupsieve` as dismissed for `tolerable_risk`. The pin serves the local mockup tools (UD-47).

Verified through GitHub API read-back on 2026-11-20 (UD-49):

- CodeQL configuration expanded to full-stack code scanning across three jobs: `Analyze API (Java)`, `Analyze Web (TypeScript)`, and `Analyze tooling` (Python).
- Query suite upgraded to `security-and-quality` for all three languages.
- Ruleset 26390376 was updated to enforce `Analyze API (Java)` and `Analyze Web (TypeScript)` (GitHub Actions 15368) alongside `Analyze tooling`, `Planning package checks`, `API verify`, `Web verify`, and `CodeQL` results (GitHub Advanced Security 57789), ensuring all pull requests execute full-stack analysis prior to merge.
- GitHub Code Scanning verified via `gh api /repos/Aymenchaghoub/etaye/code-scanning/alerts`: 0 active open alerts reported across all severities. Three baseline alerts were triaged and dismissed with technical justifications: alert 1 (Python uninitialized variable in `tools/export_claude_chat_kit.py:245` as false positive due to `parser.error` exit), alert 2 (Spring disabled CSRF on `/api/v1/probes/**` and `/api/v1/meta` as tolerable risk on dedicated stateless public metadata chain), and alert 3 (Java unused parameter `kind` on domain interface `PushPort` as tolerable risk on domain interface implemented by `NoOpPushPort`).

Verified through GitHub API read-back on 2026-11-24 (Aymen's instruction “oui rejette-la et ouvre la PR docs”):

- [Code-scanning alert 7](https://github.com/Aymenchaghoub/etaye/security/code-scanning/7) (`java/spring-disabled-csrf-protection`, high) was open on `main` from 2026-11-22 to 2026-11-24, so the “0 active open alerts” statement above was true on 2026-11-20 only. It is the same finding as dismissed alert 2: story 9.1 added the demo scenario catalogue (`DemoFixture.CATALOGUE_PATH`) to the public metadata chain and moved the line from 70 to 83, which GitHub tracked as a new alert. The ruleset's CodeQL gate did not block pull requests #58 to #66 because they introduced no new alert; a pre-existing alert on `main` is outside a pull request's diff.
- Dismissed as `won't fix` with a justification: the chain `publicMetadataSecurityFilterChain` serves only `GET /api/v1/probes/readiness`, `GET /api/v1/meta` and, in demo mode, `GET /api/v1/demo/scenarios`. It is `STATELESS`, `StatelessRequestFilter` makes `getSession` return null, `RejectBearerFilter` refuses bearer tokens, and no cookie authenticates these requests, so CSRF protection has nothing to protect. Every state-changing route stays on the main chain, where CSRF is enforced. `SecurityIntegrationTest` asserts the bearer refusal and the documented 406 problem on the probe and meta paths, and `DemoHttpTest` covers the catalogue; the absence of a session on this chain is read from `StatelessRequestFilter` and the `STATELESS` policy, with no dedicated assertion on a public path. These tests were read, not re-run for this entry.
- Read back after the change: no open code-scanning alert; alerts 1, 2, 3 and 7 are dismissed. Any new public path added to that chain must be read-only, and a mutating handler there would invalidate this dismissal.

Verified through GitHub API read-back and job logs on 2026-11-25 (CI/CD audit, [PR #72](https://github.com/Aymenchaghoub/etaye/pull/72)):

- All 27 action uses (11 actions) resolve to the tag in their comment and are at the latest release. The repository still requires SHA pinning and allows GitHub-owned actions and `astral-sh/setup-uv` only. No repository or environment secret and no variable exists, and the default `GITHUB_TOKEN` permission is read.
- Ruleset 26390376 still requires its seven checks with up-to-date branches and zero mandatory approvals, and has no bypass actor. The `github-pages` environment publishes from `main` only. The unused `copilot` environment has no protection rule.
- The previous Web filters would skip the build and tests on a pull request touching only `design/received/2026-11-03/icons.css` or only the isolation manifest read by the Web unit suite. They also omitted both files from the `push` trigger. PR #72 adds both paths to both filters (D-40).
- `Planning package checks` previously tested the Figma plugins on the Node of the runner image (22.23.5 in the runner-images README read that day). ADR-002 and UD-47 specify Node 26. The [job on `0c565fb`](https://github.com/Aymenchaghoub/etaye/actions/runs/45651486832/job/139336872068) reports `node: v26.13.1`.
- Measured over 14 days of job data: a full `Web verify` takes 3.1 to 3.8 minutes and a full `API verify` 1.8 to 2.7 minutes, against limits of 25 and 20 minutes. No dependency or browser cache was added: the two installation steps take 3 and 7 seconds.
- Left to Aymen's decision: Dependabot version updates for npm, Maven and Docker images, a Docker build smoke for the demo package, Playwright failure traces, `Dependency review` as a required check and the CodeQL compilation on unchanged code.

Prepared on 2026-11-25 by the [CI/CD quality hardening](ci-cd-quality-audit.md) pull request (repository-side changes only; none is observed on `main` until it merges):

- Authenticated read-back before the change: ruleset 26390376 unchanged with its seven required contexts; Actions limited to GitHub-owned actions and `astral-sh/setup-uv@*` with SHA pinning required; default token permission `read`; no secret or variable; 0 open Dependabot, code-scanning and secret-scanning alerts; Dependabot security updates, secret scanning and push protection enabled.
- `Planning package checks` gains `tools/check_workflow_policy.py` (invariants over every workflow, discovered rather than listed), `actionlint` 1.7.12 (release checksum verified) and `zizmor` 1.33.1 (hash-locked). All three report nothing on the six existing workflows beyond three `checkout` pins that lacked a version comment, now fixed. The same three reject a deliberately unsafe fixture.
- `tools/ci_scope.py` replaces the hand-kept path lists of `API verify`, `Web verify` and `Dependency review`; the check names, the always-start behavior and the required contexts are unchanged, and an unclassified path verifies everything.
- Base images of the demonstration package and the local database are pinned by digest; Dependabot now also covers npm, Maven, Docker and Docker Compose, with a limit of three pull requests per ecosystem, grouping and a seven-day cooldown for version updates (security updates are separate and not delayed). The Corepack bootstrap verifies a release digest and pnpm carries an integrity hash.
- Not changed, and left to Aymen: the ruleset (`Dependency review` stays optional), repository and Dependabot secrets, the Actions allowlist, environments, and any SonarQube Cloud account or app. No paid service was enabled.

Prepared on 2026-11-26 by the [SonarQube Cloud integration](sonarqube-cloud.md) pull request ([PR #82](https://github.com/Aymenchaghoub/etaye/pull/82)):

- Dedicated non-required workflow `.github/workflows/sonarqube.yml` using `SONAR_TOKEN` (stored in GitHub Actions repository secrets by the owner) on trusted `main` pushes, manual `main` runs, and same-repo pull requests targeting `main` only; fork and Dependabot pull requests are skipped in `preflight` without secret access.
- Official pinned scanners (`sonar-maven-plugin` `5.9.0.7382`, `@sonar/scan` `5.1.0`, `pysonar` `1.11.0.6012` hash-locked) require zero third-party GitHub Actions; the `selected-actions` allowlist and the seven required ruleset checks remain unchanged.
- `tools/check_workflow_policy.py` enforces a narrow, explicit `pull_request` secret exception for `sonarqube.yml` (`SONAR_TOKEN` only, `branches: [main]`, step-only `env`, job-level `trusted == 'true'` guard).

Authorized on 2026-11-26 ([PR #81](https://github.com/Aymenchaghoub/etaye/pull/81)):

- `Dependency review` (GitHub Actions `15368`) is promoted to the eighth required check in ruleset `26390376` alongside `Planning package checks`, `Analyze tooling`, `Analyze API (Java)`, `Analyze Web (TypeScript)`, `API verify`, `Web verify` and `CodeQL` (`57789`). `.github/workflows/dependency-review.yml` triggers on all `pull_request` events targeting `main` (without a `types:` filter), and `tools/check_workflow_policy.py` (`REQUIRED_JOB_NAMES`) enforces it locally. `Package verify` and `SonarQube Cloud` stay optional during observation.

Authorized on 2026-11-27 ([PR #93](https://github.com/Aymenchaghoub/etaye/pull/93), [PR #94](https://github.com/Aymenchaghoub/etaye/pull/94)):

- `Package verify` (`integration_id: 15368`) is promoted to the ninth required check in ruleset `26390376` after PR #93 (`b7efbd7`) added it to `tools/check_workflow_policy.py` and PR #93 + `main` (`b7efbd7`) validated cleanly. Before/after JSON diff confirmed only that entry was added, keeping all eight existing checks, `strict_required_status_checks_policy: true`, `do_not_enforce_on_create: true`, and `bypass_actors: []` intact.
- PR #94 (`5b38f3c`) validated live against the nine-check ruleset (`16/16` PR checks) and tightened native anti-regression coverage thresholds (`90/85` API bundle, `90/80` critical packages, `90/85` combined Web LCOV, `90/85` Python Cobertura, `80/80/70/80` Web `.ts`), while SonarQube Cloud (`10/10` PR observations) stays optional to preserve fork and Dependabot compatibility.

Generic-pattern and partner-validity options were not enabled: their current individual setup documentation requires organization-owned repositories with Secret Protection. Full-history Gitleaks provides the separate generic-pattern scan without a paid entitlement. [Generic patterns](https://docs.github.com/en/code-security/how-tos/secure-your-secrets/detect-secret-leaks/enabling-secret-scanning-for-generic-patterns), [partner validity checks](https://docs.github.com/en/code-security/how-tos/secure-your-secrets/customize-leak-detection/enable-validity-checks).

This record covers CI checks and repository controls. See the [continuation record](../continuation-archive.md#cicd-audit-two-corrections-in-review--2026-11-25) for the execution scope of the application checks on PR #72.

## GitHub environments — 2026-12-01 (story 11.1)

Aymen approved the creation in chat on 2026-12-01 (UD-112 scope). The environment `production` was created through the GitHub API with Aymen's own authenticated account and read back immediately.

| Environment | Required reviewer | Deployment branches | Variables | Secrets | Role |
| --- | --- | --- | --- | --- | --- |
| `demo` | `Aymenchaghoub` (self-review allowed) | `main` only | 4 (Azure identifiers, migration public key) | 0 | Staging in all but name; a later story of epic 11 creates `staging` and retires it (a rename is unverified) |
| `ghcr-release` | Not re-read on this date | Not re-read on this date | 0 | 0 | Publication of signed release images |
| `production` | `Aymenchaghoub` (self-review allowed) | `main` only | 0 | 0 | Skeleton: the only environment of the dormant [`promote-prod.yml`](../../.github/workflows/promote-prod.yml) |

**Verified observation.** The read-back of `production` returned one `required_reviewers` rule naming `Aymenchaghoub`, one custom branch policy `main` (type branch), `can_admins_bypass: true` as for `demo`, zero variables and zero secrets. Nothing deploys to it: its single job runs only when the repository variable `PROD_ACTIVATED` equals `true` and that variable does not exist (checked with the repository variables listing, which was empty). No Azure identity, federated credential or secret is attached to it, so approving it would not reach any cloud resource.

**Limits.** `can_admins_bypass` is true and self-review is allowed because the repository has a single maintainer; the approval is a deliberate pause, not a separation of duties. The `demo` identity and credential are unchanged.

## The automatic staging delivery — story 11.3

**Verified observation, 2026-12-02:** with Aymen's written authorization of the operations of stories 11.3 and 11.4, the environment `ghcr-staging` was created (no `required_reviewers` rule, one custom branch policy `main` of type branch, `can_admins_bypass: true`, no variable, no secret) and `ca-etaye-demo` was switched to Multiple revision mode with 100 % of traffic on its serving revision `ca-etaye-demo--review-ip-restricted-180152` and no `latestRevision` entry; both were read back. [`deliver-staging.yml`](../../.github/workflows/deliver-staging.yml) runs on push to protected `main` only and reads no repository secret.

| Item | Scope |
| --- | --- |
| Top-level token | `contents: read`. The jobs `scope`, `candidate` and `verify` add only `actions: read` (and `attestations: read` for `verify`). |
| GitHub environment `ghcr-staging` | No `required_reviewers` rule (the merge to `main` is the review, UD-115 P1), one custom branch policy `main`, no secret, no variable. Only the job `publish` binds it, with `packages: write`, `attestations: write` and `id-token: write`. |
| GitHub environment `staging` | The job `stage` binds it with `contents: read` and `id-token: write`; the identity is the one of story 11.2 (read, write and read revisions of the app only). |
| Workflow policy | Reserves `staging` to `verify-staging-identity.yml`, `deliver-staging.yml` and `verify-staging-database.yml`, and `ghcr-staging` to `deliver-staging.yml`; only that `publish` job may write packages; every step is pinned (see the [strategy](cicd-deployment-strategy.md#automatic-delivery-to-staging-story-113)). |

**Story 11.4 (migration).** The `stage` job also reads two environment secrets of `staging`, `STAGING_DB_OWNER_URL` and `STAGING_DB_ADMIN_URL`, set by the operator (an agent may not enter a secret). The administrator secret is the larger accepted risk: it can read and rewrite the dedicated synthetic staging database, and it sits in a public repository's environment behind the `main` restriction and the policy that lets only the staging step of the delivery and the read-only database verification read it (UD-117 B1, confirmed by Aymen on 2026-12-02, UD-121). The backup never leaves the runner's disk and no step uploads it. The same two secrets are also read by one other workflow, the manual read-only `verify-staging-database.yml` (environment `staging`, `contents: read`, no OIDC token, one job whose steps are pinned by the policy); the environment `staging` is reserved to the identity check, the delivery chain and that workflow. The live migration needs the variable `STAGING_MIGRATE` as a second switch, so adding the secrets alone never changes the database.

**Story 11.5 (smoke).** The staging identity also edits the ingress rules of the app for the length of the smoke checks, which its role already allows (write on the app); the rule is `ci-runner-<run>-<attempt>`, a `/32` of the runner, removed by a trap and cleared first by the next run. The runner's public address is read from `api.ipify.org`. The traffic switch is off until the operator sets `STAGING_PROMOTE`.

**Limits.** The published images are public (public GHCR packages, synthetic data only): each useful merge adds one release to GHCR storage, unmeasured. A concurrent job that the policy does not catch could still request the environments, as for the identity of story 11.2: the controls are the `main` restriction of the environment and the policy. The chain publishes releases that carry migrations and, since story 11.4, stages those whose migrations are additive (the expand-only gate); a release with another migration is published and stops before staging until a signed receipt exists.

## The environment `staging` and its Azure identity — 2026-12-01 (story 11.2)

Aymen approved each creation in chat on 2026-12-01 with its scope (UD-114 does not stand for them). Created with the runbook commands under his accounts and read back immediately; only identifiers appear here.

| Object | Read-back |
| --- | --- |
| GitHub environment `staging` | No `required_reviewers` rule (the deployment is automatic, UD-113 V1), one custom branch policy `main` (type branch), `can_admins_bypass: true`, 3 variables (`AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`), 0 secrets. `demo` (4 variables) and `production` (0) are unchanged. Tenant and subscription equal those of `demo`; the client identifier differs. |
| Azure identity `id-etaye-staging-delivery` | User-assigned, `rg-etaye-demo`, Belgium Central, client `d9b55c2e-4dc2-4985-919b-37777fca8764`, tags `Environment: staging`, `Project: etaye`, `Purpose: synthetic-portfolio`, `ManagedBy: azure-cli-runbook`. |
| Federated credential `github-staging` | Issuer `https://token.actions.githubusercontent.com`, audience `api://AzureADTokenExchange`, subject `repo:Aymenchaghoub@169604218/etaye@1443297766:environment:staging`. It is the only credential of that identity. `github-demo` on the demo identity is unchanged. |
| Role assignment | One: `Etaye Demo Revision Publisher` at the scope of `ca-etaye-demo`, nothing at the resource group or the subscription. The demo identity's single assignment is unchanged. |

**Verified observation.** [`verify-staging-identity.yml` run 46750825729](https://github.com/Aymenchaghoub/etaye/actions/runs/46750825729) on `main`: the `staging` job passed (the demo identity refused with `AADSTS700213` for the subject `…:environment:staging`; the staging identity signed in; its effective permissions on the app are exactly `containerApps/read`, `containerApps/revisions/read` and `containerApps/write`; the app can be read; the resource group cannot, `AuthorizationFailed`) and the `no_environment` job passed (the staging identity refused for the subject `…:ref:refs/heads/main`). [Run 46750982814](https://github.com/Aymenchaghoub/etaye/actions/runs/46750982814) from the branch `docs/story-11-2-evidence`: the `no_environment` job passed (refused for the subject `…:ref:refs/heads/docs/story-11-2-evidence`) and the `staging` job was rejected by GitHub before any step ran: "Branch "docs/story-11-2-evidence" is not allowed to deploy to staging due to environment protection rules."

**Limits.** The environment has no reviewer and administrators can bypass it (a single maintainer): its controls are the `main` restriction and the repository ruleset. The credential binds the environment, not the workflow or the branch; the workflow policy reserves `staging` to the workflows it lists. The case of another environment ran afterwards, with Aymen's approval of the deployment in `ghcr-release`: in [run 46751540576](https://github.com/Aymenchaghoub/etaye/actions/runs/46751540576) the `other_environment` job passed and the staging identity was refused for the subject `…:environment:ghcr-release` (`AADSTS700213`); the same run repeated the `staging` and `no_environment` results. The demo environment was deliberately not used. No protected `deploy-demo.yml` run was made: its path is unchanged and read-backs show the demo credential, role assignment and variables untouched.

## Guard-rail checks added by story 11.6 — 2026-12-02

`tools/run_secret_scan.sh` still scans the whole history with Gitleaks 8.30.1 and `.gitleaks.toml`; it now also builds a synthetic leaked token in a temporary directory outside the repository and fails when the scanner does not flag it, so a silent scanner cannot pass. Push protection and secret scanning remain repository settings: their state is read back by hand at each audit and is **not** enforced by a check. The workflow log rules and the secret-name manifest are described in the [strategy](cicd-deployment-strategy.md#guard-rails-and-secret-hygiene-story-116).

## Manual trigger of the delivery workflow added by story 11.9 — 2026-12-02

`deliver-staging.yml` runs on a push to protected `main` and, since story 11.9, on one manual dispatch (UD-128 P1) whose only input is the boolean `rollback_drill`, off by default; `tools/delivery_workflow_policy.py` rejects any other trigger or input. A manual run is bound by the same controls as a push: every job runs only on protected `main`, the `staging` environment keeps its deployment-branch rule, the staging identity keeps its narrow role, and the drill additionally needs a commit without pending migrations. Whoever can dispatch workflows on the repository can start a delivery of the current `main` to staging; that is the same reach as merging to `main`, which the ruleset already restricts. The smoke account secret `STAGING_SMOKE_PASSWORD` is read only by the `stage` job (policy pinned) and never reaches a log or an artifact (the log-hygiene check and the stand-in tests).
