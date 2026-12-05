---
title: 'D-34 Idempotency receipt lifecycle'
type: 'feature'
created: '2026-12-04'
status: 'done'
route: 'dispatch'
review_loop_iteration: 0
baseline_commit: '96819dde031e3e04d5dc11e74ec2a5b2d35dd427'
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** An expired receipt still binds its idempotency key indefinitely. Historical receipt targets cannot represent preparation, document versions or processing tasks.

**Approach:** Enforce the agreed 24-hour lifecycle in the scoped write transaction. Add a bounded database function (A2) and new optional generic targets (S1) while retaining all historical columns, foreign keys and checks.

## Boundaries & Constraints

The existing practice, actor, operation and key lock and the current resource authorization remain mandatory. D-72 (keyed digest), D-73 (batch purge), and M3 domain implementation are deferred. This platform story has no visual surfaces.

## I/O & Edge-Case Matrix

| Scenario | State | Expected behavior |
| --- | --- | --- |
| Replay | Matching active key and body | Current access is checked and the historical outcome is replayed. |
| Conflict | Active key and changed body | `409 IDEMPOTENCY_CONFLICT`. |
| Expiry | Key at or after its expiry, with either body | A single guarded deletion followed by normal domain handling. |
| Rollback | New write fails after lazy deletion | Original receipt and domain state survive. |
| Concurrency | Two transactions reuse one expired key | Only one business write commits, and the next request evaluates the replacement receipt. |
| Isolation | Missing or different practice context | No receipt can be consumed. Runtime has only direct SELECT and INSERT. |
| Generalization | Preparation, document version or task target | The receipt stores an ID and bounded metadata. Historical receipt shape remains valid. |

</frozen-after-approval>

## Code Map

- `apps/api/src/main/resources/db/migration/V1__initial_schema.sql`, `V16__appointment_booking.sql`, `V18__appointment_cancellation.sql`, and `V19__appointment_attendance.sql` define the current receipt table and constraints. `infra/local/init-roles.sh` provisions the roles used in staging and local verification.
- `apps/api/src/main/java/dev/aymen/etaye/infrastructure/idempotency/IdempotencyService.java` owns clocking, digesting, lookup and insertion. `PatientService` and `SchedulingService` already acquire the shared key lock and load exact resources in scope.
- The [Phase 0 packet](d34-phase0-packet.md) identifies source versions, impacted HTTP operations, acceptance criteria and the staging chain. The baseline for this implementation is the squash merge of PR #175.

## Tasks & Acceptance

- [x] `apps/api/src/main/resources/db/migration/V20__idempotency_receipt_lifecycle.sql` adds the function, target fields, constraints and indexes. Given the existing owner and runtime roles, checks verify ownership, forced RLS, execute access, and selective deletion.
- [x] `apps/api/src/main/java/dev/aymen/etaye/infrastructure/idempotency/IdempotencyService.java` writes an exact duration from a single database time sample, consumes expired keys, and supports generic targets. Given a fresh or historical receipt, tests exercise expiry, metadata, access and rollback.
- [x] `docs/contracts/openapi.yaml` and the generated SDK describe the lifecycle. Given the V19 deployment and V20 migration rehearsal, both application releases run historical operations on V20 and Flyway validates V20.
- [x] `docs/implementation-artifacts/d34-phase0-packet.md` and `docs/continuation.md` record execution, GitHub review and staging evidence. Given a successful delivery, the running revision, schema and authenticated smoke are independently checked.

## Implementation Notes

The storage vocabulary follows the current API resources `Preparation`, `DocumentVersion` and `Task`. Generic metadata is limited to an optional nonnegative aggregate version. Future callers must verify target ownership and current read permission before returning a replayed result. The application uses the existing transaction lock instead of introducing a second lock algorithm.

## Spec Change Log

## Review Triage Log

One independent read-only Codex CLI review ran on `f73f9f34df9e225973b81d4c804816b64b2fd94b` and covered silent failures, edge cases and acceptance criteria.

| Finding | Disposition and evidence |
| --- | --- |
| An unresolved booking retry can become a fresh write after expiry. | Fixed within D-34. Retained receipt-backed Web attempts record the first send and use existing authorized read paths at 24 hours. The old action is withheld. |
| A PostgreSQL clock-timestamp test sets expiry at the clock boundary in a prior SQL statement. | Both production comparisons are inclusive. PostgreSQL tests check exact TTL arithmetic and active/expired behavior; a later SQL statement cannot reproduce the same wall clock instant deterministically. The browser test fixes its clock and asserts the exact boundary. |
| The packet implied zero interruption during schema change. | Corrected the packet to record the table lock and the duration in the isolated rehearsal. |
| Expired cancellation and registration guards lacked direct evidence. | `CancellationHttpTest` checks both domain outcomes and retained expired receipt. The two-version HTTP rehearsal checks registration `DUPLICATE_PATIENT` and the rollback. |

CodeRabbit reviewed `a669ae70f452caeccd2ab19542314bd12875a58f` in [review 6194227374](https://github.com/Aymenchaghoub/etaye/pull/176#pullrequestreview-6194227374). The clinical identity form keeps the existing unconfirmed state for an expired attempt or a lost response at the deadline. The scheduling flow opens its existing paginated directory, with a birth-date lookup for one-letter names. Cancellation reapplies the current reason on read completion. The wrapper command below now uses the API working directory explicitly.

## Verification

- `./mvnw -B -ntp verify` from `apps/api` with Java 25.
- `python3 tools/check_expand_only.py` with the serving and candidate revisions, and `python3 tools/validate_docs.py`.
- Isolated PostgreSQL rehearsal using the N−1 and candidate packages. Capture V19 and V20 Flyway information, preserved data, real-role permissions and HTTP outcomes.

[Live delivery evidence](d34-phase0-packet.md#11-live-delivery-and-closure--2026-12-05) records the merged commit, required checks and promoted revision.
