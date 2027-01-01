# Étaye B · transition plan

This branch is the design handoff. Keep the application and story 5.3 implementation on their own tracks. No change to a story gate or historical approval follows from this work.

## Target

The product should make a claim traceable in one gesture. Preserve the mark and palette. Use Space Grotesk for headings, DM Sans for reading and DM Mono for time, numeric data and references. Use the blue top bar, a white active tab, a single reading surface and the line from a selected claim to its dated version. Collapse to a bottom navigation and a source sheet on mobile. Motion follows selection and respects reduced motion.

The approved direction is the consultation path in [the Etaye team file](https://www.figma.com/design/O4GwUkfsyGbprCJAuVu1CB?node-id=8-622). It includes twelve desktop and ten mobile frames. Approval does not extend to other states or alter clinical policy.

## Scope of the migration

1. Keep a single interactive reference and a searchable catalogue of 76 families. Preserve the 456 synthetic states, 10 journeys and 9 A4 variants as review candidates. Retain the web client's actual build inputs until its own migration.
2. Remove duplicate visual studies, obsolete Windows and local Figma import kits and their dedicated automation. Keep historical evidence accessible through [the baseline revision](https://github.com/Aymenchaghoub/etaye/tree/ac74f7bf1b3c72b27c4a9bf7ce7120c850360a63). Keep operational decision records and licensed assets.
3. Prioritize S-18, I-09, S-21 and S-22. Follow [story 5.3 phase 0](../implementation-artifacts/story-5-3-phase-0.md). Preserve quoted versions, shared sources, unsupported statements, errors, retry and keyboard return. Treat automated comparisons as read-only. Keep validation and publication separate.
4. Review entry and daily work, then clinical editing, patient journeys, administration and output formats. For each family compare wide, compact and narrow states, both themes, keyboard behavior and failure paths. Publish approved frames into the same team file and record actual evidence in the tracker.

## Resume with an agent

Work from docs/design-v2. Read AGENTS.md and run python3 tools/project_state.py. Check the latest design handoff, the visual contract and the branch diff before editing. Review the consultation first. List what the 5.3 story still requires and prepare a narrow and a wide prototype. Ask Aymen to review the resulting states before recording approval. Avoid changes in apps, migrations, deployment settings and the story registry.
