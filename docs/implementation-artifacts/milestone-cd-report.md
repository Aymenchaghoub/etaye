# Milestone report — Continuous delivery (epic 11), state at 2026-12-02

Written by story 11.7 (UD-126). Facts only: identifiers come from Git and from the workflow runs; no figure appears that was not taken. **Status: not closed** (updated 2026-12-03 below; the milestone closes when the retirement plan of the [runbook](../operations/cloud-demo-runbook.md#retirement-plan-of-the-demonstration-path-story-117) is done).

## What each story delivered

| Story | Delivered | Merged / state | Live evidence |
| --- | --- | --- | --- |
| 11.1 | Environments, secrets and configuration reference (ADR-016 to ADR-018) | merged, #133 | none (documents and templates) |
| 11.2 | The `staging` environment, its federated credential and minimal role | merged, #137 | identity verification workflow |
| 11.3 | Automatic release-to-staging chain, no traffic | merged, #141 | run `46917083302`: candidate staged, digests equal the manifest, traffic unchanged |
| 11.4 | Migration of the staging database with a backup, expand-only gate, restore | merged, #144 and live-run fixes | run `46905958467`: V15 to V19 applied; verification runs `46905971155`, `46909945421` |
| 11.5 | Smoke checks and gated traffic switch with rollback | merged, #147 and live-run fixes (#159, #160) | run `46917083302`: smoke passed, runner rule added and removed |
| 11.6 | Secret manifest and drift check, written rotation, infrastructure and log guard rails, scanner self-test, fail-fast on a blank database secret | merged 2026-12-02 (#161, squash `b00968f`) | none yet |
| 11.7 | Strategy and runbook updates, this report, the retirement plan | merged (#162) | see 2026-12-03 update below |
| 11.8 | Restricted custom domain `staging.etaye.app`, Let's Encrypt certificate and dual permanent operator IP allowlist (`demo-operator`, `operator-university`) | merged 2026-12-03 (#166, squash `2dfcf8d`) | run `47091990280` (staged), live HTTPS switch on `ca-etaye-demo--domain-202612031002` and authenticated operator smoke |
| 11.9 | Authenticated candidate smoke checks (`candidate` label) and live rollback drill guard | merged 2026-12-03 (#163, Flyway fix #165, squash `1001907`) | run `47057336871` (authenticated smoke) and run `47069434799` (authorized live rollback drill, `drilled` exit 4) |

## Update at 2026-12-03 — First automatic promotion and current state

Under [UD-138](../planning-artifacts/decisions-assumptions.md#staging-automatic-promotion-authorization--2026-12-03), pre-checks passed on post-merge run [`47091990280`](https://github.com/Aymenchaghoub/etaye/actions/runs/47091990280) (`staged-no-traffic`, 11/11 smoke checks including authenticated cross-practice denial, `nothing-pending` V1..V19, dual permanent operator `/32` rules intact, zero residual CI rules, `staging.etaye.app` `SniEnabled` with certificate `etaye-staging-20261203`), `STAGING_PROMOTE=true` was enabled in GitHub environment `staging`, and the first controlled automatic promotion ran via `workflow_dispatch` on `main` (`2dfcf8ddb86ea0e3870aa23c9933f846ef7d252b`) in run [`47094563841`](https://github.com/Aymenchaghoub/etaye/actions/runs/47094563841) (5/5 jobs `success`):

- **Automatic traffic switch:** revision `ca-etaye-demo--git-2dfcf8ddb86e-47094563841-1` promoted automatically to 100% weight with `SourceSha: 2dfcf8ddb86ea0e3870aa23c9933f846ef7d252b`.
- **Digest integrity:** Azure Container Apps read-back matches `published-manifest.json` (`ghcr.io/aymenchaghoub/etaye-web@sha256:f19ab49f9c325137c1b7a1383790286fb44edabe2fe419d9c049597878582043` and `ghcr.io/aymenchaghoub/etaye-api@sha256:218fc9fc0a9a0b04b950a19b198cc308c87caabb71ec67dc3226290727c5f8ba`).
- **Smoke and migrations:** `smoke-evidence.json` records `mode: "passed"` with temporary rule `ci-runner-47094563841-1` added and removed, `candidate` label added and removed, `operatorRulesPreserved: true`, and all eleven checks passed including the five authenticated checks (`csrf-token-issued`, `sign-in-succeeds`, `reads-own-practice-record`, `refuses-foreign-record-on-own-route`, `refuses-foreign-record-on-foreign-route`). `migration-evidence.json` records `nothing-pending` across V1..V19.
- **Live Azure and HTTPS state:** `tools/staging_ingress.py` reported `FINAL_INGRESS_GUARD_PASS` (only `demo-operator` and `operator-university`, zero `ci-runner-*`, zero `candidate` label, `allowInsecure: false`), certificate `etaye-staging-20261203` remains `Succeeded` (expires `2027-03-03T08:33:40`), and allowed-network probes against `https://staging.etaye.app` confirmed HTTP-to-HTTPS `301`, HTTP `200` on `/` and `/connexion`, Chromium DOM rendering, security headers, CSRF `200` + `__Host-etaye-session` (`Secure; HttpOnly; SameSite=Lax`), foreign origin `403`, and unauthenticated API `401` (`application/problem+json;charset=UTF-8`).
- **D-84 Step 1 proven live (`2026-12-04`, UD-141):** [PR #168](https://github.com/Aymenchaghoub/etaye/pull/168) (`134d82b`) decoupled story 11.6's read-only app and ingress guard-rail assertion (`tools/staging_ingress.py --assert-app` + `tools/verify_staging_identity.sh`) into `.github/workflows/verify-staging-identity.yml`. Live OIDC run [`47230113664`](https://github.com/Aymenchaghoub/etaye/actions/runs/47230113664) on `main` (`134d82b`) passed both `Federate as the staging identity` (all 6 `PASS` assertions: `demo` refused `AADSTS700213`, `staging` signed in, exact approved RBAC actions, app read, resource group `AuthorizationFailed`, and 11.6 guard rails `PASS`) and `Refuse a job without an environment` (`AADSTS700213`). Negative drift proofs ran via unit/fixture simulation (`677` tests). [Step 3 HTML validation](../design/reviews/2026-12-04-d84-step3-basic-retirement-review.html) and [Option 2 specification](spec-d84-non-additive-staging-migrations.md) (identifying the `STAGING_MIGRATE` bypass on non-DB promotions and specifying `STAGING_DELIVERY_LOCK`) are prepared; `deploy-demo.yml`, `basic`, `visitor-auth`, and `demo` remain untouched pending explicit authorizations.
- **Deferred items preserved:** **Status remains not closed** until the legacy demonstration path retirement steps ([D-84](../planning-artifacts/deferred-work.md)) are decided and executed. [D-80](../planning-artifacts/deferred-work.md) (dynamic previous-release schema compatibility), [D-81](../planning-artifacts/deferred-work.md) (live in-place restore on Neon), and [D-85](../planning-artifacts/deferred-work.md) (live DNS/SNI-binding detach-reattach rollback rehearsal) remain explicitly open and unproven.

## Live findings that were not in the design

The pinned nginx base ages and fails the vulnerability review (fixed by upgrading the Alpine packages at build time); the pinned PostgreSQL client needs the root certificates of the host; the administrator role needs membership of the owner role and the `btree_gist` extension; the edge answers 421 on the revision address, not 401; Azure Resource Manager answers 503 now and then (reads are retried); a run can leave a runner rule open (removal retried, the next run clears it first); the restore of the database failed once and its cause is unknown.

## Measured effort

Taken from Git: the authorization of story 11.1 was merged on 2026-12-01 at 15:22 (UTC+1) and the first fully green delivery run (`46917083302`) started on 2026-12-02 at 15:38 UTC, about 25 hours of wall-clock. That is elapsed time, including waits for CI and for the operator, not working effort. **The number of working sessions was not recorded and is not stated** (the estimate of the milestone proposal, 13 to 17 sessions, stays an unmeasured estimate).

## Not proven

The traffic switch and its rollback live; the authenticated checks (D-82); the in-place restore on Neon (D-81); the dynamic proof that the previous release runs on the candidate schema (D-80); the push protection setting is read by hand; the required GitHub checks on stories 11.6 and 11.7 (outage).

## Deferred, with resumption triggers

D-80, D-81, D-82 and the retirement steps (D-84 of the deferred register); story 11.8 (domain) after 11.6, with its own phase 0 and authorization.
