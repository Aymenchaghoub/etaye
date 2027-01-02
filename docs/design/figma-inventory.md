# Étaye V2 · Figma

[Etaye team folder](https://www.figma.com/files/team/1657039625422600637/folder/723774756) · [File](https://www.figma.com/design/O4GwUkfsyGbprCJAuVu1CB)

## Coverage snapshot · 2027-01-02

Aymen confirmed the V2 direction, identity, navigation, brief and source tracing, clinical, patient, practice and system journeys. Keep these decisions. Approval of a journey does not certify every edge case. The outputs below await review.

Pages 03–10 group 434 state keys in 74 families. Their counts match the offline catalogue by family. A count cannot prove the correct role, content, keyboard return or transition. Page 11 contains interactive journeys and variations, so never count its frames as unique requirements. Page 10 retains the earlier 40 output states for comparison.

The remaining 22 catalogue keys have a different structure on pages 01–02. Reconcile them explicitly before closing coverage.

| Family | Reference keys | Checks still open |
|---|---|---|
| S-18 | brouillon, canal, louis, en-file, en-cours, relecture, valide, perime, echec | Verify the empty record, queue, running job, review, validation, outdated sources and failure against the exact clinician and version. |
| I-09 | source-src-a-001 through 006, 007-v1, 007-v2, 008, source-src-b-001, ouvert, allergie, indisponible | Compare with page 02’s declaration, correction, questionnaire, pressure and laboratory views. Check cabinet B isolation, unavailable sources, later-version retry and tablet return to the cited passage. |

Use [the state catalogue](../../design/offline-reference/site/index.html) and [story 5.3](../implementation-artifacts/story-5-3-phase-0.md) to verify behavior. Preserve quoted v1 and corrected v2 as separate records. Do not infer the existence of an exportable document from a failed job.

## Page 11 · output review

| Start | Scope | Test path |
|---|---|---|
| [A4](https://www.figma.com/proto/O4GwUkfsyGbprCJAuVu1CB/Etaye?page-id=19-12&scaling=scale-down&node-id=62-10073&starting-point-node-id=62-10073) | P-01, P-02, P-03. Nine variants, 25 editable sheets. | Select short, long or incomplete. Click through all pages to return. Long runs use 6, 8 and 5 pages respectively. Repeated stress material adds no clinical events. |
| [Exports](https://www.figma.com/proto/O4GwUkfsyGbprCJAuVu1CB/Etaye?page-id=19-12&scaling=scale-down&node-id=65-9490&starting-point-node-id=65-9490) | S-39 and I-19. 390, 1024, 1440 in both themes. | Toggle the brief appendix, page through the report, simulate creation and retry composition or font failure. When sources change, review the record or export the frozen brief with a printed warning. |
| [Mail](https://www.figma.com/proto/O4GwUkfsyGbprCJAuVu1CB/Etaye?page-id=19-12&scaling=scale-down&node-id=62-10862&starting-point-node-id=62-10862) | M-01 through M-05. Nine events, HTML and plain text, 320, 390, 1024 and 1440 in both themes. | Compare the subject, preheader, action and plain text. The protected-link screen is a simulation boundary. No message is sent. |

The selectors and “Scénarios” links are review controls outside the product. Keep paper light in dark previews. Sources are included by default. Export never publishes. In the patient scenario open only the published v2 projection. Deny unpublished, withdrawn and unauthorized content before showing any preview. Replacement points to the current publication. Withdrawal cannot reclaim a local copy. Recheck authorization on the server at download time during future implementation.

Figma checks cover native layer bounds, sample renders and interaction destinations. They do not prove generated PDF fidelity, grayscale, font embedding, reading order, email client compatibility, authentication or server permissions. Verify against [the output specifications](pdf-email-specifications.md) before sign-off. The [coverage table](coverage.csv) points to selectors for these ten families and retains the historical variant counts.

## Page 01 · initial consultation

The [logo manifest](figma/manifest.json) records provenance. Use the HTML for the exact interaction logic, automatic tour, focus, motion and fluid layout.

| View | Desktop | Mobile |
|---|---|---|
| Entry in November | [8:2](https://www.figma.com/design/O4GwUkfsyGbprCJAuVu1CB?node-id=8-2) | [8:3092](https://www.figma.com/design/O4GwUkfsyGbprCJAuVu1CB?node-id=8-3092) |
| Entry in September | [8:100](https://www.figma.com/design/O4GwUkfsyGbprCJAuVu1CB?node-id=8-100) | — |
| Day | [8:198](https://www.figma.com/design/O4GwUkfsyGbprCJAuVu1CB?node-id=8-198) | [8:3191](https://www.figma.com/design/O4GwUkfsyGbprCJAuVu1CB?node-id=8-3191) |
| Patient record | [8:364](https://www.figma.com/design/O4GwUkfsyGbprCJAuVu1CB?node-id=8-364) | [8:3351](https://www.figma.com/design/O4GwUkfsyGbprCJAuVu1CB?node-id=8-3351) |
| Brief and declarations | [8:622](https://www.figma.com/design/O4GwUkfsyGbprCJAuVu1CB?node-id=8-622) | [8:3816](https://www.figma.com/design/O4GwUkfsyGbprCJAuVu1CB?node-id=8-3816) |
| September note | [8:940](https://www.figma.com/design/O4GwUkfsyGbprCJAuVu1CB?node-id=8-940) | — |
| Cited weight | [8:1258](https://www.figma.com/design/O4GwUkfsyGbprCJAuVu1CB?node-id=8-1258) | [8:4128](https://www.figma.com/design/O4GwUkfsyGbprCJAuVu1CB?node-id=8-4128) |
| Correction | [8:1567](https://www.figma.com/design/O4GwUkfsyGbprCJAuVu1CB?node-id=8-1567) | [8:4431](https://www.figma.com/design/O4GwUkfsyGbprCJAuVu1CB?node-id=8-4431) |
| Systolic | [8:1872](https://www.figma.com/design/O4GwUkfsyGbprCJAuVu1CB?node-id=8-1872) | [8:4731](https://www.figma.com/design/O4GwUkfsyGbprCJAuVu1CB?node-id=8-4731) |
| Diastolic | [8:2182](https://www.figma.com/design/O4GwUkfsyGbprCJAuVu1CB?node-id=8-2182) | [8:5034](https://www.figma.com/design/O4GwUkfsyGbprCJAuVu1CB?node-id=8-5034) |
| Laboratory | [8:2492](https://www.figma.com/design/O4GwUkfsyGbprCJAuVu1CB?node-id=8-2492) | [8:5337](https://www.figma.com/design/O4GwUkfsyGbprCJAuVu1CB?node-id=8-5337) |
| Preferences | [8:2794](https://www.figma.com/design/O4GwUkfsyGbprCJAuVu1CB?node-id=8-2794) | — |
| Closed brief | — | [8:3593](https://www.figma.com/design/O4GwUkfsyGbprCJAuVu1CB?node-id=8-3593) |

After the initial Figma import the HTML gained a morning label, the mobile appointment-first order and clearer weight-version labels. Reconcile these text and layout changes at the next Figma pass.
