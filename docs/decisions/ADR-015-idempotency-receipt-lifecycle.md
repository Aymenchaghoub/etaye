# ADR-015 — Idempotency receipt lifecycle: expiry, replay and purge

Status: Accepted by Aymen on 2026-12-01 (UD-106), on the choices A1, B1, C1, D1, E1 and F1 of the [D-34 scope review](../design/reviews/2026-12-01-d34-scope-review.html). Date: 2026-12-01. Related: D-34, D-72, D-73, UD-105 (the review was opened as a precondition to milestone M3), ADR-001 (scheduled executor), ADR-003 (practice isolation).

**Not implemented.** This record fixes the rule. The code still replays a receipt whatever its age until the platform story named under F below ships.

## Context

An idempotency receipt lets the server answer a repeated request with the committed outcome. Verified on `main` at `abb0c56`: `idempotency_receipt` (V1, V16, V18, V19) is unique per actor, practice, operation and key digest; its `expires_at` is set to 24 hours after insertion but never read, so a receipt replays whatever its age; the runtime role can only SELECT and INSERT; there is no index on `expires_at`; the foreign keys to patient and appointment are `ON DELETE RESTRICT`; the demo reset truncates the table. Receipts are created by patient registration, booking, cancellation and the two attendance commands. The stored body hash is an unsalted SHA-256: for a registration it covers first name, last name, date of birth, phone and contact email. No scheduled job exists yet; ADR-001 specifies the scheduled executor. D-34 cited ADR-004 for it, which is the authentication record: the corrected source is ADR-001.

## Choice

1. **Window.** A receipt is valid for 24 hours from its insertion, measured with the database clock in the same transaction. The window is one named constant. It is revisited when native clients (increment 3) can keep a key longer than a page.
2. **Replay after expiry.** Under the existing advisory lock on the key, a lookup that finds an expired receipt deletes it in the same transaction and then proceeds as for a new request. The business guards decide: booking answers `SLOT_CONFLICT` if the person's own booking holds the slot, cancellation answers `APPOINTMENT_NOT_CANCELLABLE`, attendance answers `STALE_VERSION`, registration answers `DUPLICATE_PATIENT` with the candidates. There is no dedicated expiry error code. A changed body on an expired key is also a new request, so the 409 `IDEMPOTENCY_CONFLICT` applies only inside the window. Before expiry nothing changes: same key and body replay the original outcome with current access rechecked; a changed body answers 409.
3. **Purge.** Two layers. The lazy deletion above gives exact semantics immediately. A periodic bounded-batch purge of rows whose `expires_at` has passed runs on the ADR-001 scheduled executor when it exists, with an index on `expires_at`. Until then, receipts that are never read again accumulate without any effect on the semantics.
4. **Privileges.** The runtime role is granted DELETE (and not UPDATE) on `idempotency_receipt`; forced row-level security keeps it inside its practice. The database role of the purge job is decided in the story that builds the executor (D-73).
5. **Body hash.** The unsalted SHA-256 is accepted for synthetic data, bounded by the 24-hour window. Before any real data, the hash is replaced by a keyed digest (HMAC with a server secret and a key identifier) (D-72). This is the privacy precondition added to the retention assumptions of `security-privacy.md`, which remain portfolio assumptions and not legal retention rules.
6. **Clients.** After 24 hours a client must not resend an old request: it reads the current state of the resource first. The web client already holds an unresolved attempt only in page memory.
7. **Erasure.** Because receipts pin patients and appointments, any future deletion or record erasure purges the receipts first. The demo reset already truncates them.

## Alternatives not chosen

Seven days (longer retention of the identity digest); the life of the target entity (unbounded table, replay that outlives its purpose, receipts to purge at every erasure); a dedicated "key expired" refusal (its behavior would depend on the time of the purge); a purge job only (needs the unbuilt executor and leaves the semantics undefined between runs); lazy deletion only (rows never read again stay forever); no change to privileges (a dedicated maintenance role before the first deletion); the keyed digest now (secret management and in-flight replays failing at deployment).

## Consequences and required tests

The platform story must add: expiry enforcement with the DELETE grant migration and the `expires_at` index; contract text for the lifecycle; tests at the boundary using rows inserted with past `expires_at`, concurrent requests on one key under the advisory lock, isolation between practices, no 500 on any path, an exact replay before expiry for all four operation families, and a rollback test showing that an expired receipt is not lost if the transaction fails. The story has its own phase 0 and Aymen's written authorization (F1); it must land before the first milestone M3 story that adds an idempotent write. The decision changes no screen.
