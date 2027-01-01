# Story 5.3 Phase 0: Inspect dated statement support

**Status.** The scope is decided: [UD-163 and UD-164](../planning-artifacts/decisions-assumptions.md#story-53-scope-arbitration--2026-12-23), 2026-12-23. The design is **approved** for this story only ([UD-165](../planning-artifacts/decisions-assumptions.md#story-53-design-approval--2026-12-23)), and development is **authorized** for this story only ([UD-166](../planning-artifacts/decisions-assumptions.md#story-53-development-authorization--2026-12-23)). The approved states and texts are the second version of the [review page](https://github.com/Aymenchaghoub/etaye/blob/ac74f7bf1b3c72b27c4a9bf7ce7120c850360a63/docs/design/reviews/2026-12-23-story-5-3-phase0-review.html).

## Goal and revision

A practitioner opens the exact dated source behind a statement of the brief, and judges whether it supports the statement ([story](../planning-artifacts/epics/epic-5.md#story-53-inspect-dated-statement-support)).

Code revision read: `b02c981`. Read whole: the generated source file of the story and each line it left out. Opened beyond it: BR-012, D-25, D-28, D-42, D-49, D-62, D-89, D-90, stories 3.5, 6.3 and 6.4, the S-13, S-18, S-21 and I-09 reference states, the citation bench, and the code cited below.

## Rules that apply

- BR-012 ([rules](../planning-artifacts/business-rules.md)), with the scope of the mechanical checks added by UD-163 and UD-164. The story index forgot BR-012; it now lists it.
- UD-22 and UD-30: the brief is computed, stays DRAFT, is acknowledged by exact version, and is never validated or published. A flag does not block the acknowledgement.
- UD-31: a result is never a score and never labeled verified.
- UD-60: same shell and background in every state of S-18. Reference: the 5.2 specimen [`s-18-brouillon.html`](https://github.com/Aymenchaghoub/etaye/blob/ac74f7bf1b3c72b27c4a9bf7ce7120c850360a63/docs/design/reviews/2026-12-07-story-5-2-specimens/s-18-brouillon.html) (UD-152), content on `--surface`, brief text in the running layout of `apps/web/src/brief/brief.css`, both themes. Drawer reference: `design/offline-reference/site/ecrans/I-09/ouvert.html`.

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

**1. Check (1A).** Computed when the brief is read, inside the existing clinical transaction, from the cited revisions (at most 100 citations, read in bounded queries). Nothing is stored. One citation has one result, the first that applies:

| Order | Result | Condition |
|---|---|---|
| 1 | `FLAG_VALUE_NOT_FOUND` | The comparison is possible, and a value, a unit, a date or a chosen answer is missing |
| 2 | `FLAG_NEGATION_MISMATCH` | The comparison is possible, and one side only has a negation; never when the statement text is found word for word |
| 3 | `FLAG_SUPERSEDED` | A later revision of the same source exists |
| 4 | `UNVERIFIED` | The comparison is not possible: no text, cut text, nothing comparable |
| 5 | `PASS_MECHANICAL` | Otherwise |

- When a later revision exists, the drawer always shows it and links to it, whatever the result. The brief shows one mark and counts one flag.
- The date is compared with the text or the event date of the revision. Both statement formats are read: the UTC instant of old versions and the practice time of new ones.
- 68,4 and 68.4 are the same value. 134 and 82 are both found in "134/82 mmHg".
- Free text is compared with the text of the revision that the reader sees. The projection of a preparation cuts it at 5,000 characters: the result is then `UNVERIFIED`, even if the submission holds the full text. A chosen answer is compared with the submission and is not affected by that cut.
- An unchecked citation carries its cause: no text, cut text, not comparable. A cut statement or an unlocated contradiction side is "not comparable", since the source itself is not cut.
- A statement without a citation has no result.

**Later contradicting source: story 5.3 does not detect it.** BR-012 now limits `FLAG_SUPERSEDED` to corrections of the same source. The rest is [D-93](../planning-artifacts/deferred-work.md), to resolve in phase 0 of story 6.3.

**2. Chosen answers (2A).** The source response returns them apart from the text. Three cases must stay distinct:

- linked submission: answers shown, "Non renseigné" for a question left empty, and the check reads the chosen answers from the submission; free text follows the cut rule above;
- old source without a linked submission: text only, with a message;
- linked submission that cannot be read, because of access or a failure: the error state of the drawer (T33), never the old-source message (T28). Without the clinical scope above, row security returns no row and no error, so the code must compare the link of the revision with the row it received.

**3. Display (3A).** The I-09 drawer from S-18, without a preview. The brief always shows the instruction to reread each source, then the count, and marks each flag and each unchecked citation. The later version opens in the same drawer, with no result and a button back to the cited version; focus moves to its heading, then back to the link. If the later version does not load, the same drawer shows the error (T33) and the retry button (T34), and the return button stays available (UD-165). A missing result (older API during a deployment) counts as not checked. The in-place source of S-09 does not change.

**4. Text (4A).** The composer receives the practice time zone and writes the new text. Known labels are Poids, Pression systolique and Pression diastolique; another code stays as stored. All digits are kept. Old versions are not touched.

**5. Limit with M4.** `supportReview` stays `TO_REVIEW` and is not displayed. D-28 stays deferred.

**6. S-13 (6A).** Out of the story: [D-92](../planning-artifacts/deferred-work.md), to decide before the M6 demonstration.

**Contract changes to make in the story, all optional and read-only.** On a citation: `mechanicalCheck` (exists), the cause of an unchecked result, the list of compared elements, the part of the statement compared. On a source: the chosen answers, the latest revision of the same source (identifier and number). No migration is expected.

## Rules to prove, one test each

| Rule | Test to write in the story |
|---|---|
| **Contradiction side.** The statement is never split on ` / `. The citation excerpt only locates the side; the side is the excerpt and the date that follows it. The evidence is the source revision. An excerpt that is cut, absent from the statement or present more than once gives `UNVERIFIED` | API: a patient text that contains ` / ` keeps the right side; a true excerpt with a different source text is flagged, which proves that the excerpt is not evidence; one case each for cut, absent and repeated |
| **Unreadable answers.** A linked submission that cannot be read gives the error T33, never T28 | API: a source read without the clinical audience, and a failed read, both answer an error; an old source without a link answers its text. Web: the error state shows T33 and no result |
| **Marker.** The clickable area is at least 24 by 24 px, the look does not change, neighbouring areas do not overlap, and focus returns to the marker on closing | Browser: computed size of the area, a click near its edge opens the drawer, capture compared with the approved marker, focus after the button, Escape and the close icon |
| **One result, in order** | API: each pair of simultaneous conditions gives the first of the order |
| **Corrected source always shown** | API and Web: element not found and later revision together show one result, the information and the link; the link has the number of the latest revision, tested with a third version |
| **Later version view** | Browser: no result, "not cited" heading, return button, focus kept in the drawer both ways. The later version fails to load: T33, T34 and the return button in the same drawer; retry then shows the version, and return shows the cited version with its result |
| **True cause of an unchecked citation** | API: one case per cause. Web: one text at a time, no repeated "no text" sentence |
| **Count** | Web unit: agreement for 0, 1 and several; the three parts add up to the total |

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

None since UD-166. The registry entry must be on `main` before any code.

Later, and separate: Aymen's approval of the captures of the running application. The illustrations do not replace them (UD-165).

## Risks

- "Found in the source" can be read as "correct". The count, the drawer and the absence of green or check marks work against it; the running UI must be read again with that question.
- Mistaken flags teach readers to ignore flags. The implementation needs a separate test set of brief statements, with a written limit on mistaken flags.
- First drawer of the application (D-49): layout, Escape and focus return are unproven.
- Order of deployment: a new Web with an old API must show "not checked", and an old Web must ignore the new fields.

## Not verified

- Figma was not opened (offline exception, section 14 of the [design system](../design/design-system.md)).
- No application build, test or running-UI capture was made. The page shows illustrations; states marked as constructed are not in the demo data.
- Keyboard and screen-reader behavior of the drawer.
