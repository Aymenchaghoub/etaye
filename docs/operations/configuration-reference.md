# Configuration reference

Status: first version, story 11.1 (2026-12-01). Names only: this file never holds a secret value, a connection string or a password hash. It follows [ADR-016](../decisions/ADR-016-environments-and-continuous-delivery.md), [ADR-017](../decisions/ADR-017-secrets-identities-and-migrations.md) and [ADR-018](../decisions/ADR-018-access-and-domain.md).

## Rules

1. **One home per setting.** A setting is defined in exactly one place, chosen from the table below. Every other place reads it. A second copy is a drift waiting to happen.
2. **Names here, values there.** This file lists the name, the home and the reason. A non-secret value may live in a committed file that is its home (a Bicep parameter file, the names map). A secret value lives in its home and nowhere else, never in Git, in a log, in a workflow summary or in a chat.
3. **Missing means refused.** A required setting that is absent stops the deployment or the start-up. No default stands in for a secret.
4. **Two environments, same keys.** `infra/azure/staging.bicepparam` and `infra/azure/prod.bicepparam` carry the same keys; `tools/test_environment_parameters.py` fails when they drift apart. Prod is a skeleton, so its values exist only to prove the parameterization.
5. **A new setting is added here in the same change that introduces it.** The review of a story lists any setting used by a template, a workflow or the application and absent from this file.

## Homes

| Home | What it holds | Who reads it |
| --- | --- | --- |
| Bicep parameter or `environments.bicep` | Names and shapes that differ per environment and are not secret | `az deployment`, the Bicep check |
| GitHub environment variable | Identifiers of the pipeline for one environment (not secret) | The workflow job bound to that environment |
| GitHub environment secret | Pipeline credentials for one environment (the staging database connections and the smoke password) | The workflow job bound to that environment |
| GitHub repository variable | A switch shared by workflows | Workflows |
| GitHub repository secret | A credential of a service used by several environments | Workflows |
| Azure Container App secret | Runtime secrets of the deployed application | The container, through a secret reference |
| Application property or environment variable | Non-secret behavior of the Spring or Nginx process | The container |
| Operator private store | Administrator database credentials, receipt signing key | The operator |

## Per-environment names (`infra/azure/environments.bicep`)

| Field | staging | prod (skeleton, not deployable) |
| --- | --- | --- |
| `tag` (the `Environment` tag) | `staging` | `prod` |
| `resourceGroup` | `rg-etaye-demo` | `rg-etaye-prod` |
| `deployment` (module name) | `etaye-demo-environment` | `etaye-prod-environment` |
| `containerAppsEnvironment` | `cae-etaye-demo` | `cae-etaye-prod` |
| `containerApp` | `ca-etaye-demo` | `ca-etaye-prod` |
| `database` | `etaye_demo_cloud` | `etaye_prod_cloud` |

Staging keeps the names of the former demo because Azure cannot rename a resource group or a Container App. The two permanent staging ingress rules (`demo-operator` and `operator-university`) are declared directly in `app.bicep` under [UD-137](../planning-artifacts/decisions-assumptions.md#dual-permanent-operator-ip-allowlist-for-staging--2026-12-03). The live `Environment` tag changes from `demo` to `staging` when the foundation template is next deployed; the staging delivery of story 11.3 patches only the container images of the app and leaves tags alone.

## Bicep parameters

| Template | Parameter | Secret | Reason |
| --- | --- | --- | --- |
| `foundation.bicep` | `environmentName` | No | Selects the entry of `environments.bicep`; allowed value `staging` until the prod activation story |
| `foundation.bicep` | `location` | No | Azure region (`belgiumcentral`) |
| `app.bicep` | `environmentName` | No | Same selector for the application |
| `app.bicep` | `sourceSha` | No | Exact source commit of the release |
| `app.bicep` | `apiDigest`, `webDigest` | No | Image digests from the signed release manifest |
| `app.bicep` | `neonDirectHost` | No | Direct Neon hostname of the environment branch |
| `app.bicep` | `operatorIpv4` | `@secure()` (deployment input) | Approved home operator IPv4 address for the permanent `demo-operator` `/32` rule |
| `app.bicep` | `operatorUniversityIpv4` | `@secure()` (deployment input) | Approved university operator IPv4 address for the permanent `operator-university` `/32` rule |
| `app.bicep` | `runtimePassword`, `identityPassword` | Yes | PostgreSQL role passwords; stored as Container App secrets `db-runtime` and `db-identity` |
| `app.bicep` | `edgeAuthMode` | No | `ip-restricted` (the retired `basic` fallback was removed in D-84 step 3) |
| `app.bicep` | `customDemoDomain` | No | Optional `staging.etaye.app` hostname and existing certificate ID |
| `app.bicep` | `revisionTag` | No | Optional revision label |

The secure parameters come from a mode-0600 file outside Git (see the runbook). They are not repository files.

## GitHub

| Name | Kind | Scope | Used by | Note |
| --- | --- | --- | --- | --- |
| `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID` | Environment variable | `demo` (replaced by a new `staging` environment in story 11.2, then retired) | `deploy-demo.yml`, job `azure` | Identifiers of the federated identity, not secrets |
| `DEMO_MIGRATION_PUBLIC_KEY` | Environment variable | `demo` | `deploy-demo.yml` | Public key that verifies a migration receipt |
| `SONAR_TOKEN` | Repository secret | Repository | `sonarqube.yml` | Read only after the trust preflight |
| `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID` | Environment variable | `staging` (created 2026-12-01, story 11.2) | `verify-staging-identity.yml`, job `staging`; `deliver-staging.yml`, job `stage` (story 11.3) | Identifiers of `id-etaye-staging-delivery`, not secrets |
| `PROD_ACTIVATED` | Repository variable | Repository | `promote-prod.yml`, job `activation` | Does not exist. The promotion stays a no-op until it equals `true` |
| Environment `production` | Environment | Repository | `promote-prod.yml`, job `promote` | One required reviewer, `main` only, no secret, no variable |
| Environment `ghcr-release` | Environment | Repository | `release.yml` | Publication; no secret |
| Environment `ghcr-staging` | Environment | Repository | `deliver-staging.yml`, job `publish` (story 11.3) | Automatic publication to GHCR: no reviewer, deployment branch policy `main`, no secret, no variable. Created 2026-12-02 |
| `ETAYE_SIGNER_WORKFLOW` | Step environment | Job | `deliver-staging.yml`, jobs `publish` and `verify` | Names the workflow whose attestations are accepted: `release.yml` (default) or `deliver-staging.yml`; any other value is refused |
| `ETAYE_MIGRATION_GATE` | Step environment | Job | `tools/deliver_staging.sh` | `migrate` (the chain, since story 11.4) runs the expand-only gate and the migration before staging; `stop` exits `3` at any migration change; unset for `deploy-demo.yml`, which asks for a signed receipt |
| `STAGING_MIGRATE` | Environment variable | `staging` (unset until the verification passed) | `deliver-staging.yml`, job `stage`, step that stages | `true` enables the live migration of the staging database; unset stops the run at exit 3 with `migration-disabled`; see the [runbook](cloud-demo-runbook.md#automatic-migration-of-the-staging-database-story-114) |
| `STAGING_DELIVERY_LOCK` | Environment variable | `staging` (unset by default; set to `true` only during manual non-additive windows) | `deliver-staging.yml`, `stage-staging-non-additive.yml` (`ETAYE_STAGING_DELIVERY_LOCK`) | Dual manual migration window lock paired with Azure `tags.DeliveryLock`: `true` blocks `deliver-staging.yml` (including zero-DB-diff promotions and drills) and is required (`true`) by Option 2; ambiguous values fail closed |
| `STAGING_MIGRATION_PUBLIC_KEY` | Environment variable | `staging` | `stage-staging-non-additive.yml` (`ETAYE_STAGING_MIGRATION_PUBLIC_KEY`) | Offline Ed25519 public key verifying v2 non-additive migration receipts (`etaye-staging-migration`, UD-143) |
| `STAGING_DB_OWNER_URL`, `STAGING_DB_ADMIN_URL` | Environment secret | `staging` (to be set by the operator) | `deliver-staging.yml`, job `stage`, step that stages | PostgreSQL URIs of the schema owner and of the administrator of the dedicated staging database; see the [runbook](cloud-demo-runbook.md#automatic-migration-of-the-staging-database-story-114) |
| `STAGING_SMOKE_USER` | Environment variable | `staging` (unset: the authenticated checks are skipped) | `deliver-staging.yml`, `stage-staging-non-additive.yml`, job `stage`, as `ETAYE_SMOKE_USER` | Identifier of the synthetic practitioner of practice A used by the authenticated smoke (story 11.9); set together with the password or not at all |
| `STAGING_SMOKE_PASSWORD` | Environment secret | `staging` (unset: skipped) | `deliver-staging.yml`, `stage-staging-non-additive.yml`, job `stage` only, as `ETAYE_SMOKE_PASSWORD` | Password of that account, set by the operator; passed to `tools/smoke_authenticated.py`, never printed or written to the evidence |
| `ETAYE_ROLLBACK_DRILL` | Workflow expression | derived | `deliver-staging.yml`, job `stage` | `true` only in a manual run with the input `rollback_drill` ticked; the staging script then switches the traffic and undoes it on purpose (no promotion switch needed, refused with pending migrations) |
| `ETAYE_NON_ADDITIVE_PROMOTE`, `ETAYE_ALLOW_DELIVERY_LOCK` | Step environment | `stage-staging-non-additive.yml` / `tools/stage_non_additive.sh` | `tools/stage_azure_demo.sh` | Explicit promotion opt-in (`inputs.promote`) gated on `authenticated == "passed"` and `ETAYE_MIGRATION_GATE=receipt-v2` (non-bypassable by `deliver-staging.yml`) |
| `ETAYE_CANDIDATE_INGRESS_HOST` | Container setting of the web container | set by `tools/stage_azure_demo.sh` in the automatic chain | `tools/configure_cloud_edge.sh` | The one exact revision label address `<app>---candidate.<domain>` that the edge of the candidate accepts; not in `app.bicep` |
| `ETAYE_SMOKE_AUTH_COMMAND`, `ETAYE_ARM_WRITE_ATTEMPTS`, `ETAYE_ARM_WRITE_SECONDS` | Script setting | tests only | `tools/smoke_staging.sh`, `tools/stage_azure_demo.sh` | Replace the authenticated checks by a stand-in; tune the retries of the traffic restore |
| `STAGING_PROMOTE` | Environment variable | `staging` (unset: off) | `deliver-staging.yml`, job `stage`, as `ETAYE_STAGING_PROMOTE` | `true` lets the staging script move the traffic and the `SourceSha` tag to a smoke-tested candidate; anything else leaves the candidate at weight 0 |
| `ETAYE_SMOKE_COMMAND`, `ETAYE_SMOKE_POLL_ATTEMPTS`, `ETAYE_SMOKE_POLL_SECONDS` | Test seam | Process | `tools/test_stage_azure_demo.py`, `tools/test_smoke_staging.py` | Replace the smoke command and shorten the wait for the ingress rule in the stand-in tests; never set in a workflow |
| `ETAYE_MIGRATE_LIB`, `ETAYE_EXPAND_GATE` | Test seam | Process | `tools/test_stage_azure_demo.py` | Replace the migration library and the gate command in the stand-in tests; never set in a workflow (its step is pinned) |
| `ETAYE_MIGRATE_INSECURE`, `ETAYE_MIGRATE_NETWORK`, `ETAYE_MIGRATOR_IMAGE`, `ETAYE_PG_TOOLS_IMAGE`, `ETAYE_FLYWAY_TARGET` | Rehearsal only | Process | `tools/rehearse_staging_migration.sh` | Allow a connection without TLS on a throwaway container network, choose the local images and the target version; never set in a workflow |

[`tools/check_workflow_policy.py`](../../tools/check_workflow_policy.py) enforces that pull request workflows read no repository secret except `SONAR_TOKEN` behind the trust preflight, and that `release.yml`, `deploy-demo.yml` and `promote-prod.yml` read none.

## Azure runtime

| Name | Kind | Home | Note |
| --- | --- | --- | --- |
| `db-runtime`, `db-identity` | Container App secret | Azure | Written by `app.bicep` from the secure parameters (`visitor-auth` retired in D-84 step 3) |
| `ETAYE_INGRESS_HOST`, `ETAYE_CUSTOM_INGRESS_HOST`, `ETAYE_EDGE_AUTH_MODE` | Environment variable | Nginx container | Ingress host and edge authentication mode |
| `SERVER_ADDRESS` | Environment variable | API container | Loopback only |
| `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME` | Environment variable | API container | Direct Neon URL with hostname verification and channel binding |
| `SPRING_DATASOURCE_PASSWORD`, `ETAYE_IDENTITY_PASSWORD` | Secret reference | API container | Point to `db-runtime` and `db-identity` |
| `SPRING_FLYWAY_ENABLED` | Environment variable | API container | `false`: migrations run from the pipeline, not the application |
| `ETAYE_DEMO_ENABLED`, `ETAYE_DEMO_PATIENT_INPUT_ENABLED` | Environment variable | API container | Demonstration behavior switches |
| `ETAYE_WEB_ALLOWED_ORIGINS` | Environment variable | API container | Browser origin allow list |
| `SPRING_DATASOURCE_HIKARI_*`, `ETAYE_IDENTITY_DATASOURCE_HIKARI_*` | Environment variable | API container | Small pools, zero minimum idle |
| `JAVA_TOOL_OPTIONS` | Environment variable | API container | Memory ceilings for the 0.25 vCPU profile |

## Local and database

| Name | Home | Note |
| --- | --- | --- |
| `POSTGRES_USER`, `POSTGRES_DB`, `POSTGRES_ADMIN_PASSWORD`, `POSTGRES_PASSWORD` | `infra/local/docker-compose.yml` environment | Local development database; generated passwords documented in the implementation record |
| `ETAYE_OWNER_PASSWORD`, `ETAYE_RUNTIME_PASSWORD`, `ETAYE_IDENTITY_PASSWORD` | `infra/local/docker-compose.yml` environment | Generated locally, never committed |
| Neon project `etaye`, branch `demo`, database `etaye_demo_cloud` | Neon | The `production` default branch is outside the deployment scope |

## Known gaps (listed, not fixed here)

- The identity datasource password still has an empty default (`${ETAYE_IDENTITY_PASSWORD:}`) in the application properties, but a blank value now stops the start-up: `DataSourceConfig` refuses a missing or blank identity or runtime password and names the property (story 11.6, F-3 of its context packet, `DataSourceConfigSecretTest`). Before that change a missing identity secret did not stop the start-up by itself.
- The names of the secrets of every environment are listed in [`infra/azure/secrets-manifest.json`](../../infra/azure/secrets-manifest.json), checked in both directions against the workflows and the Container App template by `tools/check_secret_manifest.py`; every secret has a written rotation in [secrets-rotation.md](secrets-rotation.md). A name that is unset by design (`PROD_ACTIVATED`, `STAGING_PROMOTE`, `STAGING_SMOKE_USER`, `STAGING_SMOKE_PASSWORD`) is marked in the manifest.
- Application properties are listed from `app.bicep`; the full property set of the Spring profiles is not inventoried here.
