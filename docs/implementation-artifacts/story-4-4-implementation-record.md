# Story 4.4 implementation record

**Started 2026-12-01.** Increment 1 attendance for S-16 and I-13. See the [context packet](story-4-4-context-packet.md) for the source revisions, scope decisions and acceptance evidence design. The feature branch starts from `origin/main` at `3f2322f341236ebaa7488b9de720fcece28149df`. Story 4.2 is integrated via PR #111. The approved offline design is v1 under UD-98 and development is authorized under UD-99. UD-100 specifies one guarded Zcode CLI review with GLM-5.4. [Story and acceptance criteria](../planning-artifacts/epics/epic-4.md#story-44-record-arrival-completion-or-no-show) · [Decision register](../planning-artifacts/decisions-assumptions.md#story-44-end-of-story-review-method--2026-12-01)

## Implementation

- `appointmentCheckIn` and `appointmentComplete` are versioned POST operations. The SDK comes from the updated contract. Completion accepts an explicit `attendanceConfirmed: true`. The current practice grant and exact appointment are required before any replay. A prior outcome carries the original scheduling status, timestamp and version. The current appointment detail is fetched independently.
- The appointment transition, server clock, scoped immutable receipt, minimal audit event and internal outbox row commit together. The schema grants updates to five attendance and version columns. Direct completion keeps the arrival time absent. Consultation and report lifecycle remain separate from this scheduling action.
- The existing staff shell hosts the appointment detail, inline confirmation and scoped same-attempt recovery. The portal remains a read projection of the existing appointment state. D-22 retains the no-show command for increment 2. D-71 retains post-arrival cancellation and D-34 retains receipt retention policy.

## Coordination and evidence boundaries

- **Verified observation.** The 4.3 development branch uses V18 for cancellation and was not integrated at start. V19 is reserved for 4.4, and its receipt constraint accepts both operation sets. Keep the two migrations in numerical order on persistent databases. Confirm the combined migration sequence and tests after the 4.3 merge before applying V19 to shared environments. Current execution uses an isolated, disposable database and the exact migration history present on the 4.4 branch.
- **Verified observation.** On 2026-12-01 the live S-16 Figma section `30:18489` returned metadata. The I-13 lookup at `32:84595` hit the Starter quota. Offline v1 is the user-approved visual reference. Detailed Figma properties and comments still require reconciliation under [the named visual exception](../design/design-system.md#14-implementing-the-mockups-without-figma).
- **To verify.** D-49 release screen-reader checks require assistive-technology execution. Automated contrast, focus and reflow checks provide separate evidence.

## Executed verification

## Running UI evidence

The packaged Spring, React and PostgreSQL stack is `etaye-story44-check` on `127.0.0.1:4198`. Chromium captured application code at `9575e76` after the production changes through `12219e4`. The comparison [capture set](../test-artifacts/story-4-4-runtime/README.md) includes nine sampled states at 1440 × 1024 and 390 × 844 in both themes and eight targeted I-13 pairs at 1024 × 768 and 768 × 1024. Opened all 44 matched specimen/runtime comparisons. Captures used synthetic visits. The shared logo, scheduling shell and `--fond` canvas remain visible in both themes. The capture scans reported zero axe-core violations and zero incomplete checks.

Checked long French identity and reason, appointment date/time/zone, restricted state, retained detail after failed refresh, inline confirmation, pending write and ambiguous recovery. Keyboard focus uses 2 px ink. Moving a real mouse pointer onto a focused control shows the accent and moving it away restores ink. A touchscreen browser retained ink keyboard focus. The behavioral smoke additionally demonstrated 320 CSS px reflow and initial recovery. Native browser zoom and manual screen-reader evidence remain open.

The runtime uses the signed-in role's actual navigation and a local synthetic appointment clock. The approved specimens use prepared staff identities and fixed dates. While completion submits, the running status appears below its disabled actions. Partial-refresh captures preserve the last authorized BOOKED detail after an injected stale response and a failed refresh. Only the screenshot harness injects the selected restricted, pending or failure states. The completed-direct and checked-in examples read committed API data from PostgreSQL. [Capture scan results](../test-artifacts/story-4-4-runtime/capture-checks.json)

## Review and delivery
