# Story 4.5 implementation record

Story 4.5 implements private visit preparation and exact-version read acknowledgement. See the [Phase 0 packet](story-4-5-phase-0.md), [approved BMAD spec](spec-4-5-visit-preparation.md) and [story](../planning-artifacts/epics/epic-4.md#story-45-prepare-a-visit-and-inspect-patient-reports). Aymen approved A1, B1 and C1 under UD-147 and authorized development under UD-148. The global development gate remains false. The implementation is local on `feat/4.5-build`, based on `05593bddea845a91c441955c25337c26c1932d5a` in `/home/aymen.chaghoub/Projets/etaye-story-4-5-build`.

## Implementation decisions

- V21 is the staging schema expansion. The exact appointment row serializes competing preparation writes and scheduling transitions. The draft's author and grant are immutable, and its private revision advances after submission. Visible cabinet versions are derived exclusively from submitted statements and acknowledgements. Each receipt resolves the original immutable effect under current access.
- Draft text is kept only in the authorized active page during a conflict or ordinary failure. Session recovery keeps the last confirmed save and unsaved or unconfirmed states distinct. The browser verifies the same account, grant and route before loading the saved draft again. A missing write reply requires reading the server before another explicit write.
- The clinician view uses the existing record identity banner and a separately authorized record read at the exact appointment's record. Statements keep their original source, author and date. The exact acknowledgement has its own author and date. No clinical validation, publication, clinician brief action or patient notification is part of 4.5. The encounter-start fence is available for story 6.1 to write atomically with its future command.
- V22 extends the disposable synthetic reset definition. The managed demo bootstrap reuses that definition after recognizing the exact V21 schema history. The staging migration image uses the schema-only location, so V22 is absent from staging Flyway history.

## PostgreSQL and compatibility

The isolated PostgreSQL 18 rehearsal used the V20 API binary served by staging before 4.5 and the migrator pinned to `sha256:376af5091805e07d163064dc592167dd3bb10d1bb2a981db21fdfc1e26ccb006`. The V20 API committed synthetic clinical and scheduling registrations, staff and patient booking and cancellation, and checked a patient in. Flyway applied one migration on V20, validated V21 and executed zero migrations on repeat. Existing receipt fingerprints and the direct `INSERT` and `SELECT` runtime grants on `idempotency_receipt` matched. The V20 API replayed its original outcomes and wrote new registrations and completion on V21. The candidate replayed the historical receipts and made new writes through D-34. Restarting the V20 API on V21 replayed both generations of legacy receipts and wrote new registrations. The rehearsal used local disposable containers. It verifies an application rollback for legacy behavior while retaining the expanded schema.

The runtime-role catalogue asserts forced RLS, table ownership and the exact direct table and column grants for the new preparation tables. The API tests use real roles and check private projection, exact immutable outcomes, non-clinical and inter-practice denials, optimistic versions, concurrent saves and acknowledgement, expired receipt replay, closure, and transactional rollback after an injected outbox failure.

## Local verification and review input

Application revision `14e34f30f2a525a44af1bfc9b838c6e2c83dd41a` passed all 354 Maven tests, including five preparation integration cases. JaCoCo accepted the existing coverage floors. The changed API code covered 243 of 249 executable lines (97.6%). Web lint, SDK drift, TypeScript, 197 Vitest tests and the local Web image build passed. Both real preparation journeys passed with the packaged application. The focused stubbed browser checks passed for lost reply reconciliation and a stale acknowledgement followed by loss of record access. The additive guard accepted V21. The tooling suite passed 690 tests during this implementation. The full browser coverage and fresh-package runs are separate delivery evidence.

[Opened captures and dimensions](../test-artifacts/story-4-5-runtime/README.md) · [Running UI review](../design/reviews/2026-12-05-story-4-5-running-review.html)

The local package scan reported zero High or Critical findings for the API, Web and migration images. The disposable PostgreSQL image reported 90 High and two Critical occurrences. This package-only image retains the existing [PostgreSQL baseline exposure and review triggers](../operations/deployment-readiness.md#7-sboms-trivy-0762-image-scans-and-ghcr-release-design). Azure uses a managed PostgreSQL service. No deployment configuration was changed.

The required independent review uses one guarded Zcode run on GLM-5.4. No review finding or remote merge is recorded at this checkpoint.
