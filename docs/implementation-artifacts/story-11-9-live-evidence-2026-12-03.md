# Story 11.9 live evidence — 2026-12-03

## Authenticated candidate smoke verified

The operator configured the synthetic account in the GitHub `staging` environment and dispatched [run 47057336871](https://github.com/Aymenchaghoub/etaye/actions/runs/47057336871) on `5e7bf53a5a3edf6060a0a509f72da2180b16ca31` with the drill off. Attempt 1 ran from 07:22:02 to 07:33:09 UTC. The five successful jobs evaluated scope, built and tested the candidate, published and attested it, independently verified the publication, and staged the exact images. The [four-file staging artifact](https://github.com/Aymenchaghoub/etaye/actions/runs/47057336871/artifacts/15696026309) was downloaded and its ZIP SHA-256 matched the GitHub artifact metadata, `bd4e65d98e4913ca0605c3772ff44935cd7dc0207360dd050e9651e47727e413`.

| Evidence | Verified result |
|---|---|
| `smoke-evidence.json` | `mode: passed`, `authenticated: passed`, all 11 named checks true. The CSRF token and sign-in succeeded. The practice A record read matched both requested identifiers, and the two reads involving a practice B record returned the required 404 on the own-practice and foreign-practice routes. |
| `smoke-evidence.json` and the evaluated smoke script | The candidate label and revision endpoint both returned 403 before the runner rule was added. The direct revision hostname returned the edge guard's 421 after the runner was allowed. The candidate label then accepted the authenticated probes. The script reported the `candidate` label and `ci-runner-47057336871-1` both added and removed. |
| `demo-revision-evidence.json` and wrapper evidence | `outcome: staged`, exit 0, `mode: staged-no-traffic`. Candidate `ca-etaye-demo--git-5e7bf53a5a3e-47057336871-1`. Traffic pin remained `ca-etaye-demo--review-ip-restricted-180152` at 100%. |
| Azure control-plane read | Both named revisions are active and healthy. The candidate is the latest ready revision with weight 0. The app is in Multiple revision mode and provisioned successfully. The HTTPS-only ingress has one rule, `demo-operator`, which allows a single IPv4 /32. There is no runner rule, traffic label or custom domain. The serving `SourceSha` is `5a71c40ec434cf36b0ab08cabac7471b1bb9ed4f`. The candidate web setting exactly matches `ca-etaye-demo---candidate.<app DNS suffix>`. The activity log records four accepted app writes during the stage window and does not provide their request bodies. |
| `migration-evidence.json` and direct Neon query | `nothing-pending`. A separate read-only transaction as the schema owner against the dedicated synthetic database `etaye_demo_cloud` on branch `demo` returned PostgreSQL 18.7 and 13 successful Flyway rows, with versions 1, 2, 3, 4, 7, 8, 9, 11, 13, 15, 16, 18 and 19. The live version list matches the artifact. The Neon compute is a 0.25 CU read/write endpoint. |
| GitHub environment names and gates | Both smoke names exist, `STAGING_MIGRATE=true`, and `STAGING_PROMOTE` is absent. Secret values were outside the read scope. |

Azure revision images match the candidate input for Web and API. All three raw OCI manifests were also downloaded by digest directly from GHCR and hashed independently.

| Image | Manifest SHA-256 |
|---|---|
| Candidate Web | `0c62c3797f6faa17685f5bf855024ed237ffa5226e2cf780a56a981b84f4e4a3` |
| Candidate API | `53c9e507d671659121adbc04b55322a55ea328896583e6372ce434c4b7b22e66` |
| Candidate migrator | `8febf40cd0648cb9dbef49d61e3e633f7a807f738d81a4d0b10e55d88652f261` |
| Serving Web (Azure) | `62380f1c7fa5bcbefe2e0d9b35795fafb0a444891436feac8edf43fcdcc1d847` |
| Serving API (Azure) | `ffb61314be4835a798d9fd4b1c7e0803c885faaecde5ad9acb39f228d1e6dba4` |

The historical HTTP observations come from the smoke artifact and its code at the run SHA. The control-plane read verified the cleaned-up state afterwards, with the label gone. The previous report that the Basic revision was absent is superseded by `az containerapp revision list --all`. It lists `ca-etaye-demo--review-basic-161959` as inactive, with zero traffic. No fallback activation was tested.

## Rollback drill preflight

The merged drill guard at `5e7bf53` uses a Git diff between the serving and candidate sources as its pending-migration predicate. That diff lists V16, V18 and V19, all already successful in Neon, so a dispatch on that revision would return `drill-refused` with `migrations-pending` before an Azure write. This refusal was reproduced locally without dispatching a workflow. The candidate's migrator records `nothing-pending` against the actual database, so the two checks answer different questions.

The correction preserves the expand-only check on migration file changes. Every drill queries the candidate migrator's actual Flyway state and validates the already applied schema. Pending migrations or an unreadable or invalid schema stop it before staging. The drill path takes no backup, runs no migration and cannot invoke database restore. The normal delivery path retains its migration and backup behavior.

The live traffic switch, restored traffic and tag, and cleanup during a drill still need their own evidence. The operator's agreement to the drill and the promotion are separate under [UD-129](../planning-artifacts/decisions-assumptions.md#story-119-authorization--2026-12-02). [Local approval page](../design/reviews/2026-12-03-staging-rollback-drill-review.html) · [runbook](../operations/cloud-demo-runbook.md#authenticated-smoke-and-rollback-drill-story-119).

## Local verification of the follow-up

- The three regression assertions failed on the merged script before the correction. The full tooling suite then passed 653 tests. The standalone secret-manifest, infrastructure and logging checks passed.
- The PostgreSQL 18 and Flyway rehearsal exercised the real migration library in disposable containers. Before the V15-to-V19 migration the drill refused V16, V18 and V19 as pending. Afterwards it validated V19. In both paths the Flyway history and synthetic fixture stayed the same and no backup was started. The ordinary migration, idempotency and local restore cases also passed.
- Documentary validation passed. No local API or Web application suite was run for this correction.
- The local review page uses the existing Étaye review shell with `fond` and `surface` tokens and original logos from the offline reference. The six Chromium renders opened for review cover 1440 × 960, 768 × 1024 and 390 × 844 in light and dark. Keyboard focus on the theme control and the absence of horizontal overflow were verified. Page SHA-256 `e94d3ceb17de231185d81e3114508c98c74fa69e3d591b5ba4f988de7d727128`. The cockpit's Chromium tests passed, and the rendered staging note and PRs #161, #162 and #163 were checked against this checkout. Local captures and SHA-256 manifest are under `~/Projets/etaye-design-receipts/2026-12-03-staging-rollback-drill/`.
