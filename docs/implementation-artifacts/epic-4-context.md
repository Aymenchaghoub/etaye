# Epic 4 Context: Scheduling and preparation

<!-- Compiled from planning artifacts. Edit freely. Regenerate with compile-epic-context if planning docs change. -->

## Goal

Let the practice team and linked patients book and manage an actual appointment. Keep appointment identity, timing and attendance distinct from the consultation. Give the patient a private place to prepare for that exact visit and give the practitioner an attributable record of what the patient chose to share.

## Stories

- Story 4.1: Define availability and exceptions
- Story 4.2: Book a real appointment
- Story 4.3: Reschedule or cancel an appointment
- Story 4.4: Record arrival, completion or no-show
- Story 4.5: Prepare a visit and inspect patient reports

## Requirements & Constraints

- The first increment offers a seeded slot grid. A displayed offer is provisional until the server rechecks it in the booking transaction. Active appointment intervals may touch at their boundaries and must not overlap for either the practitioner or the practice-local patient record. Defer editable availability, voluntary rescheduling and no-show marking to the later Web increment.
- Staff scheduling operations require a current scheduling grant in the practice. Demographic registration needs its own grant and creates an empty record with no clinical or portal access. A portal account requires an active verified link to the exact local record. Current clinical read permission governs access to a submitted preparation. Recording an acknowledgement requires clinical write permission on that record. Administrative and scheduling grants alone provide no clinical content.
- Check-in is an attendance event. Encounter start controls the preparation edit boundary. Preserve the association to the same appointment when its time changes, and keep already shared reports readable after the visit is closed under current access rules. A different appointment starts its own preparation.
- Drafts belong to their patient author. Cabinet projections, counts, history and notifications give identical results for an absent submission whether or not a private draft exists. Patients explicitly choose to share each version. Preserve the original author, date and content of each submitted version, including the distinction between absent, unknown, declined and explicit negative answers. Acknowledgement is an append-only record of who read an exact version and when. A subsequent version has its own reading status. That action provides no clinical validation, publication or change to the original source.

## Technical Decisions

- Scheduling owns offers, appointments and attendance. Records owns patients and preparation source data. Identity and practices supply the current grants. Use explicit module contracts for scoped reads and guarded writes. Use practice-qualified relationships and forced PostgreSQL row-level security in the same transaction as the application authorization checks, with a nonowner, non-bypass runtime role.
- Keep practice time zone and precise instants. Serialize competing appointment or preparation transitions and enforce integrity at persistence. Exact expected versions prevent a concurrent update from replacing a newer value. Return a conflict against an outdated version and leave committed data available to its authorized audience. Commit required success audit, durable events and receipt-backed outcomes atomically with the mutation. Carry only the metadata needed to resolve exact versions in those operational rows.
- Use the versioned REST API, generated SDK and same-origin session and CSRF controls. Bound idempotency by account, practice, operation and payload. Replay still checks current access to the exact resource. Typed receipts support visit preparation and expire after 24 hours. An ambiguous retry continues to use the same request identity and expected version. After expiry reconcile current state before repeating an action. Keep applied migrations immutable and prove compatibility of additive schema changes with the previous application revision.
- Verify isolation and permission loss, concurrent writes and rollback, and real linked-patient and practitioner journeys against isolated PostgreSQL and HTTP. Use synthetic data throughout. Maintain separate evidence for functional acceptance, responsive fidelity and accessibility.

## UX & Interaction Patterns

- Keep the professional work area and the patient's paper-style shell, with context, date, author and source visible when the viewer has access. On narrow screens preserve those relationships and keep actions reachable. Use existing Étaye tokens, components and French interface copy, with separate loading, empty, read-only, restricted and failed states.
- A refused appointment operation preserves the selected slot and allowed input. Recheck a retained offer before another confirmation. For an ambiguous response, verify the existing operation outcome before offering a new write.
- A version conflict preserves the current authorized editor's input in memory and shows the latest saved data for comparison before an explicit subsequent write. A session timeout removes protected content and presents neutral recovery. Explain separately what was last saved and what had remained unsaved. Restore only the server-confirmed draft after rechecking account, active link, practice, record and appointment. Avoid persisting private text in browser storage, URLs or logs.

## Cross-Story Dependencies

- The demographic lookup and registration foundation supports booking. Booking supplies the practice-local appointment used by cancellation, attendance and preparation. Source and attendance foundations contribute patient authorship and operational status. The D-34 platform work provides typed, time-bounded receipt outcomes.
- The encounter workflow owns the future transition that closes preparation editing. The clinician brief can later consume the authorized, versioned preparation projection. Direct brief citation, clinical assertions and publication remain with their owning workflows.
