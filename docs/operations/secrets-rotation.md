# Secret rotation

Written rotation for every secret of the delivery chain and of the staging application (ADR-017 E1, story 11.6, FR-021). The names, places and users of the secrets are listed in [`infra/azure/secrets-manifest.json`](../../infra/azure/secrets-manifest.json); `tools/check_secret_manifest.py` fails the documentation check when a secret has no section below. This file holds names and procedures only: a value never appears here, in a workflow log or in a pull request, because the repository is public.

**Rules for every rotation.** The operator creates the new value and sets it himself (`gh secret set NAME --env <environment>` reads the value from a prompt or a file descriptor, never from the command line); an agent never enters, reads or prints a secret value. Rotate when a value may have leaked, when a person who knew it leaves, and at the cadence of each section. After a rotation, revoke the previous value at its source, run the read-only [verification workflow](cloud-demo-runbook.md) when the section names it, and record the date and the run, not the value, in the implementation record. There is no long-lived Azure secret: the Azure sign-in of the workflows is an OIDC federated credential (see the revocation paragraph of the runbook), so no rotation applies to it.

## SONAR_TOKEN

- **What:** the repository secret read by `sonarqube.yml` to publish the analysis. **Cadence:** every 90 days or on leak.
- **Rotate:** generate a new personal token in SonarQube Cloud for an account with `Execute Analysis` on the project, run `gh secret set SONAR_TOKEN`, rerun the `SonarQube Cloud` workflow on a trusted branch, then revoke the previous token in SonarQube Cloud. The detailed steps are in [section 6 of the SonarQube record](sonarqube-cloud.md).
- **Impact while rotating:** the analysis check fails until the new token is set; nothing in staging changes.

## STAGING_DB_OWNER_URL

- **What:** the environment secret `staging` holding the connection string of the schema owner `etaye_owner` on the staging database, used for the Flyway migration and the restore. **Cadence:** every 90 days or on leak.
- **Rotate:** change the password of the role in the database provider, build the connection string (direct endpoint, `sslmode=verify-full`, no pooling), run `gh secret set STAGING_DB_OWNER_URL --env staging`, then run `verify-staging-database.yml` (read-only preflight) and read `preflight-evidence.json`: every check must pass.
- **Impact while rotating:** the delivery chain stops with `migration-secrets-missing` or a failed preflight and changes nothing. Revocation: `gh secret delete STAGING_DB_OWNER_URL --env staging`.

## STAGING_DB_ADMIN_URL

- **What:** the environment secret `staging` holding the connection string of the administrator role (`etaye_admin`) used for the backup, the extension check and the restore. **Cadence:** every 90 days or on leak.
- **Rotate:** as for the owner string, with the administrator role. The role must stay a member of `etaye_owner` and hold the privileges listed in the [migration section of the runbook](cloud-demo-runbook.md); the preflight verifies both.
- **Impact while rotating:** as for the owner string.

## STAGING_SMOKE_PASSWORD

- **What:** the environment secret `staging` holding the password of a synthetic practitioner of practice A (`PRA-A`, with `CLINICAL_READ`) used by the authenticated smoke (story 11.9, UD-128 M1), read only by the stage step as `ETAYE_SMOKE_PASSWORD`; its identifier is the variable `STAGING_SMOKE_USER`. Both are set by the operator; an agent never enters or reads them. Set both or neither: a half-configured account fails the smoke. **Cadence:** every 90 days, or on leak, or when the account's password changes for any reason.
- **Rotate:** change the password of the synthetic account in the staging database with the procedure that set it, then run `gh secret set STAGING_SMOKE_PASSWORD --env staging` yourself, then run a manual dispatch of the delivery workflow without the drill and read `smoke-evidence.json` in the artifact: `authenticated` must be `passed`. This dispatch is not a read-only check while `STAGING_PROMOTE` is `true` (a passing smoke then moves the staging traffic to the candidate): check the variable first, unset it before the dispatch if it is on, and set it back only after reading the evidence.
- **Impact while rotating:** the smoke fails on the sign-in (the candidate keeps no traffic) until both sides agree. Revocation: `gh secret delete STAGING_SMOKE_PASSWORD --env staging` and the variable; the smoke then records `authenticated: skipped` and the promotion must stay off.

## db-runtime

- **What:** the Container App secret `db-runtime`, read by the API as `SPRING_DATASOURCE_PASSWORD` (the runtime role, subject to row-level security). **Cadence:** every 90 days or on leak.
- **Rotate:** change the password of the runtime role in the database provider, then update the Container App secret (a new revision reads it: Azure applies a secret change to new revisions only), activate a candidate revision through the delivery chain or `deploy-demo.yml`, check readiness and one synthetic read, then retire the old revision. Keep the previous password valid until the new revision is serving, then discard it. Rotate the runtime and the identity passwords independently.
- **Impact while rotating:** none for the serving revision as long as the previous password remains valid until the switch.

## db-identity

- **What:** the Container App secret `db-identity`, read by the API as `ETAYE_IDENTITY_PASSWORD` (the identity role). **Cadence:** every 90 days or on leak.
- **Rotate:** as for `db-runtime`, with the identity role. A missing or empty value must stop the application at startup rather than fall back to a default (guard rail of story 11.6, test `DataSourceConfigSecretTest`).
- **Impact while rotating:** as for `db-runtime`.

## receipt-signing-key

- **What:** the offline Ed25519 private key on the operator's workstation used to sign non-additive migration receipts (`DEMO_MIGRATION_PUBLIC_KEY` in `demo` under namespace `etaye-demo-migration` until D-84 step 4, and `STAGING_MIGRATION_PUBLIC_KEY` in `staging` under namespace `etaye-staging-migration` for Option 2 `stage-staging-non-additive.yml`).
- **Rotate:** create a new Ed25519 key pair with `ssh-keygen -t ed25519`, update `STAGING_MIGRATION_PUBLIC_KEY` in `staging` (and `DEMO_MIGRATION_PUBLIC_KEY` in `demo` while active), sign the next receipt with the new private key, and securely delete the old private key. A receipt signed with the old key is refused immediately after the variable changes.
- **Impact while rotating:** any in-flight receipt must be signed again (Option 2 v2 receipts expire after 4 hours / 14 400 s and carry a `receiptNonce` logged in evidence while post-promotion replay is blocked by `candidateSha != activeSha` and live `Tags.SourceSha` checks; legacy v1 `demo` receipts expire after 24 hours).
