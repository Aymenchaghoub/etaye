# Étaye B · visual contract

The reader should be able to verify one claim against the exact record that supports it, then return to the same place. [Open the reference](../../design/offline-reference/site/consultation.html) and [the outstanding work](README.md) before drawing a new screen.

## Identity

Use [identity.css](../../design/offline-reference/site/css/identity.css) for values. Fonts are local. Primary source files are [consultation.css](../../design/offline-reference/site/css/consultation.css) and [consultation.js](../../design/offline-reference/site/consultation.js). [Shared surfaces](../../design/offline-reference/site/css/surfaces.css) apply that direction to the working catalogue.

| Role | Specification |
|---|---|
| Headings | Space Grotesk variable 300–700. Use 600 for work headings, tight spacing and compact leading. Reserve the largest scale for entry. |
| Body, navigation, forms | DM Sans variable 100–1000. Start at 16/24. Use 18/28 for patient reading. Keep long passages left aligned. |
| Time, references, values | DM Mono 400 or 500. Use tabular figures and keep the unit attached. Never set long clinical text in mono. |
| Ink and hierarchy | Ink #1b1b18, navy #1d2738, secondary #57534a, muted #6b655a. |
| Brand and evidence | Blue #2b4c7e for navigation, action and the selected source. Ice #e8edf5 for context. Sky #8faadb for decoration. |
| Ground | White work surface, paper #f6f4ee, light #f7f6f3 and dividers #dedad0. Separate information with alignment, spacing and fine rules. |
| Meaning | Amber #a6470a on #fdf1e3 for review, critical #b42318 on #fcebe9 for an explicit critical or withdrawal state. Pair each meaning with text. |

Keep the [original vector geometry](../../design/offline-reference/site/logos/etaye-logo.svg). Use its two supports and beam on entry or intentional replay. Use the small sign where evidence lands. Keep Lucide strokes consistent. Avoid repeating the mark on every row, unrelated gradients, nested cards, empty badges, decorative charts and explanatory filler. The entry portrait is fictional. It must never represent another patient.

## Continuity across page states

- Use the blue mast, white active tab, cabinet and practitioner context. The reference mast is 76 px desktop, 70 px compact and 60 px mobile. At 860 px and below switch to bottom navigation. Keep identity and primary content aligned during loading, failure and retry.
- Keep one dominant task per view. Reuse thin dividers and editorial headings. On the brief, align claims left and evidence right. At narrow widths open a sheet, trap focus appropriately and restore it to the initiating row on close. Reserve space for the bottom bar.
- The active citation alone owns the line. Moving from one pressure to the other changes the selected row while preserving shared source SRC-A-004. Show cited weight SRC-A-007-v1 separately from corrected v2. A newer measurement must never silently replace the cited record.
- Distinguish reported, observed, absent, unsupported and conflicting information. Show author, occurrence, recording and version where applicable. Explain missing support without guessing. Keep professional review, validation, publication, export and withdrawal separate.
- Keep the interface in French. Use concise verbs and explicit units. Synthetic fixtures are for design only. Preserve patient visibility rules, cabinet isolation, denied states and recovery paths across every variation.

## Motion and accessibility

Use the reference easing `cubic-bezier(.2,.8,.2,1)`. The logo assembles once. The active tab follows selection. The evidence curve connects the measured row and the source mark after layout. Recompute on font readiness and resize. Keep the same information with motion disabled. Preserve the system reduced-motion preference, manual setting, pause and exit. Never use animation as the sole status signal.

Check visible focus, logical order, Escape, return focus, labels, contrast and 200% zoom. Aim for 44 px controls and 48 px patient controls. Inspect 1440×1024, 1024×768, 390×844 and 320 CSS px, light and dark. The consultation establishes light mode. Dark variants need independent review. Print uses A4 and explicit text for every status.

## Runtime boundary

The shipped web token generator still consumes the [runtime table](runtime-tokens.md) and ADR-014 inputs. Preserve these until an authorized client story migrates tokens, licenses, generated CSS, visual baselines and tests together. Keep the compatibility typefaces out of V2. Track per-family work in [coverage.csv](coverage.csv).

## 14. Implementing the mockups without Figma

Aymen’s 2026-11-18 exception covers exact Figma-node availability for all 76 families. When unavailable, record the limit and the exact offline state, viewport, theme and snapshot digest used. Compare the node when access returns. This exception grants neither design approval nor development authorization. Follow [AGENTS.md](../../AGENTS.md) and the story registry. Record actual user approval separately for each scope.
