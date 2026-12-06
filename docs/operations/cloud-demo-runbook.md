# Cloud demonstration deployment

This environment serves a synthetic portfolio demonstration. All identities and records are fictional. The application has no clinical validation or certification. Display the French demonstration notice before sign-in and keep real personal and medical information out of the environment.

## Deployment record

The first deployment uses protected main `8ea8b9826685aef45ea32bd8c5a59ef1bb3a1d11`. PR #102 passed the nine strict required GitHub checks and the applicable SonarQube gate. Tooling main closed both S8705 findings as fixed. The API and Web gates are green, and the nine historical API security findings remain open for individual review. [PR #102](https://github.com/Aymenchaghoub/etaye/pull/102) · [Main Tooling run](https://github.com/Aymenchaghoub/etaye/actions/runs/46028069589)

| Component | Status | Verified evidence or next gate |
| --- | --- | --- |
| Neon PostgreSQL 18.7 | Active for schema and synthetic data | Project `etaye`, ID `delicate-mud-08456349`, branch `demo`, ID `br-flat-dawn-bhljxkzz`, database `etaye_demo_cloud`. One direct read/write compute at 0.25 CU. |
| Neon role remediation and database creation | Approved and executed | The owner approved moving the legacy `etaye` database to `etaye_admin`, removing the three privileged roles, recreating them with SQL, and provisioning and marking the dedicated database. Both legacy databases were retained. SQL and management metadata agreed on the ownership transfer and managed-role deletion. |
| Migration and fixture | Approved and executed | The owner separately approved migration and seed in the dedicated database. Flyway validated versions 1, 2, 3, 4, 7, 8, 9, 11. The original managed bootstrap installed `etaye-design-v1`, generation 1. |
| Backup | Export verified | Admin logical dump contained schema history and the checked synthetic rows. An isolated Neon restore succeeded and its scratch target was removed. |
| Azure | Provider registered | The owner approved registration of `Microsoft.App` alone. After registration, the usage endpoint reports one environment available in each of the five allowed regions. Belgium Central contains the Consumption environment in the approved resource group. The deployment managed identity is provisioned. The application awaits the signed release. |
| Azure Bicep foundation | Implemented | [Subscription template](../../infra/azure/foundation.bicep) and [environment module](../../infra/azure/environment.bicep) describe the foundation. Provider-level what-if passed in Belgium Central. The approved foundation is active from the merged Bicep. |
| GitHub Container Registry | Published and verified | Protected [release run 46028272952](https://github.com/Aymenchaghoub/etaye/actions/runs/46028272952) retained the signed release manifest and Trivy reports. The three images are pullable anonymously by verified digest and have SLSA and CycloneDX attestations. |
| Runtime and continuous delivery | First release accepted | External HTTPS and real Chromium checks passed against Neon. The protected delivery workflow verifies the signed release and uses Azure OIDC. The initial runtime uses Single revision mode. |

The owner authorized the remaining deployment operations within the existing scope and cost limits under UD-77. Record the deployed revision, exact source SHA, API and Web registry digests, migrator reference, app URL, schema version, release manifest and previous compatible revision after deployment. Store sensitive evidence outside Git. The operator's private checkpoint, migration catalog results and audit logs remain in the deployment evidence directory.

| Image | Exact first-release reference |
| --- | --- |
| API | `ghcr.io/aymenchaghoub/etaye-api@sha256:eb369ce4f5b13cbb7c003a3561a77d87dcf3cd1f6afc294b19810764652cb99e` |
| Cloud Web | `ghcr.io/aymenchaghoub/etaye-web@sha256:0647dded658e2c996f9193388b2b000466eaa59b43580f27c30a139cf47d3043` |
| Migrator | `ghcr.io/aymenchaghoub/etaye-migrate@sha256:855912c4d1e6fac69427afd711127293c24466191f17e8cecc959dc8f91798e9` |

## Environments

The demonstration is now the **staging** environment of a three-environment model ([ADR-016](../decisions/ADR-016-environments-and-continuous-delivery.md)). Dev is the local stack. Prod is a skeleton: `infra/azure/prod.bicepparam` and the `rg-etaye-prod` names exist, and no template, script or workflow deploys them. Staging keeps the Azure names of the demo (`rg-etaye-demo`, `cae-etaye-demo`, `ca-etaye-demo`) because Azure cannot rename them; the sections below keep saying "demo" for those resources and for the `demo` GitHub environment until the later stories of epic 11 rename the environment and automate the deployment. Every setting and its home is listed in the [configuration reference](configuration-reference.md). A command that takes a parameter file uses `infra/azure/staging.bicepparam`.

## Staging deployment identity (story 11.2)

The environment `staging` signs in to Azure with its own user-assigned identity, one per environment ([ADR-017](../decisions/ADR-017-secrets-identities-and-migrations.md), choice 5; UD-113). The commands below are the creation steps. Each is run by the operator, or by an agent with the operator's approval for that command and its scope. Nothing is a secret: the identifiers are public. Never paste a token.

Variables for the commands (resolved, not stored): `SUB` the subscription, `TENANT` the tenant, `RG=rg-etaye-demo`, `APP=ca-etaye-demo`.

1. **GitHub environment.** No required reviewer (the deployment is automatic), deployment limited to `main`:

   ```bash
   gh api -X PUT repos/Aymenchaghoub/etaye/environments/staging --input - <<< \
     '{"prevent_self_review": false, "reviewers": [], "deployment_branch_policy": {"protected_branches": false, "custom_branch_policies": true}}'
   gh api -X POST repos/Aymenchaghoub/etaye/environments/staging/deployment-branch-policies -f name=main -f type=branch
   ```

2. **Identity**, in the resource group of the staging app, tagged by environment:

   ```bash
   az identity create -g "$RG" -n id-etaye-staging-delivery -l belgiumcentral \
     --tags Environment=staging Project=etaye Purpose=synthetic-portfolio ManagedBy=azure-cli-runbook
   ```

3. **Federated credential**, for the one environment subject. The subject is the repository's immutable `sub_claim_prefix` followed by `:environment:staging`; the name-only form is refused (`AADSTS700213`):

   ```bash
   set -euo pipefail
   prefix=$(gh api repos/Aymenchaghoub/etaye/actions/oidc/customization/sub --jq .sub_claim_prefix)
   az identity federated-credential create -g "$RG" --identity-name id-etaye-staging-delivery -n github-staging \
     --issuer https://token.actions.githubusercontent.com --subject "$prefix:environment:staging" \
     --audiences api://AzureADTokenExchange
   ```

4. **Role assignment**: the existing custom role, at the scope of the app only, never at the resource group or the subscription:

   ```bash
   principal=$(az identity show -g "$RG" -n id-etaye-staging-delivery --query principalId -o tsv)
   az role assignment create --assignee-object-id "$principal" --assignee-principal-type ServicePrincipal \
     --role "Etaye Demo Revision Publisher" \
     --scope "/subscriptions/$SUB/resourceGroups/$RG/providers/Microsoft.App/containerApps/$APP"
   ```

5. **Variables of the environment** (identifiers only, no secret): `AZURE_CLIENT_ID` (the identity's client identifier), `AZURE_TENANT_ID` and `AZURE_SUBSCRIPTION_ID`, with `gh variable set NAME --env staging --body VALUE`.

6. **Proof.** Dispatch [`verify-staging-identity.yml`](../../.github/workflows/verify-staging-identity.yml) from `main` with the tenant, the staging client and the demo client identifiers as inputs (`gh workflow run`). The `staging` job must pass: the demo identity is refused, the staging identity signs in, its effective permissions on the app are exactly `containerApps/read`, `containerApps/write` and `containerApps/revisions/read`, the app can be read and the resource group cannot. The `no_environment` job must pass (the identity is refused for a job without an environment). Dispatched from another branch (with `include_other_environment` left false), `staging` is refused by the environment's branch policy, whose message is recorded as evidence, and `no_environment` still passes. `include_other_environment` adds the same refusal from `ghcr-release`, which needs Aymen's approval there.

7. **Read-backs**, kept as evidence (identifiers only):

   ```bash
   gh api repos/Aymenchaghoub/etaye/environments/staging --jq '{rules: [.protection_rules[].type], policy: .deployment_branch_policy}'
   gh api repos/Aymenchaghoub/etaye/environments/staging/deployment-branch-policies --jq '[.branch_policies[] | {name, type}]'
   gh variable list --env staging
   az identity show -g "$RG" -n id-etaye-staging-delivery --query '{name:name, clientId:clientId, tags:tags}'
   az identity federated-credential list -g "$RG" --identity-name id-etaye-staging-delivery --query '[].{name:name, issuer:issuer, subject:subject, audiences:audiences}'
   az role assignment list --assignee-object-id "$principal" --all --query '[].{role:roleDefinitionName, scope:scope}'
   ```

**Revocation**, without touching `demo`: remove the role assignment of step 4, then the credential `github-staging`, then the identity, then the environment `staging` and its variables. There is no secret to rotate, and an unchanged trust needs no rotation. Azure requires the issuer and subject pair to be unique on an identity, so a replacement credential with the same subject cannot be created before the old one is removed: replacing the credential means deleting `github-staging` and creating it again (steps 3 and 7), with a short interruption during which the staging jobs cannot sign in, and a read-back afterwards. The demo identity is not involved. The first sign-in after a creation can fail for a short time while the credential propagates.

## Neon provisioning and credentials

Use Neon CLI with the existing authenticated profile and PostgreSQL 18 client tools. Resolve the target by explicit project and branch IDs on every management command. Check the scope and the endpoint returned for that branch before PostgreSQL operations. The protected `production` branch and other Neon projects are outside the deployment scope.

Use the provider management API to transfer ownership of the retained legacy database. Check `pg_shdepend` across databases and `pg_auth_members` before deleting exact provider-managed roles. Wait for catalog operations to finish and verify the resulting state in the API and SQL. Neon can include a project-level endpoint synchronization operation alongside a demo catalog operation. The demonstrated branch scope belongs to the latter and to the actual resource request. Create the dedicated database with the administrator as owner and revoke `PUBLIC` database privileges on that database.

Run [role initialization](../../infra/local/init-roles.sh) and [managed demo marking](../../infra/demo/mark-demo-database.sh) using the existing administrator credential and new independent application passwords. The marker requires exact and matching database configuration and an empty target. Keep management credentials and temporary files in a private directory with mode `0700` and files with mode `0600`. Use a trusted local secret file or a private credential store, avoid shell tracing and use secret references for the hosted API. Access the administrator and migration-owner credentials only during controlled operations.

| Role | Verified allocation |
| --- | --- |
| `etaye_admin` | Owns the databases `etaye` and `etaye_demo_cloud` on branch `demo` and the latter's `etaye_demo_bootstrap` schema. Its provider privileges and BYPASSRLS remain available for provisioning and logical backup. |
| `etaye_owner` | Owns `public`, `etaye_demo` and all application tables. The administrator has role administration but gained no persistent SET or INHERIT access to this owner. |
| `etaye_runtime` | Dedicated login for application SQL, with only an explicit database CONNECT grant and schema usage. |
| `etaye_identity` | Dedicated login with column and function grants for identity resolution. Direct clinical SQL is denied. |

All three application roles are login roles with no SUPERUSER, CREATEDB, CREATEROLE, REPLICATION or BYPASSRLS and no inbound role memberships. None can create database schemas or temporary tables. The two operational roles have no CREATE on the application schema. Recheck PostgreSQL catalogs after role changes, since provider-managed role listings and SQL role state have different visibility.

Use libpq with `PGSSLMODE=verify-full`, `PGSSLROOTCERT=system` and `PGCHANNELBINDING=require` on supported clients. Use the direct hostname verified for this branch. Java uses `sslmode=verify-full`, `sslfactory=org.postgresql.ssl.DefaultJavaSSLFactory` and `channelBinding=require`. Check the actual trust store in each packaged JVM. Direct libpq verified TLS 1.3 at the Neon proxy. The server-side TLS view reflects the connection behind Neon's proxy. Both Java 25 with pgJDBC 42.7.14 and the one-shot Flyway image authenticated with hostname verification. [Neon role documentation](https://neon.com/docs/manage/roles) · [Neon database ownership API](https://neon.com/docs/manage/databases) · [Neon TLS](https://neon.com/docs/connect/connect-securely)

## One-shot migration and synthetic fixture

The application keeps Flyway disabled. Execute migrations once from a controlled release using the schema owner. Pin the migrator image and upstream Linux amd64 manifest. The initial one-shot run used Flyway OSS 13.13.0. Build input came from the tracked baseline files. The upstream index digest was `sha256:53b3979ee3928ffab3019aadac89704dc939d54489e02dc3a600d86a4afb110c`, the Linux amd64 base manifest was `sha256:880e6227ef2c99ef435dc4907f593c4342ecac83f28b88e424efc4f5695fe35f`, and the local derived platform manifest was `sha256:bdb6a4b72be22df4c407d1456b1977b4fa942884adcd19d3fda46ecbc8c54f99`. These references identify the local one-shot build and its upstream base. Published release attestations remain pending. The previous integrated scan reported 16 HIGH and zero CRITICAL Flyway occurrences. Reassess findings on each candidate using the existing [dispositions](deployment-readiness.md#7-sboms-trivy-0762-image-scans-and-ghcr-release-design).

1. Verify the target branch, dedicated database, migration role, previous schema version and backup decision. Prevent overlapping migrations and require the named release approval.
2. First deployment only: run `flyway info` against the validated empty, marked database. Mount the private config read-only into the one-shot container as a user who can read it. Set the location to `filesystem:/flyway/schema`, default schema to `public`, schema creation off, clean disabled, migration naming validation on and baseline-on-migrate off. Use the verified TLS settings without credentials in the URL.
3. Run `flyway migrate`, then `flyway validate`. Compare successful versions, checksums and `installed_by` in `public.flyway_schema_history`. Stop and diagnose any mismatch. Existing migrations V1–V12 are immutable.
4. First deployment only: run [managed synthetic bootstrap](../../infra/demo/bootstrap-managed-demo.sh) with the exact matching database variables. It checks the marker, takes a transaction advisory lock, verifies schema compatibility and refuses pre-existing application rows or allocated RLS heaps. Subsequent migrations must preserve data. Add new compatible fixture instructions when schema revisions require them.
5. Verify table owners, tables, foreign keys, indexes, FORCE RLS and effective role grants. Use the existing synthetic practices to check unscoped and cross-practice denials, transaction reuse and login resolution. Leave read-only verification transactions closed. Reserve the database-dependent readiness URL for bounded acceptance checks.

Live Neon checks on the baseline verified 19 public application tables, all 12 expected FORCE RLS tables, ten named indexes and nine named foreign keys. Scoped patient results were 3 and 1 in the two synthetic practices, with zero foreign practice rows on each query and zero unscoped patient, record and measurement rows. Commit and rollback cleared the transaction-local setting on the same connection. The identity role resolved a known synthetic sign-in and was denied clinical reads. The runtime role was denied SET ROLE to the schema owner. The fresh fixture contained two practices, four patients and four records, six measurements, only fictional email domains, and zero active sessions.

For a dedicated managed synthetic demo that offers reset, upgrade the reset definition after Flyway validates V21 and before allowing another reset. Rerun the managed synthetic bootstrap on that existing marked and seeded database. Its seeded branch installs the preparation-aware definition without reloading the fixture or deleting data. Check the fixture generation stays unchanged. Staging keeps `ETAYE_DEMO_ENABLED=false`, so its regular schema delivery requires no reset installation.

## Backup and recovery

Use the direct TLS endpoint and PostgreSQL tools of the server's major version. Take the dump with the existing administrator on this dedicated synthetic database. The actual owner-only data export was refused under FORCE RLS. Export `public` and `etaye_demo` in custom format with `pg_dump`. Keep the administrator-owned marker out of the archive. Use a restricted output and store its SHA-256 separately. Check the table of contents with `pg_restore --list` and check representative row counts from an in-memory `pg_restore --data-only` extraction. The verified export contained 8 Flyway versions, 4 patients, 4 records, 6 measurements and 1 fixture row. Protect the dump even when it contains only synthetic data.

Create and mark a fresh dedicated synthetic restore database. Prepare the same role names, and exclude the precreated `public` and `etaye_demo` schema creation entries. Neon preinstalls default table and sequence grants for `cloud_admin`. Compare those exact default ACLs in the source and target before excluding their two provider-owned entries from the restore list. Retain application ACLs. Run `pg_restore --no-owner --exit-on-error --single-transaction --use-list` as the schema owner. This sequence was verified on Neon. The baseline provider ACLs matched, the first failed attempt rolled back fully, and the retry preserved history, ownership, row counts and all expected isolation rules. The temporary database was removed after verification. Check required extensions, ownership, ACL, Flyway history, row counts, tenant isolation and app journeys before switching any database reference. Retain the active database while verifying the isolated recovery target. Rehearse before a consequential schema promotion. Prefer on-demand backups before migration over frequent fixed schedules.

## Azure foundation and cost

Germany West Central returned `MaxNumberOfEnvironmentsInSubExceeded` at provider validation despite the usage counter advertising one available environment. The same template passed provider-level what-if in Belgium Central, Norway East, Poland Central and Italy North. Belgium Central is the active region. The first warm cloud acceptance measured a median of about 52 ms against the same-origin readiness endpoint from the operator network.

The subscription and region must match the approved deployment scope. Bicep describes `rg-etaye-demo` and a `cae-etaye-demo` environment with one Consumption profile. A separate application deployment will use `ca-etaye-demo`. The foundation omits paid plans, persistent log sinks, private endpoints and reserved networking. ARM represents disabled persistence with a null log destination. Direct log streams remain the troubleshooting interface. [Container Apps logging](https://learn.microsoft.com/en-us/azure/container-apps/log-options)

Build and lint Bicep locally. Before creation, confirm the subscription offer and spending limit, approved region, applicable inventory and current quota, and perform a provider-level what-if for this exact commit:

```bash
bash tools/run_bicep_check.sh
az deployment sub what-if --subscription "$ETAYE_AZURE_SUBSCRIPTION" \
  --location belgiumcentral --template-file infra/azure/foundation.bicep \
  --parameters infra/azure/staging.bicepparam --validation-level Provider
```

The what-if is read-only. Run against the live staging resources at `5a71c40` on 2026-12-01 it showed one new difference: the `Environment` tag of the resource group and the Container Apps environment going from `demo` to `staging`, the change story 11.3 applies. It also lists three properties of `cae-etaye-demo` (`peerAuthentication`, `peerTrafficConfiguration`, `publicNetworkAccess`) as deleted; these are provider defaults the template does not set, and the same lines appear with the templates of the previous commit, so they are what-if noise, not a change.

For a new authorized foundation, use subscription-scope deployment with the same parameters and incremental mode. Confirm the two expected resources, the Consumption profile, and absence of any workspace or unrelated resource. Record the complete deployed inventory from Azure. Use the application and identity configuration approved under UD-77.

Current observed budget: EUR 1 monthly, EUR 0 reported, with alerts at 50% and 100% actual and 100% forecast. The student spending limit is On. The owner confirmed USD 100 available through November 2027 in the student sponsorship portal. The monthly plan includes 180,000 vCPU-seconds, 360,000 GiB-seconds and 2 million incoming HTTP requests across the Azure subscription. A 0.75 vCPU / 1.5 GiB replica can use approximately 66.7 active hours under the two resource grants. The initial target is at most 60 hours of combined active replicas, with headroom for unusual activity. Allow for cold startup, scale-down delay, requests, transfer and any overlapping revision. Scope any change to the approved financial envelope. [Azure billing](https://learn.microsoft.com/en-us/azure/container-apps/billing) · [Student offer](https://azure.microsoft.com/en-us/pricing/offers/ms-azr-0170p/) · [Sponsorship balance](https://www.microsoftazuresponsorships.com/balance)

| Scenario | Active replica hours | vCPU-seconds | GiB-seconds | Neon compute at 0.25 CU over the same active hours |
| --- | ---: | ---: | ---: | ---: |
| Limited demonstrations | 8 | 21,600 | 43,200 | 2 CU-hours |
| Regular demonstrations | 30 | 81,000 | 162,000 | 7.5 CU-hours |
| Upper trial envelope | 60 | 162,000 | 324,000 | 15 CU-hours |
| Sustained traffic | 100 | 270,000 | 540,000 | 25 CU-hours |

Neon's compute invoice includes wakeups, its independent suspension delay and activity on other branches of the same project. Current provider Free limits include 100 CU-hours per project per month and 1 GB project storage. Verify actual current transfer and usage allocations in the project console. Poll cloud metrics only during bounded tests and incidents to preserve suspension. [Neon Free limits](https://neon.com/blog/neon-free-plan-1-gb-per-project)

## Runtime, release and continuous delivery

The runtime uses one same-origin Container App. Nginx is the only ingress on port 8081 and proxies to Spring Boot on loopback port 8080. Port 8082 serves the platform's database-free readiness probe. The direct Neon JDBC URL requires hostname verification and channel binding. The API uses separate runtime and identity secrets, small connection pools and zero minimum idle. Flyway stays disabled on the HTTP replica.

The first access model requires the operator's approved IPv4 `/32` addresses (`demo-operator` and `operator-university`, [UD-137](../planning-artifacts/decisions-assumptions.md#dual-permanent-operator-ip-allowlist-for-staging--2026-12-03)) and independent Basic authentication before application sign-in (with `ip-restricted` removing Basic on approved operator networks while preserving default-deny for all other addresses). Keep visitor credentials in the operator's private store. Open the French synthetic-data notice before entering the app and use only fixture identities. The shared demonstration allows clinical reads. Patient writes, fixture reset, invitation acceptance and account recovery are blocked at ingress. The runtime uses no external AI or email services.

The [cloud access preparation](cloud-demo-access.md) documents the explicit IP-restricted profile, the default Basic rollback, optional same-origin HTTPS hostname binding and the separate rollout gates. Azure retains the operator-only policy in both private profiles.

The [release workflow](../../.github/workflows/release.yml) dispatches on protected main. It verifies the exact candidate archives and reports before the protected publishing job copies the verified OCI manifests to GHCR. That job compares registry bytes, verifies SLSA and CycloneDX metadata and signs the final release manifest. The initial API and Web scans had zero high or critical findings. The migrator had 16 reviewed high findings and zero critical findings. Secret scans of the exact three archives and image configurations found zero findings. Store the signed release record and its evidence independently of the workflow artifact retention.

For first deployment, verify the signed manifest and its source SHA, verify all three image attestations and compare the anonymous registry manifests by digest. Supply the selected API and Web digests, direct Neon hostname, both authorized operator IPv4 addresses (`operatorIpv4` and `operatorUniversityIpv4`) and separate runtime and identity passwords to the Bicep parameters. Use a mode-0600 secure parameter file outside Git and a separate placeholder file for provider validation and what-if. Apply only the expected Container App change. Remove transient parameter files after use. Verify the ingress hostname, resource allocation, revision state and exact image digests from Azure.

The [protected delivery workflow](../../.github/workflows/deploy-demo.yml) takes the publication run ID and full release SHA. Start with `stage=false` to verify release integrity and federated access without writing the app. The GitHub `demo` environment requires review and restricts deployment to main. The Azure managed identity trusts the one immutable GitHub repository subject for `Aymenchaghoub/etaye` and `demo`. The subject is the repository's `sub_claim_prefix` from `GET /repos/Aymenchaghoub/etaye/actions/oidc/customization/sub`, followed by `:environment:demo`. Keep the exact issuer `https://token.actions.githubusercontent.com` and audience `api://AzureADTokenExchange`. The initial legacy name-only binding returned `AADSTS700213`. [GitHub immutable subjects](https://docs.github.com/en/actions/reference/security/oidc#immutable-subject-claims) Its custom revision publisher role is assigned only to `ca-etaye-demo`. Runtime database credentials stay in Container Apps secrets. Protected run 46031644684 verified this federation in read-only mode against the actual healthy revision. [OIDC verification](https://github.com/Aymenchaghoub/etaye/actions/runs/46031644684)

The staging step requires Multiple revision mode and verifies that existing traffic is already pinned to one named revision before applying the new image digests. Keep Single mode for the first release and its replica envelope. Before enabling staging on a future release, assess overlapping replicas, verify the migration and compatibility prerequisites, pin known-good traffic and document how to test the candidate through restricted access. Switch traffic as a separate controlled operation after readiness and authenticated acceptance. [Entra federation](https://learn.microsoft.com/en-us/entra/workload-id/workload-identity-federation-create-trust-user-assigned-managed-identity) · [GitHub environments](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments)

Both settings are application-scope changes: they create no revision and leave the serving replicas and the ingress rules as they are. Read back `Multiple` and one named entry at `100` with no `latestRevision` entry before any staging run.

```bash
az containerapp revision set-mode --subscription "$ETAYE_AZURE_SUBSCRIPTION" \
  --resource-group rg-etaye-demo --name ca-etaye-demo --mode multiple

az containerapp ingress traffic set --subscription "$ETAYE_AZURE_SUBSCRIPTION" \
  --resource-group rg-etaye-demo --name ca-etaye-demo \
  --revision-weight "$ETAYE_KNOWN_GOOD_REVISION=100"
```

## Smoke checks and the traffic switch of staging (story 11.5)

See the [strategy](cicd-deployment-strategy.md#smoke-checks-and-the-traffic-switch-story-115). The smoke runs inside the `stage` job; read `smoke-evidence.json` in `staging-delivery-evidence-<attempt>`: `runnerRule` shows the rule name and that it was added and removed (`removed: false` means the next run clears it first; check the ingress rules of the app and delete any `ci-runner-*` rule by hand if no run follows), and `checks` lists each check with its outcome. `authenticated` stays `skipped` until the credentials of the authenticated checks exist (D-82).

To let staging follow `main` by itself once the operator is satisfied with the smoke, set the variable (not a secret):

```bash
gh variable set STAGING_PROMOTE --env staging --repo Aymenchaghoub/etaye --body true
```

Remove it (`gh variable delete STAGING_PROMOTE --env staging`) to stop the traffic switch: every later release is then staged at weight 0, migrated and smoke-tested, and promoted by hand. To promote by hand, point 100 % of the traffic at the candidate revision (`az containerapp ingress traffic set`) and set the app tag `SourceSha` to its source.

## Automatic migration of the staging database (story 11.4)

The chain migrates the staging schema before it stages a revision (see the [strategy](cicd-deployment-strategy.md#migration-of-the-staging-database-story-114)). It needs two secrets in the GitHub environment `staging`. They are **set by the operator, never by an agent**: each value is a PostgreSQL URI with the direct hostname of the Neon branch, the dedicated database and full verification, for example `postgresql://ROLE:PASSWORD@HOST/etaye_demo_cloud?sslmode=verify-full`, kept in the operator's private store.

| Secret | Role | Used for |
| --- | --- | --- |
| `STAGING_DB_OWNER_URL` | `etaye_owner`, the schema owner | Flyway: `info`, `validate`, `migrate` |
| `STAGING_DB_ADMIN_URL` | the administrator of the dedicated synthetic database (`etaye_admin`) | the backup before the migration and the restore after a failure |

Set them with the GitHub CLI, which reads the value from the terminal and not from the command line:

```bash
gh secret set STAGING_DB_OWNER_URL --env staging --repo Aymenchaghoub/etaye
gh secret set STAGING_DB_ADMIN_URL --env staging --repo Aymenchaghoub/etaye
```

Before the first live run, confirm that the administrator can drop and recreate the schemas `public` and `etaye_demo`, create the extension `btree_gist` in `public` and create objects owned by `etaye_owner` (the restore needs all three; the local rehearsal ran with a superuser and Neon is not yet verified, D-81). The administrator must be a superuser or hold `BYPASSRLS`: the chain checks it before the dump and stops with `backup-role-insufficient` otherwise (a role under row-level security can dump a filtered table without an error). A restore replays the snapshot taken before the migration, so rows written after it (by the serving revision) are lost; the data is synthetic and the window is the length of one run. The automatic chain and `deploy-demo.yml` use different concurrency groups, so a manual migration must not be started while a delivery runs. **Rotation:** change the password of the role in Neon, then run `gh secret set` again for that secret; no workflow change is needed. **Revocation:** `gh secret delete NAME --env staging`; without the secrets the chain stops with `migration-secrets-missing` and changes nothing.

**Root certificates of the client.** The pinned PostgreSQL client image has no root certificates, so a connection checked with `sslrootcert=system` inside it fails with `certificate verify failed` (the first live verification, 2026-12-02). The runner's bundle (`/etc/ssl/certs/ca-certificates.crt`, or the file named by `ETAYE_CA_BUNDLE`) is mounted read-only into the container and named explicitly, and the preflight has a check for its presence; full verification and channel binding are unchanged. The local rehearsal covers it with a throwaway CA and a TLS server (scenario T).

**Privileges on Neon (found by the first complete verification, 2026-12-02).** The administrator must be able to act as the owner of the schemas and to create objects owned by `etaye_owner`, which the restore needs: in PostgreSQL 16 and later a role that is neither a superuser nor a member of the owner role cannot. Neon's administrator role is not a superuser, so the membership must be granted once, as the project owner role of the Neon console, in the SQL editor of the branch (a grant of privileges only, no password, no secret):

```sql
GRANT etaye_owner TO etaye_admin WITH INHERIT TRUE, SET TRUE;
```

The preflight prints the owners of the two schemas and the owner roles the administrator inherits (role names from a closed list), so a failing check says what is missing. The extension `btree_gist` is installed by the administrator inside the backed-up window of the migration, because V16 expects it and the Flyway owner cannot install one.

**Verify before enabling.** Run the manual workflow *Verify the staging database connections* (`verify-staging-database.yml`, environment `staging`, read-only, no input): `gh workflow run verify-staging-database.yml --repo Aymenchaghoub/etaye --ref main`. It checks, on the runner and with the two secrets, that both connections work with certificate verification and TLS, that the owner is `etaye_owner` and not a superuser, that both secrets address the same database, that the Flyway history is readable with no failed migration, that the administrator bypasses row-level security, can act as the schema owner and as `etaye_owner`, can create schemas and can dump the application schemas, and it prints the name of each check and never a value. The artifact `staging-database-verification-<attempt>` holds `preflight-evidence.json` (check names, pass or fail, the Flyway version). The same checks run again at the start of every live migration.

**Enable the live migration.** Set the environment variable (not a secret) once the verification passed: `gh variable set STAGING_MIGRATE --env staging --body true --repo Aymenchaghoub/etaye`. Remove it (`gh variable delete STAGING_MIGRATE --env staging`) to stop the automatic migration; the chain then stops at exit 3 with `migration-disabled` and changes nothing.

**Reading a run.** In `staging-delivery-evidence-<attempt>`, `migration-evidence.json` says what happened: `migrated` lists the versions before and after, the pending set and the size of the backup; `nothing-pending` took no backup; `restored` means a step failed after the migration and the backup brought the schema back to `restoredTo`, with the previous revision still holding the traffic; `restore-failed` is the case to act on: restore from the Neon history (six hours) before anything else; `migration-secrets-missing`, `migration-disabled` and `migration-not-additive` stopped the run before any change; `preflight-failed` lists the checks (names and pass or fail) and also changed nothing. A migration that is not additive is applied by hand with a signed receipt, as in the section on releases with database changes.

**V20 and V21 failure recovery.** If the delivery included V20 or V21, `restore-withheld` records the versions still present and the runner leaves Neon in place. Check Azure traffic and Flyway evidence independently. Use the previously rehearsed application rollback if a revision switch is needed. A database restore requires a separate operator decision.

**Local rehearsal** (Docker, throwaway containers, synthetic data): `bash tools/rehearse_staging_migration.sh`.

## Automatic staging delivery (story 11.3)

The workflow [`deliver-staging.yml`](../../.github/workflows/deliver-staging.yml) follows every useful merge to `main`; see the [strategy](cicd-deployment-strategy.md#automatic-delivery-to-staging-story-113) for what it does. Two one-time operations are needed before its first run; each is run by the operator, or by an agent with the operator's approval for that exact command.

1. **Environment `ghcr-staging`**, for the publication job, without a reviewer and limited to `main`. Create it before the first run: a job that names a missing environment makes GitHub create it with no branch rule.

   ```bash
   gh api -X PUT repos/Aymenchaghoub/etaye/environments/ghcr-staging --input - <<< \
     '{"prevent_self_review": false, "reviewers": [], "deployment_branch_policy": {"protected_branches": false, "custom_branch_policies": true}}'
   gh api -X POST repos/Aymenchaghoub/etaye/environments/ghcr-staging/deployment-branch-policies -f name=main -f type=branch
   ```

2. **Multiple revision mode with a pinned revision**, on the staging app, as in the commands of the previous section (`az containerapp revision set-mode`, then `az containerapp ingress traffic set`). The staging script refuses to run otherwise. Read back `Multiple` and one entry at `100` with a revision name and no `latestRevision` entry.

**Reading a run.** Open the run of the merge on the Actions page. A merge that delivers nothing shows only `scope`. Download `staging-delivery-evidence-<attempt>` (one artifact per attempt, so a retry keeps the evidence of the failed one): `outcome: staged` records the revision and its image digests, which equal the published manifest; `outcome: not-staged` with `reason: migration-receipt-required` is the stop at the migration gate, with nothing changed in Azure; `outcome: failed` carries the exit status, and the log of the step names the cause. After a staged run, test the candidate through its restricted revision URL and the browser suite; traffic stays on the pinned revision.

**Retry.** Re-run the failed jobs of the run: the comparison base is the latest run that ended in `success` or `failure`, so a failed run is never skipped silently. The staging input and the evidence are kept for seven days and the candidate archives for one: after that, re-run all the jobs of the run, which GitHub allows for thirty days after the first attempt; beyond that, the next merge that delivers builds the newest `main` anyway, and a release that must not wait is published through the manual `release.yml`. A release with database changes that the expand-only gate of story 11.4 refuses (additive ones are staged by the automatic chain) is staged by hand: publish it through the manual `release.yml` (the automatic publication run is not accepted by `deploy-demo.yml`, which requires a successful manual `release.yml` run), then run `deploy-demo.yml` with that run and a signed receipt.

### Stage a release with database changes

The protected `demo` environment accepts an operator-signed migration receipt for releases with changes under the database resource directory. Stage the exact source SHA and publication run. Keep the operator's signing key and the Neon credential outside GitHub. After the key enrollment is approved, set `DEMO_MIGRATION_PUBLIC_KEY` in the protected environment to the first two fields of its Ed25519 OpenSSH public key. Staging verifies the signature with that key and preserves the receipt's SHA-256 digest in the revision evidence.

1. Download and verify the published release. Confirm the serving revision, its source SHA and its traffic pin in Azure. Confirm the exact Neon demo database, Flyway history and intended migrations. Rehearse a fresh backup restore and upgrade on an isolated copy, preserving fixture generation and testing the old runtime against the upgraded schema. The protected Neon branch stays outside this procedure.
2. After approval for the live step, take or confirm a fresh recoverable backup and apply the schema migrations with the exact signed migrator as the schema owner. Inspect the pending list first, then run migrate and validate with `filesystem:/flyway/schema`. Use one migration process and preserve the old workload. The switch from V11 to the published `016d99a` schema applies V13 and V15. V14 is the local fixture loader. The live fixture retains its generation and existing rows.
3. Record the results after checking the serving version on the upgraded database. Sign a private `receipt.json` with these fields:

   | Field | Required value |
   | --- | --- |
   | `version`, `database` | `1`, `etaye_demo_cloud` |
   | `activeSha`, `activeRevision` | Exact source SHA and Azure revision still serving |
   | `candidateSha`, `migrator` | Exact candidate SHA and `.images.migrate.reference` from the signed manifest |
   | `schemaBefore`, `schemaAfter` | Arrays of version strings in numeric order, matching the successful managed Flyway histories and the respective release trees |
   | `backupRestored`, `flywayValidated`, `activeCompatible` | True after the documented checks pass |
   | `verifiedAt` | UTC UNIX timestamp in seconds. A receipt is valid for 24 hours. |

   ```sh
   ssh-keygen -Y sign -f "$ETAYE_MIGRATION_SIGNING_KEY" -n etaye-demo-migration receipt.json
   printf '%s.%s' "$(base64 -w0 receipt.json)" "$(base64 -w0 receipt.json.sig)" > receipt-input.txt
   gh workflow run deploy-demo.yml --ref main -f release_run="$ETAYE_RELEASE_RUN_ID" \
     -f source_sha="$ETAYE_RELEASE_SHA" -f stage=true -F migration_receipt=@receipt-input.txt
   ```

4. Review the protected `demo` job only after the receipt and capacity assessment match the approved operation. The workflow checks that the same traffic pin holds while waiting for the candidate. Follow the [exact candidate hostname procedure](cloud-demo-access.md#verify-an-unpromoted-revision) for the restricted browser campaign and record the deployment evidence. Traffic promotion remains a separate operator action. Releases without database changes take no receipt.

### Private cutover and rollback

On 2026-11-28 D6 moved the demo to `704d04f` and D7 promoted the signed HSTS release `5a71c40ec434cf36b0ab08cabac7471b1bb9ed4f`. The app tag `SourceSha` records that source. `ca-etaye-demo--review-ip-restricted-180152` receives 100% in Single mode and is the only active revision. Azure retains the one operator IP allow rule and redirects HTTP to HTTPS. Étaye application sign-in protects the clinical and portal journeys. The Neon demo uses V15 with synthetic fixture generation 1. D7 required no schema change. [Signed D7 images](https://github.com/Aymenchaghoub/etaye/actions/runs/46166845682) · [D7 staging](https://github.com/Aymenchaghoub/etaye/actions/runs/46173341663) · [Final independent probe](https://github.com/Aymenchaghoub/etaye/actions/runs/46173868184)

**Historical state of 2026-11-28 (superseded, see the note headed “Read on 2026-12-02” below).** The immediate rollback then was `ca-etaye-demo--review-ip-restricted-162140` from D6, source `704d04f9cab861493725517a35f7f8ae78a6b78c`, tested on V15; Azure no longer lists that revision (read 2026-12-02), so do not follow these steps for it. Read the revision list and ingress first. Switch to Multiple mode with the serving traffic pinned, reactivate the retained revision and wait for Azure to report it healthy. Assign 100% to it with `az containerapp ingress traffic set`. Verify the operator rule, direct sign-in, readiness, allowed reads and independent denial. Then update `SourceSha` to the verified rollback source and keep Multiple mode while the newer revision exists. A browser can retain the D7 HSTS policy for up to 300 seconds from its last HSTS response. Both releases serve HTTPS. [Signed D6 images](https://github.com/Aymenchaghoub/etaye/actions/runs/46151266640)

The Basic fallback is `ca-etaye-demo--git-8ea8b9826685` with the first-release digests recorded above. Its Basic challenge and sign-in passed on V15 before D6. If Azure prunes a retained revision, restage its immutable API and Cloud Web digests with the corresponding access profile. Check the current IP rule and rerun acceptance before changing traffic. On 2026-11-28 application rollback used V15; since 2026-12-02 the staging database is at V19 (see the note below). Database recovery follows the separate backup and restore procedure. **Read on 2026-12-02 (story 11.7).** The Basic fallback revision above is no longer listed by Azure (most likely pruned, [To verify]): the serving revision `ca-etaye-demo--review-ip-restricted-180152` (100 % of the traffic, `ip-restricted` profile) is the only revision that has served real traffic and the one current rollback target (the revisions of 2026-12-02 other than it are candidates at weight 0, never served), and the staging database is at V19 since the live migration of 2026-12-02. That serving revision was built before the migrations V16, V18 and V19; it keeps running on the V19 schema only because those migrations are additive (the expand-only gate of story 11.4 is a static proof, D-80), and a sign-in on it after the migration was not re-run (To verify). Candidates staged by the chain stay at weight 0 and are replaced by the next run.

## First acceptance, rollback and operation

Before first rollout, verify the approved audience, resources and costs, and record the exact source SHA and immutable image digests. Verify role restrictions and validated schema before adding traffic. Gate subsequent promotion on known-good compatibility, staging and approved traffic switching. Keep authenticated Playwright traffic within the approved ingress access rules.

- Capture DNS, certificate, HTTP redirection, frontend load, API routing, readiness, response headers and cookie attributes. Exercise sign-in, logout and CSRF, practice switching, patient search, record and measurement read, portal permissions, cross-practice denial, and reset denial with synthetic identities.
- Check restricted and error states, browser console, accessibility smoke, runtime and identity privilege boundaries and sanitized logs. Measure cold and warm response times, Neon wake time, replica count, CPU, memory and errors. Label confidence limits. The first campaign verified the restricted TLS route, secure cookies, CSRF, cross-practice denial, operator route denial and the clinical and portal journeys. A first timeline assertion timed out at five seconds during startup. Both the warm rerun and the rerun after Azure reported zero replicas passed. The first HTTPS challenge after scale-to-zero took 42.4 s. The next authenticated database-ready call took 115 ms, followed by eight readiness calls in 44–58 ms. The window reported a peak working set of about 317 MiB and peak Azure CPU metric of 21%. The bounded sequence did not separate Neon wake latency from the startup of the app and its network.
- Capture app and revision status plus short live system and container streams for startup incidents. Inspect subscription cost and Neon project usage when testing. Keep an approved operator path to stop the app if usage becomes abnormal and to restart the same verified revision. Avoid monitoring pings that keep the service awake.
- Roll application back to the previous known-good compatible revision by immutable digest or controlled revision activation. Verify readiness, security headers, synthetic access and tenant denials. Database migrations remain forward-only. When data recovery is independently approved, restore to an isolated target and verify before switching.
- Rotate the runtime and identity passwords independently and update their corresponding app secret references. Verify new connections and quarantine old local copies. Keep the schema owner and provisioning credentials outside the running API. Revoke continuous delivery by removing its federated credential and demo-scoped Azure assignments after approval.
- If Neon sleeps, check the direct endpoint, allow bounded retry after wake and review application and database startup logs. An unhealthy revision, an unavailable image digest, failed attestation verification or a quota error blocks promotion.

The global development authorization remains false.


### Inspect, pause and resume the demo

Use the Azure control plane for routine status so the checks do not send traffic to the app. Review a small, sanitized log sample only when diagnosing an incident.

```bash
az containerapp revision list --subscription "$ETAYE_AZURE_SUBSCRIPTION" \
  --resource-group rg-etaye-demo --name ca-etaye-demo \
  --query '[].{revision:name,health:properties.healthState,state:properties.runningState,replicas:properties.replicas}' -o table

az containerapp logs show --subscription "$ETAYE_AZURE_SUBSCRIPTION" \
  --resource-group rg-etaye-demo --name ca-etaye-demo --type system --tail 30
```

If activity exceeds the approved envelope, first confirm that `demo-operator` and `operator-university` are the only permanent ingress allow rules. Replace their addresses with distinct reserved documentation addresses (`192.0.2.1/32` and `192.0.2.2/32`) to pause external traffic while preserving the HTTPS and visitor authentication configuration (and keeping distinct `/32` rules so `tools/staging_ingress.py` still finds two distinct entries). Azure then has room to scale the app to zero. Set `ETAYE_APPROVED_HOME_IPV4` and `ETAYE_APPROVED_UNIVERSITY_IPV4` from the operator's authorized addresses and apply the resume commands. Keep the ingress rule list and audit evidence private.

```bash
az containerapp ingress access-restriction set --subscription "$ETAYE_AZURE_SUBSCRIPTION" \
  --resource-group rg-etaye-demo --name ca-etaye-demo \
  --rule-name demo-operator --action Allow --ip-address 192.0.2.1/32 --output none

az containerapp ingress access-restriction set --subscription "$ETAYE_AZURE_SUBSCRIPTION" \
  --resource-group rg-etaye-demo --name ca-etaye-demo \
  --rule-name operator-university --action Allow --ip-address 192.0.2.2/32 --output none

az containerapp ingress access-restriction set --subscription "$ETAYE_AZURE_SUBSCRIPTION" \
  --resource-group rg-etaye-demo --name ca-etaye-demo \
  --rule-name demo-operator --action Allow --ip-address "$ETAYE_APPROVED_HOME_IPV4/32" --output none

az containerapp ingress access-restriction set --subscription "$ETAYE_AZURE_SUBSCRIPTION" \
  --resource-group rg-etaye-demo --name ca-etaye-demo \
  --rule-name operator-university --action Allow --ip-address "$ETAYE_APPROVED_UNIVERSITY_IPV4/32" --output none
```

After resumption, verify the expected serving revision, the approved ingress rules and signed-in synthetic readiness over HTTPS. In `basic` mode, expect a visitor challenge before Étaye sign-in. In `ip-restricted` mode, expect direct access to Étaye sign-in from the operator network and denial from an independent network. Use the signed initial release as the first known-good digest pair. For a future Multiple revision deployment, restore the reviewed known-good traffic pin when a candidate fails. Treat database recovery separately and validate a restore in an isolated synthetic target before considering a switch.

To revoke deployment access, remove the one `Etaye Demo Revision Publisher` role assignment at the `ca-etaye-demo` resource and, if needed, remove the exact `github-demo` federated credential after recording the rollback decision. This identity serves workflow access to Azure only. Runtime database secrets and the public registry images have independent access paths.

## Authenticated smoke and rollback drill (story 11.9)

What the operator does, in this order; every value is typed by him, never by an agent, and none is written in a document. Details of the checks: the [strategy](cicd-deployment-strategy.md#authenticated-smoke-and-rollback-drill-story-119).

1. **First delivery after the merge, names unset.** The smoke records `authenticated: skipped`; the traffic does not move. Read `smoke-evidence.json` in the artifact `staging-delivery-evidence-<attempt>`.
2. **Set the synthetic account.** Choose an existing synthetic **practitioner of practice A only** (the fixture's `PRA-A`, with `CLINICAL_READ`, for example Dr Nora Lefebvre) whose password you know: the smoke reads the record `R-A-001` of practice A and expects the records of practice B to be refused as not found, so an administration-only account (403 on the read), a patient account, or the practitioner of both practices (the foreign record is readable) fails the smoke by design. In the environment `staging` set the variable `STAGING_SMOKE_USER` (the identifier) and the secret `STAGING_SMOKE_PASSWORD` (`gh secret set STAGING_SMOKE_PASSWORD --env staging`, which prompts for the value). Both or neither. The password is rotated as described in [secrets-rotation.md](secrets-rotation.md#staging_smoke_password).
3. **Run the delivery again** (a push to `main` that changes a delivery-relevant path, since a push with no such change stops after the scope job and produces no smoke evidence, or a manual dispatch without the drill). The smoke gives the candidate the label, signs in, reads, is refused the other practice, removes the label. Read `authenticated: passed` and the five check names; verify with a read-only `az containerapp show` that the ingress holds only the two permanent operator rules and no label or runner rule remains. **To verify live at this first run:** the label hostname and that the address rules apply to it.
4. **The drill, once, with your agreement.** Leave `STAGING_PROMOTE` unset and dispatch the delivery workflow manually with `rollback_drill` ticked, after the preflight fix is on protected `main`. The candidate's signed migrator must report no pending migrations and successfully validate the live schema before the workflow changes Azure. The existing expand-only check still applies to migration files that differ from the serving release. The traffic goes to the candidate and comes back; the run ends red on purpose (exit status 4, outcome `drilled`). Read `demo-revision-evidence.json`: `mode: rollback-drill`, `switchVerified: true`, the previous revision at 100 % and the previous `SourceSha`. A drill that cannot restore the traffic is a real failure: the serving revision can be put back by hand from the revision list (`az containerapp ingress traffic set`), and the `SourceSha` tag must be put back to the source of that revision too (the switch wrote the candidate's); verify with a read-only `az containerapp show` that both the 100 % revision and `SourceSha` match the previous serving revision.
   See [the first authenticated smoke and the drill preflight evidence](../implementation-artifacts/story-11-9-live-evidence-2026-12-03.md).
5. **After a verified drill** (outcome `drilled` and `switchVerified: true` in the evidence; the run is red by design) you may set `STAGING_PROMOTE` to `true` yourself: the next automatic run promotes a smoke-tested candidate. Unset it at any time to stop promotions. The retirement plan below unlocks only with these records.

## Staging domain and renewal (story 11.8)

Use the [staging domain operator runbook](staging-domain-runbook.md) for the read-only plan, DNS-01 rehearsal, certificate binding, rollback and renewal. The completed [rollback drill](../implementation-artifacts/story-11-9-live-evidence-2026-12-03.md#live-rollback-drill) is the prerequisite evidence for preparing the domain.

## Non-additive migrations and delivery lock (Option 2, UD-143)

When a release introduces non-additive DDL (`DROP`, `RENAME`, type change, `SET NOT NULL`, privilege changes), `deliver-staging.yml` stops at `tools/check_expand_only.py` (`exit 3`, `migration-not-additive`) and never bypasses it. Use [`.github/workflows/stage-staging-non-additive.yml`](../../.github/workflows/stage-staging-non-additive.yml) under the dual delivery lock (`STAGING_DELIVERY_LOCK` + Azure `tags.DeliveryLock`), which blocks automatic push deliveries, manual dispatches, `rollback_drill`, zero-DB-diff promotions (`STAGING_PROMOTE=true`), and historical `deploy-demo.yml` (`stage=true`), and fails closed on any ambiguous lock state:

1. **Acquire & verify lock before touching Neon or Azure:**
   ```bash
   bash tools/staging_delivery_lock.sh acquire
   bash tools/staging_delivery_lock.sh status
   ```
   `acquire` sets GitHub `staging` variable `STAGING_DELIVERY_LOCK=true` and Azure `ca-etaye-demo` `tags.DeliveryLock=true`, then verifies zero active runs (`in_progress`, `queued`, `waiting`, `requested`, `pending`) across `deliver-staging.yml`, `verify-staging-database.yml`, `stage-staging-non-additive.yml`, and `deploy-demo.yml`. If any run was already in flight, wait until it completes and re-run `status` before executing manual DDL. `stage_azure_demo.sh` also re-reads `tags.DeliveryLock`, `Tags.SourceSha`, and the `100 %` traffic pin immediately before template patching and before traffic switching.
2. **Execute backup, isolated compatibility test, and Neon DDL outside GitHub Actions:**
   - Take a `pg_dump --format=custom` backup via `STAGING_DB_ADMIN_URL`, verify with `pg_restore --list`, and confirm Neon's 6-hour branch restore history.
   - Rehearse restore + DDL + compatibility on an isolated PostgreSQL copy first (`n-1-compatible` with `activeCompatible: true`, or `maintenance-window` with `activeCompatible: false` when DDL intentionally breaks the currently serving revision).
   - Apply the manual DDL + `flyway validate` against Neon staging (`etaye_demo_cloud`) only under explicit authorization.
3. **Sign the Ed25519 v2 receipt offline:** Sign `receipt.json` (namespace `etaye-staging-migration`, `version: 2`, `environment: "staging"`, `app: "ca-etaye-demo"`, `database: "etaye_demo_cloud"`, `candidateSha != activeSha`, `activeRevision`, exact `images.{api,web,migrate}`, exact `schemaBefore`/`schemaAfter`, `backupRestored: true`, `flywayValidated: true`, `compatibilityMode`/`activeCompatible`, unique `receiptNonce`, `verifiedAt` TTL `<= 14400` s) with offline `receipt-signing-key` (`ssh-keygen -Y sign -n etaye-staging-migration`). Never print secrets or raw credentials.
4. **Dispatch Option 2:** Run `stage-staging-non-additive.yml` on protected `main` (`release_run`, `source_sha`, `migration_receipt`, and `promote=false` first or `promote=true` only with passing `STAGING_SMOKE_USER`/`STAGING_SMOKE_PASSWORD` authenticated smoke). Only `stage-staging-non-additive.yml` (`ETAYE_MIGRATION_GATE=receipt-v2` + verified v2 receipt + lock active) may execute while the lock is held.
5. **Release lock or recover:**
   - **On success:** After confirming `https://staging.etaye.app` health, release the dual lock (`bash tools/staging_delivery_lock.sh release`) and confirm `UNLOCKED` + `0` active runs.
   - **Rollback vs database restore:** If `compatibilityMode == "n-1-compatible"` and smoke/post-switch fails, switch traffic + `SourceSha` back to `activeRevision` (`az containerapp ingress traffic set`). If incompatible DDL has already executed on Neon (`maintenance-window`), switching containers back **cannot** repair the schema: keep/restore `activeRevision` AND restore Neon to `schemaBefore` from the verified `pg_dump` backup / Neon history before releasing the lock.

## Retirement plan of the demonstration path (story 11.7)

Nothing below is done by story 11.7: each step waits for the proof it names and for Aymen's explicit confirmation of its exact scope (UD-126, AT-052-B). The order matters, because each step removes a way back.

| Step | What is removed | Proof it waits for | Rollback if it goes wrong | Confirmation |
| --- | --- | --- | --- | --- |
| 1 | **Done (`2026-12-04`, UD-141):** story 11.6's read-only live assertion runs independently of `deploy-demo.yml` via `verify-staging-identity.yml` (`tools/verify_staging_identity.sh` + `tools/staging_ingress.py --assert-app`, in the `staging` environment); legacy `stage=false` in `deploy-demo.yml` stays intact until step 4 | Live OIDC run [`47230113664`](https://github.com/Aymenchaghoub/etaye/actions/runs/47230113664) on `main` (`134d82b`) passed all 6 `staging` assertions plus `no_environment` refusal (`AADSTS700213`); local unit/fixture suite (`677` tests) proved simulated negative drift failures without altering Azure identities or rules | Remove the new check from `verify_staging_identity.sh`; `deploy-demo.yml` still exists | Merged in #168; verified live |
| 2 | The authenticated smoke and `STAGING_PROMOTE` (not a removal: the condition of the next steps; built by story 11.9) | D-82: smoke account set by the operator; one run with `authenticated: passed`; one deliberate rollback drill that restored the traffic and the tag; both runs recorded | Unset `STAGING_PROMOTE`; the traffic stays where it is | The operator sets the credentials and the variable himself |
| 3 | **Done (`2026-12-04`, UD-142):** The `basic` access profile and the `visitor-auth` secret from `app.bicep`, `configure_cloud_edge.sh`, `cloud.conf`, `secrets-manifest.json`, guard rails (`Multiple` mode enforced), live template/revisions, and Azure secrets (see [step 3 HTML validation](../design/reviews/2026-12-04-d84-step3-basic-retirement-review.html)) | Merged [PR #170](https://github.com/Aymenchaghoub/etaye/pull/170) (`56265c7`); pre-merge distinct volume-free N-1 (`ca-etaye-demo--git-134d82b3a792-novolume-1`) & post-merge delivery run [`47312160632`](https://github.com/Aymenchaghoub/etaye/actions/runs/47312160632) (`ca-etaye-demo--git-56265c711506-47312160632-1`, 100%, 11/11 authenticated smoke); live `N -> N-1 -> N` rollback drill verified on `staging.etaye.app`; 15 `visitor-auth`-mounting legacy revisions deactivated leaving only N and N-1 active without volumes/mounts; secret `visitor-auth` removed (`db-identity` and `db-runtime` remain); live identity assertion [`47315210274`](https://github.com/Aymenchaghoub/etaye/actions/runs/47315210274) passed | Restore the template from Git and stage a candidate; the secret is recreated from the operator's private store | Merged in #170; verified live |
| 4 | `deploy-demo.yml`, the signed migration receipt path and its policy rules | Step 1 proven; Option 2 (`stage-staging-non-additive.yml`, `STAGING_DELIVERY_LOCK`, v2 receipt, isolated PG rehearsal) implemented (`UD-143`) with tag-preservation fix (`PR #173`), non-destructive live refusal/concurrency controls proven (`47336827274`, `47338308410`, `47338836484`, `47338577181`, `47339149584`), and **Option P1 decided (`UD-144`, 2026-12-04)** deferring the mandatory positive live Option 2 proof to the first genuine non-additive product migration `> V19` (zero artificial `V20`/`V21` migration on `main`). **Status: `D-84.4` remains open** until that live positive proof and explicit Step 4 authorization.<br>**Exceptional retention & interference protection for `deploy-demo.yml`:** (1) manual `workflow_dispatch` only, guarded by protected `main`; (2) `azure` job requires Aymen's explicit manual reviewer approval on GitHub environment `demo` (`required_reviewers`, proven in environment inspection); (3) when `stage=true`, `tools/stage_azure_demo.sh` reads Azure `tags.DeliveryLock` (`check_azure_lock`, line 187) before any template/revision mutation and refuses with `exit 3` (`delivery-locked`) whenever `DeliveryLock=true` (**note:** this Azure lock block is proven by unit fixture tests in `tools/test_stage_azure_demo.py` lines 703–709 and code inspection, whereas live `deploy-demo.yml` execution requires manual `demo` reviewer approval and must never be approved during a migration lock window; `tools/staging_delivery_lock.sh` also refuses `acquire`/`release` if any `deploy-demo.yml` run is active or waiting). | Restore the workflow from Git | Yes (separate Step 4 authorization after positive live Option 2 proof) |
| 5 | The GitHub environment `demo` (its variables) and its Azure federated credential and role assignments | Steps 3 and 4 merged, with `deploy-demo.yml` actually removed by step 4 (if step 4 kept it, this step keeps the `demo` environment, its federated credential and its role assignments, which that workflow uses, and removes nothing); the identity policy no longer needs the demo identity as the contrast case (`identity_workflow_policy.py`, `verify-staging-identity.yml`) | Recreate the environment and the credential from this runbook (the environment holds variables only; it holds no secret) | Yes: names each Azure assignment |

A step that would remove the last rollback path, or that rests on a claim that was not proven live, waits. Production is untouched by every step.
