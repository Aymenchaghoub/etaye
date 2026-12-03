# D-84 Step 3 preparation — Retirement of `basic` access profile and `visitor-auth` secret

Prepared: 2026-12-03 (`main` at `45e2415`, under [UD-139](../planning-artifacts/decisions-assumptions.md#pr-167-merge-d-84-step-1-and-non-additive-migration-study--2026-12-03)). **Status: read-only preparation only — no secret, template, or Azure resource has been modified.**

## 1. Current live Azure state (verified 2026-12-03)

- **Container App secrets (`az containerapp secret list -g rg-etaye-demo -n ca-etaye-demo`):** `db-identity`, `db-runtime`, `visitor-auth`.
- **Revisions (`az containerapp revision list --all`):** 16 revisions exist:
  - 15 revisions from `ca-etaye-demo--review-ip-restricted-162140` (`2026-11-28T16:21:48Z`) through the currently serving `ca-etaye-demo--git-2dfcf8ddb86e-47094563841-1` (`active: true`, `traffic: 100`, `2026-12-03T11:28:08Z`) run `ETAYE_EDGE_AUTH_MODE=ip-restricted`. All 13 currently active revisions use `ip-restricted`.
  - Only `ca-etaye-demo--review-basic-161959` (`2026-11-28T16:20:06Z`, `active: false`, `traffic: 0`) used `basic`; no active or rollback revision serves `basic`.
- **Live template and rollback-revision hazard:** Live `az containerapp revision list --all` confirms that **all 13 currently active `ip-restricted` revisions** (`ca-etaye-demo--review-ip-restricted-180152` through `ca-etaye-demo--git-2dfcf8ddb86e-47094563841-1`) as well as the live app template still declare `volumes: ["visitor-auth"]` and `web.volumeMounts: ["visitor-auth"]` (mounted at `/run/etaye-secrets`), because `tools/stage_azure_demo.sh` copies `.properties.template` from the live app. Deleting `visitor-auth` in Azure while **any** active rollback revision still references `visitor-auth` risks breaking cold-starts/scaling of that revision and subsequent staged candidates.
- **HTML decision review page:** [2026-12-04-d84-step3-basic-retirement-review.html](../design/reviews/2026-12-04-d84-step3-basic-retirement-review.html).

## 2. Exact repository references and dependencies

| File | Current `basic` / `visitor-auth` references | Planned Step 3 change |
|---|---|---|
| `infra/azure/app.bicep` | `param visitorHash string` (L45), `@allowed(['basic', 'ip-restricted']) param edgeAuthMode string = 'basic'` (L48–52), secret `visitor-auth` (L98), volume `visitor-auth` (L132–140), `volumeMounts` `/run/etaye-secrets` (L146–148), `ETAYE_EDGE_AUTH_MODE` env (L152) | Remove `visitorHash`, `visitor-auth` secret, `volumes`, `volumeMounts`; lock `edgeAuthMode` to `@allowed(['ip-restricted'])` defaulting to `'ip-restricted'` |
| `infra/azure/secrets-manifest.json` | `containerApp.secrets` entry `visitor-auth` (`mountedAs: "/run/etaye-secrets"`, L46) | Remove `visitor-auth` entry |
| `docs/operations/secrets-rotation.md` | `## visitor-auth` section (L43–45) | Remove or archive `## visitor-auth` section (must stay in sync with `check_secret_manifest.py`) |
| `tools/configure_cloud_edge.sh` | `basic)` branch requiring `/run/etaye-secrets/visitors` (L46–55) | Reject `basic` / accept only `ip-restricted` (keep `notice.html` synthetic-data notice intact — it is independent of Basic auth) |
| `tools/check_infra_guard_rails.py` & `tools/test_check_infra_guard_rails.py` | `APPROVED_PROFILES = {"basic", "ip-restricted"}` (L17); parameter and template tests mutating `'basic'` | Narrow `APPROVED_PROFILES` to `{"ip-restricted"}` and update mutation fixtures |
| `tools/test_check_secret_manifest.py` | Mutations targeting `{ name: 'visitor-auth', value: visitorHash }` (L73–158) | Retarget secret-manifest drift tests to `db-runtime` / `db-identity` |
| `tools/run_cloud_proxy_checks.sh` | Starts `basic` container with `/run/etaye-secrets/visitors` before `ip-restricted` (L143–157, L169) | Update proxy smoke script to verify `ip-restricted` and reject `basic` / unknown modes |
| `docs/operations/cloud-demo-access.md` & `docs/operations/configuration-reference.md` | References to `basic` fallback and `visitor-auth` | Update to reflect retired `basic` fallback while preserving historical notes |

## 3. Safe execution sequence (requires explicit Aymen approval before start)

Step 3 must run **only after** Step 1 of `D-84` is merged and proven live on `main`:

1. **PR (repository code, guard rails, and tests):** Remove `basic` and `visitor-auth` from `app.bicep`, `configure_cloud_edge.sh`, `secrets-manifest.json`, `secrets-rotation.md`, `check_infra_guard_rails.py`, `run_cloud_proxy_checks.sh`, and unit tests. Verify `run_bicep_check.sh`, `API verify`, `Web verify`, `Package verify`, and `Planning package checks` pass.
2. **Live Azure template update (do NOT apply `app.bicep` blindly):** Because `app.bicep` sets `activeRevisionsMode: 'Single'`, applying `app.bicep` directly would conflict with live `Multiple` mode. Instead, patch `ca-etaye-demo` via a verified `az rest --method patch` template update (keeping `Multiple` mode, `100%` weight on the serving revision, `SourceSha`, `staging.etaye.app`, `ETAYE_EDGE_AUTH_MODE=ip-restricted`, and both permanent `/32` operator rules) that drops `template.volumes` (`visitor-auth`) and `web.volumeMounts`, smoke-test the candidate, and switch 100% traffic to the volume-free revision.
3. **Ensure all remaining active rollback revisions are volume-free before deleting the secret:** Verify at least one clean volume-free `ip-restricted` revision serves 100% (ideally a second clean automatic delivery too for N-1 rollback continuity), then deactivate (`az containerapp revision deactivate`) every older active revision at 0% that still declares `volumes: ["visitor-auth"]` / `volumeMounts: ["visitor-auth"]`. Confirm `az containerapp revision list` returns zero active revisions referencing `visitor-auth`.
4. **Remove the secret in Azure (`visitor-auth`):** Run `az containerapp secret remove -g rg-etaye-demo -n ca-etaye-demo --secret-names visitor-auth`.
5. **Post-removal verification:** Read back `az containerapp secret list` (`db-identity` and `db-runtime` only), verify `tools/staging_ingress.py --assert-app`, run `verify-staging-identity.yml` + one clean `deliver-staging.yml` delivery (`STAGING_PROMOTE=true`), and verify `https://staging.etaye.app` + authenticated smoke pass.

## 4. Rollback if Step 3 fails

- **Before secret deletion:** Switch 100% traffic and `SourceSha` back to the previous `ip-restricted` active revision (`az containerapp ingress traffic set`).
- **After secret deletion:** Restore `app.bicep` / `configure_cloud_edge.sh` from Git and recreate `visitor-auth` in Azure from Aymen's private password-hash store if `basic` ever needed to return.

## 5. Explicit approval checklist required from Aymen before running Step 3

- Confirm Step 1 has passed live OIDC on `main`.
- Explicitly authorize removing the Container App secret `visitor-auth` in `rg-etaye-demo / ca-etaye-demo` and retiring the `basic` access profile in `infra/azure/app.bicep`, `tools/configure_cloud_edge.sh`, `infra/azure/secrets-manifest.json`, and `docs/operations/secrets-rotation.md`.
- Note: `STAGING_PROMOTE`, `staging.etaye.app`, certificate `etaye-staging-20261203`, both permanent operator `/32` rules (`demo-operator`, `operator-university`), `deploy-demo.yml`, and the `demo` GitHub environment remain untouched by Step 3.
