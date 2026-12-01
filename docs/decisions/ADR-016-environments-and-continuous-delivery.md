# ADR-016 — Environments and continuous delivery: dev, staging and a prod skeleton

Status: Accepted by Aymen on 2026-12-01 (UD-107), on the choices A1, B1, C1, D1, E1 and F1 of the [environments model review](../design/reviews/2026-12-01-environments-model-review.html). Date: 2026-12-01. Related: ADR-007 (immutable delivery, hosting), ADR-011 (milestones), UD-105, UD-77, D-72.

**Not implemented.** This record fixes the model. No workflow, resource or secret changes until the stories of the continuous-delivery milestone ship, each with its own phase 0 and Aymen's written authorization. Secrets, migrations and access are decided on their own pages and are out of this record.

## Context

Verified on 2026-12-01 with the CLIs, read-only: one GitHub environment `demo` (one required reviewer, deployment limited to selected branches) with one Azure federated credential whose subject names that environment; one Azure subscription (Azure for Students), one Container Apps environment `cae-etaye-demo` and one app `ca-etaye-demo` (0.25 vCPU, 0.5 GiB, zero to one replica) serving `5a71c40` on schema V15 while `main` is at V19; a Neon free project with a six-hour restore history and the branches `demo` and a default `production` that the runbook keeps out of the deployment scope. `release.yml` and `deploy-demo.yml` run by `workflow_dispatch` with typed SHAs. The Bicep writes `rg-etaye-demo` and `etaye-demo-environment` in the source.

## Choice

1. **Three environments, one of them dormant.** **dev** is the developer machine and the CI (Docker, Testcontainers, the isolated real stack); there is no cloud dev. **staging** is the former demo and the only active cloud environment. **prod** is a skeleton: the GitHub environment `production` (Aymen as reviewer, `main` only), the infrastructure code parameterized by environment and a promotion written but not executed. A skeleton creates no Azure or Neon resource, no federated credential and no cost.
2. **The demo becomes staging.** The existing Azure and Neon resources are kept as they are, because Azure cannot rename a resource group or a Container App; only the documents and tags change. A GitHub environment `staging` with its own federated credential replaces `demo` once the workflows use it, and `demo` is then retired. When prod is activated it is created under `rg-etaye-prod`. The word "demo" keeps naming the synthetic dataset and the local demonstration package; it stops naming a deployment environment.
3. **Automatic staging.** After a merge to protected `main` that changes the application, the infrastructure, the migrations or the images, the chain builds the release once (scan, SBOM, signature, publication by digest), deploys that digest to staging and runs the smoke checks. A failed check stops the chain and restores the previous revision. A merge that changes only documentation deploys nothing.
4. **Promotion.** The digest tested in staging is the only candidate for prod, with no rebuild. The promotion needs Aymen's review in the `production` environment. While prod is a skeleton, the step exists and does not run.
5. **Meaning of prod.** When activated, a showcase with synthetic data, public or not according to a separate access decision. The name "production" stays, with the notice that only fictional data is used, and with no claim of readiness for real patient data.
6. **Delivery.** This ADR first, then a small continuous-delivery milestone before M3. Aymen's instruction (UD-107) is that no M3 story starts until this milestone is closed. Each story of it has its own phase 0 packet and his written authorization.

## Alternatives not chosen

No prod skeleton (the chain would never have been designed with prod in mind); a real prod now (cost and surface to maintain without a planned release); a shared cloud dev (a third application and database with nobody to use it); a new clean staging under new names (one more deployment and a period with two environments); keeping the name "demo" and adding prod (inconsistent vocabulary); staging only on tags or by hand; an automatic prod promotion after a delay (nothing asks for his consent before a public release).

## Consequences

ADR-007 stays Proposed. Its immutable-delivery rule is the base of this model; its hosting choice stays conditional. The first story updates `docs/operations/cicd-deployment-strategy.md`, the runbooks and the Bicep. The following need their own decisions before the stories can be cut: where the secrets live and how identities are issued per environment, how migrations are run and secured against a failed schema change (the six-hour Neon restore history is a candidate safety net), and who can reach each environment. Neon's free quota, the cost of a second application and the possibility of renaming a GitHub environment are not verified.
