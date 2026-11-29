# Epic 4 Context: Scheduling and preparation

<!-- Compiled from planning artifacts. Edit freely. Regenerate with compile-epic-context if planning docs change. -->

## Goal

Let an authorized practice team or linked patient book and manage a genuine appointment, with durable confirmation and recoverable refusals. Preserve appointment ownership, attendance state and the distinction between operational scheduling and a consultation. Capture the patient's preparation with its original source and authorship.

## Stories

- Story 4.1: Define availability and exceptions
- Story 4.2: Book a real appointment
- Story 4.3: Reschedule or cancel an appointment
- Story 4.4: Record arrival, completion or no-show
- Story 4.5: Prepare a visit and inspect patient reports

## Requirements & Constraints

- Increment 1 uses a fixed seeded slot grid. The owner decides configurable windows, editable availability and related DST input treatment in increment 2. A displayed slot is an offer. Commit rechecks eligibility.
- Current scheduling grant and practice ownership are required server-side. Patient self-service resolves a verified link to the precise practice-local record. The availability list carries only safe slot and practitioner information. An administrator needs an explicit scheduling grant. Registration requires a further demographic grant and creates an empty record without clinical or portal access.
- A booking produces one BOOKED appointment. Half-open active intervals can touch and cannot overlap for either the practitioner or the practice-local patient record. A competing request gets a typed refusal and can recover with its input.
- Appointment and consultation are different aggregates. Cancellation and attendance use their own commands, and completing an encounter alone confers no report validation or publication.
- Patient preparation remains a dated, attributable report with no automatic promotion to clinical observation. The practitioner acknowledges the exact submission through an append-only action.
- Proof includes authorization and denial, deterministic real PostgreSQL races, atomic side effects, real browser paths and separately opened responsive comparisons. All demo and verification data is synthetic.

## Technical Decisions

- Scheduling owns its domain and calls scoped module boundaries for practitioner and record references. Current authorization precedes disclosure. Server capability checks, composite tenant-scoped relationships, nonowner runtime roles and transaction-local forced RLS work together.
- Keep practice-local dates and zone visible while storing exact instants. Serialize offer rechecks as needed and enforce both active overlap axes in PostgreSQL. Commit the appointment, required success audit, idempotency receipt and outbox event together. Email delivery is a later consumer.
- Use the additive versioned REST API, generated SDK, same-origin session and CSRF. Create uses an idempotency key, and later mutable operations require exact version guards. Errors use stable problem codes and generic hidden-resource responses. Applied migrations are immutable.

## UX & Interaction Patterns

- Staff uses the Étaye work area with the day/week agenda and practice zone. The linked patient's own surface uses the paper shell and accessible day/slot list. Empty, loading, failure and restricted states keep the destination framing wherever the user retains access.
- Show the offer, selected person and optional scheduling reason before confirmation. Use one overlay and expose an explicit keyboard and mobile equivalent. A refused overlap preserves the person's choice and reason. Recheck a retained slot before another confirmation. A lost reply requires explicit outcome verification of the same request.
- Planning lookup provides only local demographic selectors. The approved offline references, token bridge and named Figma access exception are versioned sources. French product copy and sampled visual evidence are required.

## Cross-Story Dependencies

- Story 3.1 provides the scheduling lookup and registration operations. The booking journey owns the restricted Web handoff and return to the retained slot.
- Booking supports later cancellation, attendance, preparation, daily workspace, patient appointment management and notification delivery. Editable availability and configurable policy use later work. The dependency order is increment 1, then 3, then 2 under ADR-011.
