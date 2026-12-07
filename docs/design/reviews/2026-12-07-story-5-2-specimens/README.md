# Story 5.2 design specimens — differences from the reference

These 24 static pages (`s-18-*`, `s-40-*`, `i-14-*`) are derived from the committed [offline reference](../../../../design/offline-reference/README.md) states of S-18, S-40 and I-14 by literal text and action changes. They apply the story 5.2 scope choices A1, B1 and E1 of [UD-151](../../../planning-artifacts/decisions-assumptions.md#story-52-scope-arbitration--2026-12-07). The reference files are not modified. Every link that does not point to another specimen still opens the reference, so source previews are the reference ones. Everything is synthetic.

They are **specimens, not approved design and not implementation**. Aymen's design approval, the development authorization and the running-UI approval stay separate and pending. Open them from the [review page](../2026-12-07-story-5-2-design-review.html).

Shell, background, width, annotation layout and tokens are those of the reference (practitioner shell on `fond` navigation and `surface` content, [continuity rule](../../design-system.md#continuity-across-page-states)). No style was added.

## S-18 (derived from the S-18 states)

| Specimen | Source state | Changes |
| --- | --- | --- |
| `s-18-brouillon` | `brouillon` | Remove "Relire phrase par phrase" and "Exporter en PDF". Add "Marquer comme lu" and a sentence saying that it is neither a clinical validation nor a publication. Add the axis "Lecture: Non lu". Rename the axis "Sources" to "Fraîcheur: Dossier inchangé depuis le calcul". Replace "consultation précédente" by "depuis le rendez-vous terminé du 20/10/2026" (choice E1). "Brouillon généré · à relire" becomes "Brouillon calculé · à marquer comme lu". |
| `s-18-lu` | `brouillon` | As above, without the button. The axis shows the reader, the time and the exact version. The note says the mark attests a reading. |
| `s-18-perime` | `perime` | As `brouillon`, with the banner "Dossier modifié depuis le calcul". The brief can still be marked as read; freshness is recorded with the reading. |
| `s-18-lu-perime` | `perime` | The reading of version 1 stays recorded, with the mention that the record changed afterwards. |
| `s-18-long` | `brouillon` | A long statement that infers nothing from the patient declaration, and a line for a measurement recorded in two units, kept as two series with "Non comparables". The second unit is a limit case invented for the stress test, not a dataset value. |
| `s-18-chargement` | `brouillon` | New state: actions removed, a status banner and loading placeholders in place of the content. |
| `s-18-louis` | `louis` | "aucune consultation précédente" becomes "aucun rendez-vous terminé précédent". No "changes" section. |
| `s-18-en-file`, `s-18-calcul` | `en-file`, `en-cours` | Same text changes as `brouillon`. "Génération en cours" becomes "Calcul en cours". |
| `s-18-echec` | `echec` | "Le service de génération n'a pas répondu dans le délai prévu" becomes "Le calcul n'a pas abouti dans la limite de sécurité prévue". Remove "Réessayer" (task retry belongs to story 5.4) and the provider timeout code and name. |

The restricted state reuses the S-36 forbidden reference and the expired state reuses S-38. Both are unchanged and not copied.

Removed from the reference and not carried: the states `relecture` (IN_REVIEW) and `valide` (VALIDATED), because a brief has no review lifecycle (UD-22).

## S-40 (derived from the S-40 states)

States: `liste`, `detail`, `en-file`, `en-cours`, `doublon`, `echec`, `annule`, `quota`. Changes: "Fixture déterministe de démonstration" becomes "Composeur déterministe · sans fournisseur de modèle"; the failure text matches `s-18-echec`; "Réessayer" is removed; "une tâche terminée produit un brouillon à relire" becomes "à marquer comme lu"; "Génération" becomes "Calcul" or "demandes" where it named a provider call. Not carried to 5.2: `source-modifiee` and `louis-en-file` (changed sources and failures belong to story 5.4).

## I-14 (derived from the I-14 states)

States: `ouvert`, `existant`, `doublon`, `erreur`, `louis`, `quota`. Changes: the source list reads "Sources datées retenues par le serveur · 6 · lecture seule" and the closing sentence says that the sources are not chosen by the user and that existing versions stay unchanged. The behind-the-dialog page carries the S-18 changes. The `erreur` dialog keeps its resend button: it resends the same request and creates no duplicate.

## What was opened

Opened in Chromium on 2026-12-07 from a local server: `s-18-brouillon`, `s-18-lu-perime`, `s-18-long` (dark theme), `s-18-chargement`, `s-18-echec`, `s-40-en-file` and `i-14-existant`, at the default pane width, and the review page itself at 375 px. The other states were checked only by the text audit that looked for leftover review, validation, export and provider wording. Tablet and 320 px renderings of every state, keyboard focus and axe-core were not run; they belong to the running-UI evidence of the implementation.
