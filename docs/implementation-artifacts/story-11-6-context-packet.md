# Story 11.6 context packet — Guard the delivery chain and its secrets

**Phase 0, 2026-12-02. Development authorized under [UD-124](../planning-artifacts/decisions-assumptions.md#story-116-authorization-and-guard-rail-choices--2026-12-02).** Design choices G1 to G6 were taken under Aymen's delegation ([UD-117](../planning-artifacts/decisions-assumptions.md#staging-migration-choices--2026-12-02), recorded for this story as [UD-125](../planning-artifacts/decisions-assumptions.md#story-116-authorization-and-guard-rail-choices--2026-12-02)): no review page was shown; every choice is a **Proposal taken under delegation** that he may revisit. Requirements FR-019, FR-020; rule BR-018; journey J-08; acceptance test design AT-051 (operational evidence, no visual review).

## Baseline and gate

- **Verified observation.** Stories 11.3 to 11.5 are merged (`main` at `4f828d7`, pull request #160, on 2026-12-02). The staging database was migrated from V15 to V19 by the first live delivery run (`46905958467`, which applied V16, V18 and V19, then failed at its smoke and restore). The first complete delivery ran green later the same day (run `46917083302`, `nothing-pending`): the candidate revision was staged without traffic and the smoke passed with the runner rule added and removed.
- **Gate.** One written authorization for 11.6 alone, `development_authorized` left false. Aymen asked for no separate records pull request: the records of the live runs of 11.3 to 11.5 are part of this story's pull request. His standing limits stand: no secret value is entered, read or printed by an agent, and production is not touched.
- **Review.** Local review, then CodeRabbit. Branch at authorization: `feat/11-6-guard-rails`, stacked on the open pull request #158 until it merges.

## Sources read for this packet

Story 11.6 and AT-051 (epic 11); the milestone proposal (row 11.6); ADR-016 to ADR-018 as read for 11.1 to 11.5; the packets and records of 11.1 to 11.5; `infra/azure/app.bicep`, the parameter files, `tools/stage_azure_demo.sh`, `tools/smoke_staging.sh`, `tools/migrate_lib.sh`, `tools/run_secret_scan.sh`, `.gitleaks.toml`, all fourteen workflows (their secret and variable references), `DataSourceConfig.java` and `application.yml`; the configuration reference, the GitHub security record, the cloud runbook; the deferred register (D-76, D-82). Not re-read in full: the PRD, business rules, access matrix, functional journeys, UX, data and API documents and the test strategy (the story changes no behavior, role, data or screen). [Proposal until Aymen accepts that reading depth.]

## Facts (read-only, 2026-12-02)

- **F-1 Secrets in use.** The workflows read three environment-level secrets and one repository secret by name (`SONAR_TOKEN`, `STAGING_DB_OWNER_URL`, `STAGING_DB_ADMIN_URL`), eight variables (the three Azure identifiers per environment, the two switches `STAGING_MIGRATE` and `STAGING_PROMOTE`, `PROD_ACTIVATED`, `DEMO_MIGRATION_PUBLIC_KEY`), and `GITHUB_TOKEN`. The Container App declares three secrets (`db-runtime`, `db-identity`, `visitor-auth`) and maps two to environment variables and one to a mounted file. The receipt signing key never leaves the operator's workstation.
- **F-2 Templates.** `app.bicep` sets `maxReplicas: 1`, an external ingress with `allowInsecure: false` and one `Allow` rule `<operator>/32`, and `edgeAuthMode` restricted to `basic` or `ip-restricted`. No template names a runner rule: the smoke adds and removes `ci-runner-<run>-<attempt>` through the Azure API.
- **F-3 Identity datasource.** `application.yml` declares `${ETAYE_IDENTITY_PASSWORD:}`, an empty default, and `DataSourceConfig.identityDataSource` passed it unchecked to Hikari. The runtime password has no default (an unresolved placeholder stops the start-up). The open point F-8 of the packet of 11.1 is therefore **verified**: a missing identity secret did not stop the start-up by itself.
- **F-4 Scanner.** `run_secret_scan.sh` runs gitleaks 8.30.1 over the whole history with `.gitleaks.toml`; nothing proves that it still detects a leak. Push protection is a repository setting recorded in `github-security.md`, not a file.
- **F-5 Logs.** No workflow or delivery script turns on tracing or dumps the environment; every token passed to a command goes through `env:` or a pipe, and the one place that prints a secret-named variable masks it first.
- **F-6 Rotation.** ADR-017 E1 asks for a written rotation of the database passwords; the runbook has one paragraph for the staging environment secrets and one bullet for the runtime and identity passwords. `SONAR_TOKEN` has its own procedure. The visitor secret and the receipt key have none.

## Scope

1. **Secret manifest** (`infra/azure/secrets-manifest.json`, names only) and a **two-way drift check** (`tools/check_secret_manifest.py`): a name read by a workflow or declared by the Container App template and missing from the manifest fails; a name listed and used by nothing fails; a file that uses a name the manifest does not list for it fails; the manifest may hold no value.
2. **Written rotation** (`docs/operations/secrets-rotation.md`): one section per secret of the manifest; the check fails when a section is missing.
3. **Infrastructure guard rails** (`tools/check_infra_guard_rails.py`): at most one replica, a public ingress only with `allowInsecure: false` and `Allow` rules of single `/32` addresses, only the approved access profiles, no runner rule in a template, no parameter that opens the ingress. A **read-only live assertion** in `tools/stage_azure_demo.sh` (the OIDC verification mode) fails on a rule that is not one allowed address or on a runner rule left open.
4. **Log hygiene** (`tools/check_log_hygiene.py`): no tracing, no runner debug, no environment dump, no secret-named variable printed except masked or piped, no `secrets.*` written into a script line.
5. **Secret detection proof**: `run_secret_scan.sh` builds a synthetic leaked token at run time and fails when the scanner does not flag it with the repository configuration.
6. **Fail-fast**: a blank database secret (identity or runtime) stops the start-up with a message that names the property and carries no value.
7. **Wiring and tests**: a documentation workflow step, the scope rule, unit tests for every check that mutate the repository files to prove each violation fails with a readable reason.
8. **Records** of the live runs of stories 11.3 to 11.5 (UD-124), the cockpit and the continuation note.

## Acceptance criteria (draft)

- **AT-051-A / AC-1.** Given the repository, when the documentation workflow runs, then the manifest, the infrastructure guard rails and the log hygiene pass, the scanner self-test passes, and a blank database secret stops the application.
- **AC-2.** Given a change that adds a secret name to a workflow or to the template without the manifest, lists a name nothing uses, removes a rotation section, adds a second replica, opens the ingress, allows plain HTTP, bakes a runner rule into a template, turns on tracing or prints a secret, then the corresponding check fails with a reason that names the file and the rule.
- **AT-051-B / AC-3.** Given the rotation document, then every secret of ADR-017 has a section with its cadence, its steps and its impact, and no value.
- **AC-4.** Given the live read-only verification, then a runner rule left open or a rule that is not one allowed address fails it.
- **AC-5.** Given the documents, then they state what is enforced statically, what is asserted live, what is not enforced (the push protection setting, the visitor hash strength, the authenticated smoke D-82) and carry no value.

## Decisions taken under delegation (UD-125)

- **G1 Where the checks run.** **W1 (taken)** a step of the documentation workflow, which every pull request runs, reading repository files only. **W2** a new workflow (rejected: another required check to maintain for the same trigger).
- **G2 Manifest format.** **M1 (taken)** a JSON file of names, places, users and rotation identifiers. **M2** extend the configuration reference table (rejected: a Markdown table cannot be checked both ways without parsing prose).
- **G3 Infrastructure rules.** **I1 (taken)** text rules over the Bicep files and the parameter files, with mutation tests. **I2** compile with `az bicep` and inspect the ARM output (rejected for now: needs the Azure CLI and a download in the documentation job; the text rules are simpler and tested).
- **G4 Fail-fast.** **F1 (taken)** an explicit guard in `DataSourceConfig` for the identity and runtime passwords. **F2** remove the default in `application.yml` (rejected: the property is also read through a relaxed binding by tests that register it, and an explicit message is clearer than an unresolved placeholder).
- **G5 Live assertion.** **L1 (taken)** only in the read-only OIDC verification mode, because a delivery clears a forgotten runner rule itself (story 11.5, AC-3) and must not fail on it. **L2** assert in the delivery too (rejected: it would break the recovery path).
- **G6 Records.** **R1 (taken)** the records of the live runs travel with this story's pull request, at Aymen's request (UD-124).

## Approvals the story needs

None beyond UD-124. No secret is created or read: the rotation document describes what the operator does.

## Risks and unverified points

The text rules of G3 follow the current shape of `app.bicep`; a refactor that moves the ingress into a module would make a rule find nothing, which the checks report as a failure to find the ingress rather than a pass. Push protection is a GitHub setting: its state is read by hand (To verify at each audit). The static guard rails prove the templates and the workflows, not the live resources, except for the ingress and replica assertions of the read-only mode.

## Handoff

Implemented on `feat/11-6-guard-rails` under UD-124; see the implementation record below.

## Implementation record — 2026-12-02

Developed on `feat/11-6-guard-rails` under [UD-124](../planning-artifacts/decisions-assumptions.md#story-116-authorization-and-guard-rail-choices--2026-12-02) and the choices of UD-125.

| Piece | Files | Criteria |
| --- | --- | --- |
| Secret-name manifest and two-way drift check | `infra/azure/secrets-manifest.json`, `tools/check_secret_manifest.py`, `tools/test_check_secret_manifest.py` | AC-1, AC-2 |
| Written rotation of every secret | `docs/operations/secrets-rotation.md` | AC-3 |
| Infrastructure guard rails and the read-only live ingress assertion | `tools/check_infra_guard_rails.py`, `tools/test_check_infra_guard_rails.py`, `tools/stage_azure_demo.sh`, `tools/test_stage_azure_demo.py` | AC-2, AC-4 |
| Log hygiene | `tools/check_log_hygiene.py`, `tools/test_check_log_hygiene.py` | AC-2 |
| Scanner self-test | `tools/run_secret_scan.sh` | AC-1 |
| Fail-fast on a blank database secret | `DataSourceConfig.java`, `DataSourceConfigSecretTest.java` | AC-1 |
| Wiring, scope, authorization, documents, records | `.github/workflows/documentation.yml`, `tools/ci_scope.py`, `tools/validate_docs.py`, `_bmad/custom/config.toml`, strategy, configuration reference, security record, the packets of 11.3 to 11.5, continuation | AC-5 |

**Verified observation (local).** Each check passes on the repository and fails, with a reason that names the file and the rule, on the mutations of its tests (a secret missing from the manifest, a name nothing uses, a missing rotation section, a value in the manifest, a second replica, plain HTTP, an open or wide or denying ingress rule, an unapproved access profile, a runner rule in a template, tracing, an environment dump, a printed secret, an interpolated secret). The read-only mode of `stage_azure_demo.sh` fails on a runner rule left open and on a wide or denying rule and accepts the operator address alone. The scanner self-test ran against the pinned Gitleaks 8.30.1 (the full-history scan found no leak and the synthetic token was flagged). The API tests of the guard, the identity lookup and two HTTP suites pass under JDK 25 (22 tests). The tooling suite (560 tests before this story's additions), the document validation and the workflow policy pass.

**Not verified.** The required GitHub checks (API verify, Web verify, Package verify, the documentation job with its new step) had not run when this was written: GitHub Actions was degraded. The full `mvnw verify` and the Web suite were not run locally. The live read-only ingress assertion has not run against Azure (it runs with `deploy-demo.yml` and `stage` false). The state of push protection was not re-read.

**Local review before delivery (2026-12-02).** Two weaknesses found and fixed, each with a failing test first: the drift check read only the first `secrets.*` of a braced expression and ignored brace-less `if:` conditions, `secrets['X']` and `secrets: inherit` or `toJSON(secrets)` (now every non-comment line is read and passing the whole context on fails); and the infrastructure check passed silently when a refactor hid the ingress or `maxReplicas` from its text rules, contrary to what this packet states (now a Container App template without a readable ingress block or `maxReplicas` fails). Residual limits: text rules, not a compiled template (G3, I1); the push protection setting is read by hand.

**Independent review (ZCode, read-only, 2026-12-02) and what it changed.** One guarded review at three angles found weaknesses in the checks themselves; each was fixed with a failing test first. Infrastructure check: comments are stripped before the rules run, a computed `external`, `action` or range no longer passes as "no rule", every container app and every `ingress` block of a file is checked and not only the first, and the parameter files reject an unapproved `edgeAuthMode`, a range wider than `/32` and a runner rule. Log hygiene: secret-looking names are matched in any case, a pipe is allowed only into a command that reads its standard input (`--password-stdin`, `-stdin`), a write to a file is not a print, `sh -x`, `set -e -x`, `set -o … -o xtrace`, `printenv NAME`, `declare -p` and here-strings are caught, a secret is allowed only as an `env:` or `with:` value, and `infra/**/*.sh` is scanned (one demo script was adjusted to write its file explicitly). Manifest check: names and contexts are read in any case and every free-text field is screened for tokens and connection strings. Scanner self-test: only the dedicated exit code 99 with a non-empty report counts as a detection, so a broken flag no longer passes. The documentation-workflow check now requires the guard-rail steps. **Residual limits, stated:** the rules are text rules, not a compiled template (G3, I1); the manifest check does not verify that a reading job is bound to the environment the manifest declares (the mounted file is verified through the chain secret, volume, mount path, and every entry of the template's secrets list must be readable); push protection stays a hand-read setting.
