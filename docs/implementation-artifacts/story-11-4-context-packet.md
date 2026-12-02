# Story 11.4 context packet — Migrate staging with a backup and a compatibility proof

**Phase 0, 2026-12-02. Development authorized under [UD-118](../planning-artifacts/decisions-assumptions.md#story-114-development-authorization--2026-12-02).** Design choices Q1 to Q6 were taken by Aymen's delegation ([UD-117](../planning-artifacts/decisions-assumptions.md#staging-migration-choices--2026-12-02)): he wrote “je te donne tout mes autorisations jusqu'à la clôture du 11.4” and “tu es en mode YOLO”, so no review page was shown; every choice below is a **Proposal taken under delegation** that he may revisit. Milestone: continuous delivery ([milestone](../planning-artifacts/continuous-delivery-milestone.md)). Requirements FR-019, FR-020; rule BR-018; journey J-08; acceptance test design AT-049 (operational evidence, no visual review).

## Baseline and gate

- **Verified observation.** `origin/main` is `ff4f3da` on 2026-12-02: story 11.3 is merged and its first live run was started by that merge. The live staging database is at schema V15 (active source `5a71c40`); the candidate tree holds V16, V18 and V19 as managed migrations (V17 is a local demonstration seed, not applied in the cloud).
- **Gate.** One written authorization for 11.4 alone, with `development_authorized` left false. Each GitHub or Azure change is covered by Aymen's standing authorization of 2026-12-02 up to the close of 11.4 and 11.5, except what the project rules forbid an agent to do: entering a secret value, a password or a key. The two secrets of the `staging` environment therefore stay Aymen's to set (see Approvals).
- **Review.** One guarded read-only Zcode GLM-5.4 review through `zcode-task review`, then CodeRabbit. Branch at authorization: `feat/11-4-staging-migration`.

## Sources read for this packet

Story 11.4 and AT-049 of the epic; the three ADRs (ADR-017 choices 1 to 4 in full); the milestone proposal (row 11.4 and its evidence); the packet and implementation record of 11.3; `tools/stage_azure_demo.sh`, `tools/deliver_staging.sh`, `tools/verify_demo_migration_receipt.sh`, `infra/demo/migrate.Dockerfile`, `infra/demo/README.md` (managed PostgreSQL rehearsal), the cloud runbook (Neon sections, backup and restore), the CI/CD strategy, the deferred register, the migration directory of the candidate and of `5a71c40`. Not re-read in full for this packet: the PRD, business rules, access matrix, functional journeys, UX, data and API documents and the test strategy: the story changes no behavior, role, data or screen, only how the schema reaches staging; the effect on the acceptance criteria is nil beyond AT-049. [Assumption recorded; Aymen's rule asks for a full read before story refinement, so this packet is a Proposal until he accepts that reading depth.]

## Facts

- **F-1 Migrator.** The signed migrator image (`etaye-migrate`, digest in the published manifest) is Flyway 13.13.0 with the managed migrations at `/flyway/schema` and the demonstration seeds at `/flyway/demo`; the cloud uses `filesystem:/flyway/schema` only.
- **F-2 Gate today.** `stage_azure_demo.sh` stops with exit 3 under `ETAYE_MIGRATION_GATE=stop` when `apps/api/src/main/resources/db` differs from the active source; otherwise it asks for a receipt signed by Aymen.
- **F-3 Roles.** The schema owner `etaye_owner` runs Flyway; the application uses non-owner runtime and identity roles. The runbook records that **a schema owner subject to forced row-level security cannot capture a complete logical backup with `pg_dump`**: the verified dump used the database administrator `etaye_admin` on the dedicated synthetic database.
- **F-4 Restore.** The documented restore is `pg_restore --no-owner --single-transaction --exit-on-error` with the `SCHEMA` entries of `public` and `etaye_demo` filtered out, into a prepared database; it was rehearsed on a disposable Neon database. An in-place restore over a migrated database is not rehearsed.
- **F-5 Transactions.** PostgreSQL DDL is transactional and Flyway runs each migration in a transaction; with `group` set, a failing pending set is rolled back as a whole [To verify with the real migrator in the local rehearsal].
- **F-6 Readiness is database-free** (11.3 packet): a candidate that starts against an older schema would look ready, so readiness is no compatibility proof.
- **F-7 Public repository.** Logs and artifacts are world-readable: no backup is uploaded and no value may appear in a log (ADR-017 choice 3).
- **F-8 What the chain holds.** The `staging` environment has three identifier variables and no secret. The runner has Docker, `psql` and `pg_dump` (PostgreSQL client version to be pinned to 18 [To verify on the runner image]).

## Scope

1. A static **expand-only gate** over the migrations between the active source and the candidate: it refuses statements that break the previous release (drop, rename, type change, new NOT NULL without default, new constraint on existing data) and passes additive ones; refusal stops the run with exit 3 and the reason, as the receipt requirement does today.
2. A **migration step** run in the `stage` job before the revision is staged, with the signed migrator at the manifest digest: `flyway info` and `validate` first, pending migrations recorded before any write, then `migrate` with the whole pending set in one transaction, `validate` again, and a second `migrate` that must change nothing.
3. A **safety net** on the runner only: a logical backup before the migration, restored when a step after the backup fails (migration, validation, staging); the backup is never uploaded; secrets and the connection string never reach a log.
4. A **local rehearsal** script that builds a V15 database in Docker, restores a dump of it, runs the step V15 to V19, injects a failing migration and proves the restore, with recorded output (AT-049-A and AT-049-B without Azure).
5. **Policy**: the chain's new steps pinned like the others; the secrets read only by the `stage` job; documents, runbook (secrets, roles, rotation) and the deferred register.

## Acceptance criteria (draft)

- **AT-049-A / AC-1.** Given a candidate whose migrations are expand-only, when the chain runs, then it backs up, migrates with the signed migrator, validates, proves a second migrate is a no-op, and stages the revision; the pending list is recorded before the write.
- **AC-2.** Given a migration that is not expand-only, then nothing is changed and the run stops with exit 3 and the reason.
- **AT-049-B / AC-3.** Given a failing migration, validation or staging, then the backup is restored, the previous revision keeps the traffic, no backup is uploaded and no secret appears in a log.
- **AC-4.** Given the policy tests, then they fail on a chain that reads a database secret outside the `stage` job, uploads a backup, prints a connection string or drops a pinned step.
- **AC-5.** Given the local rehearsal, then V15 to V19 on a restored dump succeeds and a deliberately failing migration restores the dump (evidence recorded).
- **AC-6.** Given the documents, then they describe the roles, the two secrets, the gate, the restore and the rotation consistently with ADR-017, identifiers only.

## Decisions taken under delegation (UD-117)

- **Q1 · Where the migration runs.** **J1 (taken)** in the existing `stage` job, before the revision is staged, because the backup must stay on the runner's ephemeral disk for the duration of one job (ADR-017 choice 3). **J2** a separate job (rejected: it would need an artifact to carry the backup).
- **Q2 · Backup and restore credential.** **B1 (taken)** a second environment secret, the connection of the administrator of the dedicated staging database, used only for the backup and the restore, because the owner cannot dump under forced RLS (F-3). **B2** a read-only role with `BYPASSRLS` for the backup and a different restore path (more roles, restore untested). **B3** schema-only backup with the owner (does not protect the data). The accepted risk is larger than ADR-017's single owner secret: **Aymen must confirm B1 before the first live use**; the chain runs without it only up to the gate.
- **Q3 · Compatibility proof.** **C1 (taken)** the static expand-only gate (scope 1) plus the previous revision's smoke after the migration, which story 11.5 adds; the dynamic "previous image on the candidate schema" job of ADR-017 D1 is recorded as deferred (readiness is database-free, F-6, so a started image proves nothing without sign-in and a read). **C2** build a dynamic proof now (a scratch database, the previous API image, a signed-in read): rejected as the larger part of two sessions for a synthetic database.
- **Q4 · All or nothing.** **T1 (taken)** apply all pending migrations in one transaction so that a failed migration changes nothing; the restore is then needed only when a later step fails.
- **Q5 · Restore target.** **R1 (taken)** in place, with the administrator credential, with the filtered list of the runbook, rehearsed locally in the story. **R2** restore into a new Neon branch (needs the Neon API key that ADR-017 chose not to store).
- **Q6 · Live proof.** **L1 (taken)** the live migration and the first staged digest (D-79) wait for Aymen to set the two secrets; everything else, including the rehearsal on a restored dump, is done and tested without them.

## Approvals the story needs

Aymen sets two secrets himself (the agent may not enter a secret): `STAGING_DB_OWNER_URL` and `STAGING_DB_ADMIN_URL` on the environment `staging`, with the commands in the runbook, after confirming B1. Nothing else needs him.

## Risks and unverified points

The in-place restore over a migrated database is not rehearsed on Neon (F-4); the runner's PostgreSQL client version; the duration of a dump and a restore on the free Neon plan; whether `group` rolls back a mixed set as expected with the real migrator (F-5); the administrator secret in a public repository's environment (the accepted risk of B1).

## Handoff

Phase 0 only. Nothing external was changed while writing this packet.

## Implementation record — 2026-12-02

Developed on `feat/11-4-staging-migration` under [UD-118](../planning-artifacts/decisions-assumptions.md#story-114-development-authorization--2026-12-02) and the choices of UD-117.

| Piece | Files | Criteria |
| --- | --- | --- |
| Expand-only gate over the added migrations; exit 3 and a reason on refusal | `tools/check_expand_only.py`, `tools/test_check_expand_only.py` | AC-2 |
| Validating parser of the two connection URIs (full verification, no other option, no value in an error) | `tools/db_connection.py`, `tools/test_db_connection.py` | AC-3, AC-4 |
| Migration, backup and restore library sourced by the staging script | `tools/migrate_lib.sh`, `tools/test_migrate_lib.py` (static guards) | AC-1, AC-3, AC-4 |
| The staging script runs gate, migration, staging, and restores on any later failure; the wrapper carries the migration evidence | `tools/stage_azure_demo.sh`, `tools/deliver_staging.sh`, `tools/test_stage_azure_demo.py` | AC-1 to AC-3 |
| The `stage` job reads the two secrets and nothing else does; the policy pins it | `.github/workflows/deliver-staging.yml`, `tools/delivery_workflow_policy.py`, `tools/test_delivery_workflow_policy.py` | AC-4 |
| Local rehearsal on PostgreSQL 18 and Flyway, recorded | `tools/rehearse_staging_migration.sh`, [story-11-4-rehearsal-2026-12-02.txt](story-11-4-rehearsal-2026-12-02.txt) | AC-5 |
| Scope rules, documents | `tools/ci_scope.py`, strategy, runbook, configuration reference, security record | AC-6 |

**Verified observation (local, 2026-12-02).** The rehearsal ran to completion (exit 0): A, V15 to V19 applied (pending 16, 18, 19), validated, a second `migrate` executed nothing, the backup directory was removed; B, a step failing after a successful migration restored the backup, with the same versions and the same fingerprint of the synthetic rows; C, a deliberately failing V20 left the schema at V15 (the pending set is one transaction) and the restore ran cleanly; no password appears in the error output or in the evidence. The gate passes the real V16, V18 and V19 and refuses every destructive form in its tests. The tool tests pass (see the run recorded with the pull request).

**Findings of the rehearsal that changed the design.** The first restore used `pg_restore --clean` and failed: the migration had created objects that depend on objects of the dump (a foreign key on a unique constraint), and `--clean` only knows the dump. The restore is now one transaction that drops the two application schemas, recreates them and replays the dump. The migration step also had to run with the schema owner only against a history without the demonstration seeds (the cloud keeps them out of the Flyway history), so the rehearsal builds its V15 baseline the same way.

**Not verified.** The restore needs an administrator that can drop and recreate `public` and `etaye_demo`, create `btree_gist` and create objects owned by `etaye_owner`: the rehearsal used a superuser, Neon is untested (D-81). No live migration: the two secrets are not set, so the chain stops at `migration-secrets-missing` (exit 3). The rehearsal is not part of CI (it needs local images); the static guards and the stand-in tests are. The previous release is not run against the candidate schema (D-80).
