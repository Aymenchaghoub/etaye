# Étaye B · handoff

Aymen approved the consultation direction on 2027-01-01. This branch is for design and documentation. No application changes, deployment or new development authorization. Keep any existing work on the 5.3 branch intact.

## Current review · 2027-01-02

Open [page 11](https://www.figma.com/design/O4GwUkfsyGbprCJAuVu1CB/Etaye?node-id=19-12) and the [coverage snapshot and prototype links](figma-inventory.md). Aymen confirmed the V2 direction and main clinical, patient, practice and system journeys. Lots 6–10 are approved for design, including account entry, invitations and recovery. Review identity, scheduling and conflict handling next. PD-001 remains a separate proposal. Keep per-state checks open until verified.

## Start here

1. Read [AGENTS.md](../../AGENTS.md) and run `python3 tools/project_state.py`. Check the current branches and story registry before proceeding.
2. Open [Claire’s consultation](../../design/offline-reference/site/consultation.html) locally. Replay the mark. Follow the visit, compare the two dated declarations, read the weight correction, then switch between systolic and diastolic. Repeat at 390 px with reduced motion.
3. Read the [visual contract](design-system.md), [roadmap](v2-roadmap.md), [Figma mapping](figma-inventory.md) and target row in [coverage.csv](coverage.csv). The [catalogue](../../design/offline-reference/site/index.html) contains 456 working states, ten journeys and nine A4 variants. Its templates retain the synthetic scenarios, conditional content and existing form semantics with shared V2 typography, navigation, surfaces and responsive rules.
4. Use the consultation for visual direction and the story for mandatory data, controls and permissions. Review complete journeys with Aymen before marking any family approved. Keep dated decisions accessible through [the baseline revision](https://github.com/Aymenchaghoub/etaye/tree/ac74f7bf1b3c72b27c4a9bf7ce7120c850360a63).

## Verification by journey

| Priority | Families | Deliverable |
|---|---|---|
| 1 · Story 5.3 | S-18, I-09, S-21, S-22 | Start with the [phase 0 requirements](../implementation-artifacts/story-5-3-phase-0.md). Reconcile the approved brief with full review and comparison controls. Draw missing, unsupported, corrected, shared and unavailable sources, including the later-version error and retry. Preserve typed edits, citation order, keyboard return and exact version. |
| 2 · Entry and daily work | S-01–S-09, S-14–S-17, I-04, I-10–I-13, I-24, I-26 | Unite the showcase and scenario selector. Extend the approved header to search, identity checks, conflicting bookings, loading, empty, retry and narrow layouts. Keep cabinet, role and patient identity visible. |
| 3 · Clinical work | S-10–S-13, S-19–S-20, S-23–S-24, I-05–I-08, I-14–I-18, I-20–I-21, I-27 | Design data entry, history, consultation, review and publication as distinct actions. Test dirty, stale and failed states. Never imply automatic validation. |
| 4 · Patient | S-25–S-30, I-03, I-28 | Test invitation, booking, preparation, mobile document reading, replacement and withdrawal with patient-visible data only. |
| 5 · Administration and system | S-31–S-38, S-40, I-01–I-02, I-22–I-23, I-25 | Review access changes, last administrator, redacted audit, session expiry, retry and safe return. Ensure admin views reveal no clinical detail. |
| 6 · Outputs | S-39, I-19, P-01–P-03, M-01–M-05 | Inspect all short, long and incomplete print variants for pagination, legibility, provenance and grayscale. Test email clients and plain text. Separate export from publication. |

## Evidence and limits

A local Chromium sweep opened all 456 light variants at 1440, 1024, 390 and 320 CSS pixels and checked nonempty text and document width. It did not certify internal scrolling, dark contrast, focus order, role correctness, complete visual fidelity or print pagination. The separate consultation check exercised the weight version round trip, both pressure readings, the morning appointment on mobile and the first guided transition. Widths were 1440, 1366, 1024, 390, 360 and 320 px. Desktop and mobile consultation imports have sampled visual checks. See the [current Figma inventory](figma-inventory.md) for subsequent design work. Keep review status separate from implementation evidence.

## External feedback

- Corrected locally after import. The mobile correction labels v2 as 68,4 kg and v1 as 86,4 kg. The brief keeps the historical value with an explicit correction. Day states the morning range and places the appointment before the mobile slot list in reading order. WebP replaces the embedded PNG. Synchronize those labels and the mobile layout at the next Figma pass.
- Preserve UD-31 and the read-only scope of 5.3. Never change a quoted value in place, treat an automatic check as clinical validation, infer a severity or introduce a write action. A clinician note, issue report or verification workflow requires a separate product decision. The lab reference interval belongs to the source. If repeated on the row, identify it as supplied and preserve the unit.
- Prototype next. Emphasize the exact divergent words, distinguish the patient questionnaire from the professional brief, expose source types without hover, test a slower guided tour with one sentence per step, and inspect 12–13 px metadata. Keep keyboard access to replay and the skip link. Check accents, variable weights and licenses before switching to WOFF2.
- Aymen confirmed the examples are fictional and authorized publication on this public branch. Reuse only [the synthetic dataset](synthetic-data.md). Never substitute real records.

## Next session

Continue on docs/design-v2. Keep the approved brief and source flows intact. Check return to the exact citation, source revision and keyboard focus. Continue from the identity and scheduling matrix in figma-inventory.md. Prioritize chronology and practitioner review of submitted forms (S-09 and S-17). Match the remaining historical variants to the interactive scenarios by behavior, including the conditional paths. Report missing behavior independently of frame counts. Keep all design work in the existing Figma file. No application edits, main merge or independent final critique.
