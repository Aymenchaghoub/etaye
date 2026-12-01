# ADR-017 — Secrets, identities and migration execution for staging

Status: Accepted by Aymen on 2026-12-01 (UD-108), on the choices A1, B1, C1, D1, E1 and F1 of the [secrets and migrations review](../design/reviews/2026-12-01-secrets-migrations-review.html). Date: 2026-12-01. Related: ADR-016 (environments), ADR-007, ADR-015, UD-77, UD-107.

**Not implemented.** This record fixes the rules. No secret is created or moved, no identity is issued and no workflow changes until the stories of the continuous-delivery milestone ship, each with its own phase 0 and Aymen's written authorization. Access and domain are decided on their own page and are out of this record.

## Context

Verified on 2026-12-01 with the CLIs, read-only, names only: the repository holds one secret, `SONAR_TOKEN`; the GitHub environment `demo` holds no secret and four variables (three Azure identifiers and the public key that verifies Aymen's signed migration receipt); the Container App holds three secrets (`db-runtime`, `db-identity`, `visitor-auth`); the schema owner credential, the receipt signing key and the visitor credentials live on Aymen's workstation, outside Git and GitHub. The deployment workflow verifies a signed receipt and stages a revision; it does not migrate. Neon is a free project with public connections, an empty IP allowlist, verified TLS and a six-hour restore history, and the staging database is about 40 MB. The GitHub repository is **public**, so workflow logs and artifacts are readable by anyone.

## Choice

1. **Where secrets live (A1).** What the pipeline needs goes in the secrets of the GitHub environment `staging`, restricted to `main`. The application's own secrets (`db-runtime`, `db-identity`, `visitor-auth`) stay in Azure, written once, and an image deployment does not read them again.
2. **Who migrates (B1).** The migration runs in the GitHub runner, with the signed migrator image from the release digest and the schema owner credential of the staging database, held only as a secret of the `staging` environment. The connection uses TLS with full verification. The risk is bounded by a synthetic database, by the `main` restriction and by the absence of any secret in pull-request workflows. The alternative of an Azure job that holds the password was not chosen.
3. **Safety net (C1).** Before each migration the chain takes a logical backup (`pg_dump`) of the staging database. Because the repository is public, the backup stays on the runner's ephemeral disk for the duration of one job and is never uploaded as an artifact; migration, Flyway validation, deployment and smoke checks therefore run in that one job. If any of them fails, the chain restores the backup and the previous revision. If the run is cancelled, no backup persists and the six-hour Neon restore history is the manual fallback. No Neon API key is stored.
4. **Gate before an automatic migration (D1).** Staging migrates without a signed receipt only if the CI has proven that the previous release runs on the candidate schema (the upgrade-path check of the CI/CD strategy; expand and contract changes only). The signed receipt remains the control for prod when it is activated.
5. **Identities and rotation (E1).** One OIDC federated credential per environment, created by the infrastructure code or the CLI, restricted to the deployment workflow and to `main`, and no long-lived Azure secret. The database passwords get a written rotation in the runbook.
6. **Hygiene (F1).** Secret detection in the CI, GitHub push protection, logs that never print a value, and a migration role distinct from the application roles. Each control has a test.

## Alternatives not chosen

All secrets in GitHub including the application passwords rewritten at each deployment; an Azure Key Vault; an Azure Container Apps job that holds the owner password; the signed receipt kept for staging too (staging would stop being automatic whenever the schema changes); a Neon restore point through the API (it needs an API key whose scope is, to our knowledge, the whole personal account; to be verified before reconsidering); no safety net beyond the six-hour history; migration without any compatibility proof; one federated credential for every environment; a single protection against pushes without CI detection.

## Consequences

The first stories add: the `staging` environment and its federated credential; a workflow that builds, migrates with a backup and restore, deploys and smoke-tests in one job; the compatibility proof in the CI; secret detection and its tests; the runbook rotation. They also bring the cloud schema from V15 to V19. The CI/CD strategy and the runbook are updated by those stories. The owner credential of the staging database becomes a GitHub environment secret, which is the main accepted risk of this record.
