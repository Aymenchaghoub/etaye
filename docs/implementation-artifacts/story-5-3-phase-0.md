# Story 5.3 Phase 0: Inspect dated statement support

**Status.** The scope is decided: [UD-163](../planning-artifacts/decisions-assumptions.md#story-53-scope-arbitration--2026-12-23), 2026-12-23. The design is **not approved** and development is **not authorized**. The states and texts to approve are on the [local review page](../design/reviews/2026-12-23-story-5-3-phase0-review.html).

## Goal and revision

A practitioner opens the exact dated source behind a statement of the brief, and judges whether it supports the statement ([story](../planning-artifacts/epics/epic-5.md#story-53-inspect-dated-statement-support)).

Code revision read: `b02c981`. Read whole: the generated source file of the story and each line it left out. Opened beyond it: BR-012, D-25, D-28, D-42, D-49, D-62, D-89, D-90, stories 3.5, 6.3 and 6.4, the S-13, S-18, S-21 and I-09 reference states, the citation bench, and the code cited below.

## Rules that apply

- BR-012 ([rules](../planning-artifacts/business-rules.md)), with the scope of the mechanical checks added by UD-163. The story index forgot BR-012; it now lists it.
- UD-22 and UD-30: the brief is computed, stays DRAFT, is acknowledged by exact version, and is never validated or published. A flag does not block the acknowledgement.
- UD-31: a result is never a score and never labeled verified.
- UD-60: same shell and background in every state of S-18. Reference: the 5.2 specimen [`s-18-brouillon.html`](../design/reviews/2026-12-07-story-5-2-specimens/s-18-brouillon.html) (UD-152), content on `--surface`, brief text in the running layout of `apps/web/src/brief/brief.css`, both themes. Drawer reference: `design/offline-reference/site/ecrans/I-09/ouvert.html`.

## State of the code (verified observations)

API paths are under `apps/api/src/main/java/dev/aymen/etaye/`, Web paths under `apps/web/src/`.

| Subject | Observation |
|---|---|
| Citation text | `ai/service/BriefComposer.java:152` stores the composer's own text for a measurement, a result or an assertion. |
| Check | Not computed. The contract declares `mechanicalCheck` (`docs/contracts/openapi.yaml:10898`); `documents/dto/BriefResponses.java:27` does not return it. |
| Contradictions | `BriefComposer.java:83-97` finds one kind only: present against explicitly absent, for allergies, history and reported treatments. The sides and the citations have the same order, joined by ` / `. |
| Technical text | `BriefComposer.java:161-170` prints the UTC instant; `records/service/BriefEvidenceService.java:197-202` prints the raw concept code and a decimal point. The composer does not receive the practice time zone. |
| Preparation choices | Read from the immutable `preparation_submission.answers` (`BriefEvidenceService.java:126-177`). The source text omits them (`V23__bounded_clinician_briefs.sql:27-31`) and is cut at 5,000 characters. |
| Access to the answers | The policy of `preparation_submission` requires the setting `etaye.preparation_audience = 'CLINICAL'` (`V21__visit_preparation.sql:85-89`). `infrastructure/security/ClinicalScope.java:41` sets it. **`records/service/RecordEvidenceService.java:162-168`, which serves a source, uses a plain practice transaction and does not.** |
| Document file | None: no document table, no stored file, no served operation. |
| Drawer | None in the Web application. It already uses the React Aria `Modal` for dialogs. |

## Decided scope and technical consequences

**1. Check (1A).** Computed when the brief is read, inside the existing clinical transaction, from the cited revisions (at most 100 citations, read in bounded queries). Nothing is stored. Proposed order of the rule, one result per citation:

1. A later revision of the same source exists: `FLAG_SUPERSEDED`.
2. No text, a cut text, a cut statement or nothing comparable: `UNVERIFIED`.
3. A value, a unit, a date or a chosen answer is missing: `FLAG_VALUE_NOT_FOUND`.
4. A negation on one side only: `FLAG_NEGATION_MISMATCH`. A statement whose text is found word for word in the source has no negation flag.
5. Otherwise: `PASS_MECHANICAL`.

- The date is compared with the text or the event date of the revision. Both statement formats are read: the UTC instant of old versions and the practice time of new ones.
- 68,4 and 68.4 are the same value. 134 and 82 are both found in "134/82 mmHg".
- Contradiction: the statement is split on ` / `. If the number of parts differs from the number of citations, for example because a quoted text holds the same separator, each citation is `UNVERIFIED`. The citation excerpt is not used to find the side.
- A statement without a citation has no result.

**Later contradicting source: story 5.3 does not detect it.** BR-012 now limits `FLAG_SUPERSEDED` to corrections of the same source. The rest is [D-93](../planning-artifacts/deferred-work.md), to resolve in phase 0 of story 6.3.

**2. Chosen answers (2A).** The source response returns them apart from the text. Three cases must stay distinct:

- linked submission: answers shown, "Non renseigné" for a question left empty, and the check reads the full answers, not the cut projection;
- old source without a linked submission: text only, with a message;
- linked submission that the query does not return: an error, never presented as an old source. Without the clinical scope above, row security returns no row and no error, so this case needs its own test.

**3. Display (3A).** The I-09 drawer from S-18, without a preview. The brief always shows the count and its warning, and marks each flag and each unchecked citation. A missing result (older API during a deployment) counts as not checked. The in-place source of S-09 does not change.

**4. Text (4A).** The composer receives the practice time zone and writes the new text. Known labels are Poids, Pression systolique and Pression diastolique; another code stays as stored. All digits are kept. Old versions are not touched.

**5. Limit with M4.** `supportReview` stays `TO_REVIEW` and is not displayed. D-28 stays deferred.

**6. S-13 (6A).** Out of the story: [D-92](../planning-artifacts/deferred-work.md), to decide before the M6 demonstration.

**Contract changes to make in the story, all optional and read-only.** On a citation: `mechanicalCheck` (exists), the list of compared elements, the part of the statement compared. On a source: the chosen answers, the later revision. No migration is expected.

## Acceptance criteria and proof

| Criterion | Proof in 5.3 |
|---|---|
| AT-021-A | API tests for each result; browser journey: marker, exact version, focus back on the marker; assertion on the displayed words |
| AT-021-B | API tests: no text, cut text, replaced source, wrong value, negation, contradiction sides, old source, other practice, other record, missing clinical scope. UI: count, marks, denied and expired access remove the content |
| AT-021-C | S-18 and drawer captures at 1440×1024, 1024×768, 390×844 and 320 px, both themes; keyboard, Escape and focus; axe-core |

Moved, none removed:

| Part | New owner |
|---|---|
| A report cannot pass review merely because a citation exists | AT-025-B (6.3), AT-026-A (6.4) |
| S-21 captures and source inspection | AT-025-C (6.3) |
| S-13 states and captures | D-92, then the story that Aymen chooses |

## Measurement of a mechanical rule

A throwaway script, not kept in the repository. The first rule was written before scoring.

| Data | Result |
|---|---|
| 42 free-prose cases of the [citation bench](../test-artifacts/evidence-bench/README.md), cited revision read | 9 of 21 misleading statements flagged; 8 of 21 correct ones flagged by mistake |
| 17 lines modeled on the demo brief, first rule | 15 without a flag |
| Same 17 lines, with the word-for-word rule and the chosen answers | 17 without a flag |

The last figure was obtained on the lines that led to the change, so it is not independent evidence. One of the 17 lines has systolic and diastolic values swapped on purpose: **the check does not see it**, and the drawer says so.

## Blockers

- Design approval of the S-18 changes, the I-09 drawer and the texts T1 to T34 of the review page.
- Development authorization: a `[[story]]` entry, merged before any code.

## Risks

- "Found in the source" can be read as "correct". The count, the drawer and the absence of green or check marks work against it; the running UI must be read again with that question.
- Mistaken flags teach readers to ignore flags. The implementation needs a separate test set of brief statements, with a written limit on mistaken flags.
- First drawer of the application (D-49): layout, Escape and focus return are unproven.
- Order of deployment: a new Web with an old API must show "not checked", and an old Web must ignore the new fields.

## Not verified

- Figma was not opened (offline exception, section 14 of the [design system](../design/design-system.md)).
- No application build, test or running-UI capture was made. The page shows illustrations; states marked as constructed are not in the demo data.
- Keyboard and screen-reader behavior of the drawer.
