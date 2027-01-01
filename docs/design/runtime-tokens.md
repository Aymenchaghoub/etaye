# Runtime compatibility tables

These generated tables describe the tokens consumed by the shipped client. Use [the design system](design-system.md) for all new mockups. Keep this bridge until an authorized client migration updates the generator, tests and font licenses together.

<!-- generated:colors:start -->
| Role (Figma name) | CSS variable | Light (`clair`) | Dark (`sombre`) | Use |
|---|---|---|---|---|
| `surface/fond` | `--fond` | `#efeeea` | `#0f1012` | Quiet framing: application background, top bar, navigation. |
| `surface/surface` | `--surface` | `#ffffff` | `#1a1c1f` | Work areas: main region, panels, fields, dialogs, drawers, secondary button. |
| `surface/surface-2` | `--surface-2` | `#f7f6f3` | `#222529` | Secondary surface: hover, disabled and read-only fills, skeletons. |
| `surface/papier` | `--papier` | `#f6f4ee` | `#17181a` | Reading and document areas, sign-in and patient shells, excerpts. |
| `texte/encre` | `--encre` | `#1b1b18` | `#ece9e1` | Primary text, primary button fill, selected tab underline, error border. |
| `texte/encre-2` | `--encre-2` | `#57534a` | `#aba69b` | Secondary text, labels, disabled text. |
| `texte/encre-3` | `--encre-3` | `#6b655a` | `#969189` | Meta text: dates, origins, source references. |
| `texte/encre-inverse` | `--encre-inverse` | `#f6f4ee` | `#1b1b18` | Text on the ink fill (primary button, toast, selected slot). |
| `filet/filet` | `--filet` | `#dedad0` | `#2e3136` | Hairlines and decorative borders: panels, dividers, table rows. |
| `filet/filet-controle` | `--filet-controle` | `#8c877c` | `#767b82` | Control borders (fields, secondary button), rails, 3:1 boundary. |
| `accent/accent` | `--accent` | `#2b4c7e` | `#8faadb` | Source marker, links, focus ring, validation fill, selected states. |
| `accent/accent-fond` | `--accent-fond` | `#e8edf5` | `#1d2738` | Accent wash: validated status, highlighted excerpt, information banner. |
| `accent/sur-accent` | `--sur-accent` | `#ffffff` | `#0f1012` | Text on accent fills. |
| `clinique/critique` | `--critique` | `#b42318` | `#ff8f85` | Critical status and withdrawal; never a computed risk category. |
| `clinique/critique-fond` | `--critique-fond` | `#fcebe9` | `#3b1613` | Critical wash (allergy block, critical banner). |
| `clinique/attention` | `--attention` | `#a6470a` | `#f5a524` | Warning, declared or discordant information, draft, to confirm. |
| `clinique/attention-fond` | `--attention-fond` | `#fdf1e3` | `#36260e` | Attention wash (banner, confirmation block). |
<!-- generated:colors:end -->

<!-- generated:typography:start -->
| Role | CSS class | Family | Size / line height | Weight | Letter spacing |
|---|---|---|---|---|---|
| `ui-titre` | `.ui-titre` | Atkinson Hyperlegible Next | 22 / 28 px | 500 | 0 |
| `ui-section` | `.ui-section` | Atkinson Hyperlegible Next | 16 / 24 px | 500 | 0 |
| `ui-corps` | `.ui-corps` | Atkinson Hyperlegible Next | 15 / 22 px | 400 | 0 |
| `ui-dense` | `.ui-dense` | Atkinson Hyperlegible Next | 14 / 20 px | 400 | 0 |
| `ui-libelle` | `.ui-libelle` | Atkinson Hyperlegible Next | 13 / 20 px | 500 | 0.13 px (0.01 em) |
| `meta` | `.meta` | Atkinson Hyperlegible Next | 12 / 16 px | 400 | 0 |
| `donnee` | `.donnee` | Atkinson Hyperlegible Mono | 14 / 20 px | 400 | 0 |
| `donnee-forte` | `.donnee-forte` | Atkinson Hyperlegible Mono | 14 / 20 px | 600 | 0 |
| `doc-titre` | `.doc-titre` | Source Serif 4 | 26 / 32 px | 500 | 0 |
| `doc-intertitre` | `.doc-intertitre` | Source Serif 4 | 18 / 28 px | 500 | 0 |
| `doc-corps` | `.doc-corps` | Source Serif 4 | 16 / 28 px | 400 | 0 |
| `patient-titre` | `.patient-titre` | Atkinson Hyperlegible Next | 28 / 36 px | 500 | 0 |
| `patient-corps` | `.patient-corps` | Atkinson Hyperlegible Next | 18 / 28 px | 400 | 0 |
| `patient-action` | `.patient-action` | Atkinson Hyperlegible Next | 18 / 24 px | 500 | 0 |
<!-- generated:typography:end -->

<!-- generated:scale:start -->
| Group | Tokens |
|---|---|
| Spacing (4 px base) | `--espace-1` 4px, `--espace-2` 8px, `--espace-3` 12px, `--espace-4` 16px, `--espace-5` 20px, `--espace-6` 24px, `--espace-8` 32px, `--espace-10` 40px, `--espace-12` 48px, `--espace-16` 64px |
| Radii | `--rayon-0` 0px, `--rayon-1` 4px, `--rayon-2` 8px, `--rayon-3` 12px |
| Strokes | `--trait-filet` 1px (Hairline), `--trait-focus` 2px (Focus ring), `--trait-erreur` 2px (Error border) |
| Targets | `--cible-soignant` 32px (Clinician touch target), `--cible-patient` 48px (Patient touch target) |
| Font stacks | `--font-texte` "Atkinson Hyperlegible Next", system-ui, sans-serif, `--font-donnee` "Atkinson Hyperlegible Mono", ui-monospace, monospace, `--font-document` "Source Serif 4", Georgia, serif |
<!-- generated:scale:end -->

<!-- generated:motion-effects:start -->
| Token | Value |
|---|---|
| `--courbe` | `cubic-bezier(0.22, 1, 0.36, 1)` |
| `--duree-retour` / `--duree-flottant` / `--duree-entree` | 140ms / 180ms / 320ms |
| `--ombre-flottant`, light | `0 8px 24px rgba(27,27,24,0.08), 0 0 0 1px rgba(27,27,24,0.10)` |
| `--ombre-flottant`, dark | `0 8px 24px rgba(0,0,0,0.40), 0 0 0 1px rgba(236,233,225,0.10)` |
<!-- generated:motion-effects:end -->

<!-- generated:icons:start -->
54 icons: `valide`, `brouillon`, `alerte`, `doute`, `patients`, `agenda`, `document`, `courrier`, `reglages`, `recherche`, `message`, `biologie`, `preparation`, `suite`, `fermer`, `ouvrir`, `imprimer`, `modifier`, `aujourdhui`, `historique`, `menu`, `deplier`, `precedent`, `retour`, `ajouter`, `deposer`, `telecharger`, `verrou`, `voir`, `relancer`, `sortie`, `compte`, `cabinet`, `bouclier`, `horloge`, `filtre`, `info`, `lien`, `interdit`, `horsligne`, `envoyer`, `comparer`, `liste`, `mesures`, `equipe`, `audit`, `ia`, `publier`, `retirer`, `remplacer`, `copier`, `supprimer`, `demo`, `cle`.
<!-- generated:icons:end -->
