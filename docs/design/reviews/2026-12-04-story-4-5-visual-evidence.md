# Story 4.5 design review evidence

**Status.** Aymen approved the story-specific design principles A1, B1 and C1 on 2026-12-05 ([UD-147](../../planning-artifacts/decisions-assumptions.md#story-45-design-approval--2026-12-05)). Full family approval and implementation evidence remain tracked separately. This record covers the [Phase 0 review HTML](2026-12-04-story-4-5-phase0-review.html) and its references. The related [Phase 0 packet](../../implementation-artifacts/story-4-5-phase-0.md) describes the proposed behavior and future running-UI checks.

## Source verification

On 2026-12-04 the Figma API returned file version `2423528717189287238`, last modified `2026-11-19T10:39:25Z`. The table lists the source sections whose node properties and native desktop renders were inspected. The comments endpoint responded successfully and returned no comments directly scoped to these three parent sections. Existing approval status comes from [coverage](../coverage.csv).

| Source | Frames inspected | Approved story 4.5 scope |
| --- | --- | --- |
| [S-17](https://www.figma.com/design/vfh4BSnbRAbaDE1q0CyssL?node-id=30-19828) | `30:19829`, `30:20012`, `30:20295`, `30:20592`, `30:20889`, `30:21177`, `30:21460` | Keep exact author and date, and distinguish private draft, absence of submission, and dated clinician acknowledgement. |
| [S-27](https://www.figma.com/design/vfh4BSnbRAbaDE1q0CyssL?node-id=32-47553) | `32:47554`, `32:47690`, `32:47763`, `32:47903`, `32:48040`, `32:48181`, `32:48328` | Show saved and unsaved recovery separately in the neutral shell. Keep the abandoned authenticated draft hidden. |
| [I-05](https://www.figma.com/design/vfh4BSnbRAbaDE1q0CyssL?node-id=32-70958) | `32:70959`, `32:71356`, `32:71764`, `32:72150`, `32:72623`, `32:72796` | Use its editing and exit states for the patient's draft. Keep the clinician's source view read-only. |

The review uses the repository's [design system](../design-system.md), [tokens](../../../design/offline-reference/site/tokens/tokens.css), and the unchanged HTML specimens linked in the review. The references for the two recovery variants are S-02 for the neutral session return and S-25 for withdrawn access. The old S-27 session specimen remains available as a comparison in the review.

## Opened Chromium comparisons

The design review ran against the repository references at the M3 entry baseline in [continuation](../../continuation-archive.md). The reviewer opened these captures and checked shell continuity, state, focus indication and horizontal fit.

| Surface and state | Viewport and theme | Capture |
| --- | --- | --- |
| Review and S-27 empty | 1440 × 1024 light | [Desktop](2026-12-04-story-4-5-evidence/review-1440-clair.png) |
| Review and S-27 empty | 768 × 1024 dark | [Tablet](2026-12-04-story-4-5-evidence/review-768-sombre.png) |
| Review and S-27 empty | 320 × 844 light | [Narrow mobile](2026-12-04-story-4-5-evidence/review-320-clair.png) |
| Review and S-27 empty | 390 × 844 dark | [Mobile](2026-12-04-story-4-5-evidence/review-390-sombre.png) |
| S-17 long patient submission | 390 × 844 dark | [Practitioner shell](2026-12-04-story-4-5-evidence/S-17-longue-390-sombre.png) |
| S-27 field error | 390 × 844 light | [Patient shell](2026-12-04-story-4-5-evidence/S-27-erreur-390-clair.png) |
| I-05 abandon confirmation | 1440 × 1024 dark | [Modal](2026-12-04-story-4-5-evidence/I-05-annuler-1440-sombre.png) |
| S-02 session return | 390 × 844 dark | [Neutral session shell](2026-12-04-story-4-5-evidence/S-02-retour-390-sombre.png) |
| S-02 patient sign-in | 390 × 844 dark | [Sign-in](2026-12-04-story-4-5-evidence/S-02-patient-390-sombre.png) |
| S-25 withdrawn record link | 390 × 844 light | [Restricted patient view](2026-12-04-story-4-5-evidence/S-25-lien-retire-390-clair.png) |

Chromium checked 10 review viewport and theme combinations (1440, 1024, 768, 390 and 320 CSS px, in both themes), and 92 source combinations (23 linked specimens at 1440 and 390 CSS px in both themes). All links resolved, the keyboard selector and recorded decision panel worked, and these checks found no horizontal overflow. The selector remained focusable without horizontal overflow at 200% CSS zoom on a 640 CSS px viewport in both themes. Axe found no WCAG A/AA violations in the review shell at 390 CSS px in either theme. The Axe run excluded the specimen iframe. Measured review-shell foreground and link contrast over the page background were 14.87:1 and 7.42:1 in light, and 15.69:1 and 8.10:1 in dark. The input border ratios were 3.08:1 and 4.47:1. State-specific accessibility and real patient/practitioner interactions remain implementation verification.
