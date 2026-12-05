# Architecture views

[Explore the five interactive diagrams](https://aymenchaghoub.github.io/etaye/). From a local checkout, open [site/index.html](site/index.html) in a browser. Select **Live** in a diagram to animate its connections.

The diagrams use committed evidence from `fd80ef21f59df3016aec6454dc40af17a67e70e6` (5 December 2026). **Built** and **Partly** show the implemented scope for each element. The current views cover appointment booking, cancellation and attendance, V20 receipt expiry under forced RLS, and GitHub Actions delivery to restricted Azure staging with Neon. Story 4.5 has an approved design and awaits development authorization. The [architecture spine](../planning-artifacts/architecture/ARCHITECTURE-SPINE.md) and [ADRs](../decisions/README.md) define the target architecture. The [API guide](../contracts/README.md#runtime-coverage) and [D-34 delivery evidence](../implementation-artifacts/d34-phase0-packet.md#11-live-delivery-and-closure--2026-12-05) identify the features in service.

## Updating the diagrams

The editable Archify 3.2.0 candidates are in [sources](sources/). When a story merges or the plan changes, refresh the affected candidates against the new revision:

1. Move the **Built** or **Partly** status and its cited evidence for each node the change touches. The schema allows three sources per node and about 3.6 px per tag character, so keep one planning reference and the strongest code evidence. A statement the code now contradicts leaves the tag and the cards.
2. Run Archify's `finalize` for each changed candidate with `--repo-root` and `--quality showcase`. A rerun that reaches the browser check needs its own `--out-dir`.
3. Open the captures from `visual-check`, then copy the passed standalone HTML into [site](site/).
4. When the system view changes, refresh [overview.svg](overview.svg) with the viewer's **Export → SVG · Auto**. The root README uses this export for its light/dark preview.

The [publication workflow](../../.github/workflows/architecture-pages.yml) uploads only `site/` to GitHub Pages. It publishes from `main` after changes to the site or workflow, and supports a manual rerun. The site includes Archify’s [license and attribution](site/licenses/).
