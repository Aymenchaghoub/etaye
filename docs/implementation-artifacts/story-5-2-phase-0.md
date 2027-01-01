# Story 5.2 Phase 0 — Generate a bounded clinician brief

**Status — 2026-12-07.** Documentary preparation only. This packet grants no development authorization (the delivery rules say a packet never does). Story 5.2 is absent from `authorized_stories` in `_bmad/custom/config.toml` and `development_authorized` stays false. No design for S-40 and I-14 is approved, and the approved S-18 reference conflicts with decisions UD-22 and UD-30 (section 6). Aymen answered the seven arbitration points (A to G, section 9) with the recommended options on 2026-12-07 ([UD-151](../planning-artifacts/decisions-assumptions.md#story-52-scope-arbitration--2026-12-07), scope only). Aymen then approved the design of S-18 (changed states), S-40 and I-14 within story 5.2 on 2026-12-07 ([UD-152](../planning-artifacts/decisions-assumptions.md#story-52-design-approval--2026-12-07), design only). The development authorization and the later running-UI and merge approvals of section 10 are still pending and separate. The [local review page](https://github.com/Aymenchaghoub/etaye/blob/ac74f7bf1b3c72b27c4a9bf7ce7120c850360a63/docs/design/reviews/2026-12-07-story-5-2-phase0-review.html) shows the current and proposed states and the explicit choices.

Qualification of every point: **User decision** (UD), **Verified observation** (checked in the repository on 2026-12-07 at `747abdc`), **Proposal**, **[ASSUMPTION]**, **To verify**.

## 1. Story and goal

Source: [epic 5, story 5.2](../planning-artifacts/epics/epic-5.md#story-52-generate-a-bounded-clinician-brief) (revision `5ba958c`, 2026-11-17).

- **Story.** As a practitioner, I want a bounded clinician brief of changes, gaps and contradictions that I can acknowledge version by version, so that preparation is fast and sourced and the brief is never mistaken for validated or publishable content (UD-22).
- **Requirements and rules.** FR-011, FR-013. BR-011 (with BR-008, BR-012, BR-014 and BR-017 for the pieces it reuses). Journey J-02.
- **Design.** S-18, S-40, interaction I-14. Acceptance test design AT-020-A, B and C.
- **Delivery.** Increment 1, milestone M3, sequence D-34 (closed) → 4.5 (merged, [PR #180](https://github.com/Aymenchaghoub/etaye/pull/180)) → **5.2** → 5.3 → 5.4 → 5.1. Dependencies 3.2, 3.3 and 10.1 are merged (the story index lists `dependsOn` 3.2, 3.3, 10.1; 4.5 precedes 5.2 in the delivery order).
- **Deferred parts (do not build).** Optional AI rephrasing of the brief and any real model provider → increment 4 (D-26). Also outside this story by the owning stories: PDF export P-01 (8.1, D-27, increment 2), the source drawer and mechanical-check display (5.3), failed-task and changed-source handling (5.4), report and explanation review (6.x).
- **Audience.** Clinician only. A brief is never validated and never published (UD-22, BR-012, BR-013).

## 2. Gates (verified 2026-12-07)

| Gate | State | Evidence |
| --- | --- | --- |
| BMAD authorization | **Absent.** | `development_authorized = false`; `authorized_stories` lists 25 entries (the last two are "D-34" and "4.5") and not "5.2" (default deny). |
| Design approval | **Pending.** | S-18 `Approved by Aymen` (UD-46, 2026-11-20) with reservations in `exceptions`; S-40 and I-14 `Ready for design`, `Not approved` ([coverage](../design/coverage.csv), `d04fae6`). |
| Dependencies | Satisfied. | 3.2, 3.3, 10.1 and 4.5 merged; D-34 closed ([delivery order](../planning-artifacts/story-delivery-order.md)). |
| Named exception for Figma | In force (2026-11-18). | [Design system, section 14](../design/design-system.md#14-implementing-the-mockups-without-figma). The HTML reference snapshot `d2f0800e275c` replaces the exact Figma node. It authorizes no development and approves no design. |

## 3. Sources consulted in full and their revisions

Read on 2026-12-07 from `main` at `747abdc`. The revision is the last commit touching the file.

| Source | Revision | Used for |
| --- | --- | --- |
| [Epic 5](../planning-artifacts/epics/epic-5.md) | `5ba958c` | Story text, AT-020-A to C, neighbouring stories 5.1, 5.3, 5.4 |
| [PRD](../planning-artifacts/prd/prd.md) | `86019eb` | FR-011, FR-013, FR-014, scope boundaries |
| [Business rules](../planning-artifacts/business-rules.md) | `a194d8e` | BR-008 section state, BR-009 series rule, BR-011 composer, BR-012 brief lifecycle, BR-014 freshness, BR-015 |
| [Access matrix](../planning-artifacts/access-matrix.md) | `86019eb` | Clinician brief row, AI task row |
| [Architecture spine](../planning-artifacts/architecture/ARCHITECTURE-SPINE.md) | `86019eb` | AD-2, AD-3, AD-5 to AD-8, AD-10 |
| [Data model](../planning-artifacts/data-model.md) and [data dictionary](../planning-artifacts/data-dictionary.md) | `bffafbd`, `a194d8e` | ClinicalDocument, DocumentVersion, ReviewEvent, ProcessingTask, SourceSnapshot |
| [OpenAPI](../contracts/openapi.yaml) and [README](../contracts/README.md) | `2a0b56a` | `requestGeneration`, task and document operations, error codes |
| [Design system](../design/design-system.md) | `21b51b5` | Tokens, shells, UD-60 continuity, section 14 |
| [Screen catalog](../design/screen-catalog.md), [interaction catalog](../design/interaction-catalog.md), [coverage](../design/coverage.csv) | `bffafbd`, `a194d8e`, `d04fae6` | S-18, S-40, I-14 specifications and approval state |
| [Test strategy](../test-artifacts/test-strategy.md) | `c6c6a49` | Layers, scenarios 3 and 10, evidence rules |
| [Deferred work](../planning-artifacts/deferred-work.md) | `fd80ef2` | D-26, D-27, D-42, D-55, D-61, D-65, D-66, D-69, D-84 |
| [AI specification](../planning-artifacts/ai-specification.md), [functional specification](../planning-artifacts/functional-specification.md), [roadmap](../planning-artifacts/roadmap.md), [decision register](../planning-artifacts/decisions-assumptions.md) | `5ba958c`, `86019eb`, `bffafbd`, `d04fae6` | UD-16, UD-22, UD-30, UD-31, UD-37, UD-46, DF-1, DF-15, DF-16 |
| [Story index](../planning-artifacts/epics/story-index.json), [delivery order](../planning-artifacts/story-delivery-order.md), [ADR-011](../decisions/ADR-011-delivery-order-and-milestones.md), [ADR-015](../decisions/ADR-015-idempotency-receipt-lifecycle.md) | `cddd6f6`, `d04fae6`, `abb0c56`, `fd80ef2` | `dependsOn`, M3 order, receipt targets |
| Dependency records [3.2](story-3-2-implementation-record.md), [3.3](story-3-3-implementation-record.md), [10.1](story-10-1-implementation-record.md), plus [4.5 Phase 0](story-4-5-phase-0.md) | `f57ab54`, `9b86490`, `8afd51c`, `d04fae6` | What exists in code, what the preparation projection provides |
| Code at `747abdc` (migrations V1 to V21, `apps/api` modules, `apps/web/src`) | `747abdc` | Verified observations in section 7 |

Effect on the acceptance criteria: the epic carries no stored assumptions beyond A-01 to A-12. The verified observations of section 7 change what AT-020 can assert, notably the watermark (G-01), the citation target (G-02) and the review-route guard (G-08).

## 4. Governing rules (summary, not a substitute for the sources)

- **Composer (BR-011, UD-30).** The content of a CLINICIAN_BRIEF is computed by a deterministic, side-effect-free composer from structured facts at the record watermark. Sections are changes since the previous visit, contradictions between dated assertions, and explicit gaps. Each statement carries its citation by construction. An AI task may only rephrase a brief later (D-26) and can never add a fact. The server derives the manifest and rejects a client-chosen subset.
- **Lifecycle (BR-012, UD-22).** A brief stays DRAFT. A practitioner holding CLINICAL_WRITE appends an ACKNOWLEDGED event for one exact version (who, when, version counter, record watermark). Review, change request and validation return 422 `BRIEF_NOT_REVIEWABLE`; acknowledgement of another purpose returns 422 `NOT_A_BRIEF`; the brief is ineligible for publication. Editing after an acknowledgement requires a new one and keeps the earlier one in history.
- **Freshness (BR-014).** For a brief STALE is a banner with the changed sources and a regeneration suggestion. It does not block acknowledgement and is recorded with it.
- **Missing data (BR-008).** The section state of allergies, history and reported treatments is derived by the one pure rule of story 3.2, which the brief reuses. NOT_RECORDED, UNKNOWN, NOT_ASKED and CONFLICTING never read as absence or normality.
- **Series (BR-009, UD-71).** A series is the exact stored concept plus the exact stored unit. The composer converts nothing and never merges two spellings (D-66).
- **Access (access matrix).** Clinician-only. Read, generate, edit draft and acknowledge need current CLINICAL_READ or CLINICAL_WRITE in the practice with record ownership. Administrator and scheduler grant nothing. A patient never sees it.
- **Concurrency and idempotency (AD-7, AD-8, ADR-015).** Mutable aggregates use `If-Match` (412 stale, 428 missing). Generation uses `Idempotency-Key` bound to account, practice, operation and body hash; same key and body returns the same task, a changed body conflicts. Leased jobs are fenced so a late worker cannot commit. A retry or regeneration never overwrites a corrected or acknowledged version.

## 5. Contract, data and architecture sections engaged

| Area | What exists | Reference |
| --- | --- | --- |
| Operations in the contract (103) | `requestGeneration` (POST /practices/{practiceId}/tasks, 202 Task, `CLINICAL_WRITE`), `listProcessingTasks`, `getProcessingTask` (`AUTHORIZED_TASK_READER`), `cancelProcessingTask`, `retryProcessingTask` (`AUTHORIZED_REQUESTER`), `listDocumentVersions`, `getDocumentVersion`, `acknowledgeBrief` (`CLINICAL_WRITE`, `If-Match`), `submitDocumentForReview`, `requestDocumentChanges`, `validateDocumentVersion`, `createDocumentDraft`, `editDraftVersion`, `deriveNewDraft` | [OpenAPI](../contracts/openapi.yaml) |
| Request shape | `Generation` requires `recordId`, `purpose` and an integer `recordRevision`. `sourceRevisionIds` is forbidden for CLINICIAN_BRIEF. | schema `Generation` |
| Response shapes | `Task` (status QUEUED, RUNNING, SUCCEEDED, FAILED, CANCELLED, attempt 0 to 3, `resultId`, `failureCode`). `DocumentVersion` (status, freshness, `humanContent`, `generatedBaseline`, `citations` up to 100, `sourceSnapshotHash`, `acknowledgedBy`, `acknowledgedAt`). `Citation` targets a `sourceRevisionId`. | schemas `Task`, `DocumentVersion`, `Citation` |
| Error codes | `BRIEF_NOT_REVIEWABLE`, `NOT_A_BRIEF`, `TASK_QUOTA_EXCEEDED` (429), `IDEMPOTENCY_CONFLICT`, `STALE_VERSION`, `PRECONDITION_REQUIRED`, `PUBLICATION_INELIGIBLE` | [README](../contracts/README.md#business-error-codes) |
| Tables | Documented but absent: ClinicalDocument, DocumentVersion, ReviewEvent, ProcessingTask, SourceSnapshot. Implemented: `patient_record` (with `record_revision`), `source_revision`, `clinical_assertion`, `measurement`, `lab_result`, preparation tables (V21), receipts with typed targets `PREPARATION`, `DOCUMENT_VERSION` and `PROCESSING_TASK` (V20). | [data dictionary](../planning-artifacts/data-dictionary.md), V9, V11, V13, V20, V21 |
| Architecture | `documents` owns authored content and versions, `ai` owns jobs, `records` owns facts and sources (AD-2). PostgreSQL-backed leased jobs, no broker (AD-8). | [spine](../planning-artifacts/architecture/ARCHITECTURE-SPINE.md) |

**Verified observation.** `apps/api` has no `documents`, `ai` or `consultations` module yet: no brief, task or document-version operation is served. D-69 counted 23 of 100 declared operations as served when it was written; the contract now declares 103. The web client has no brief code (`apps/web/src` has `auth`, `demo`, `isolation`, `patients`, `preparation`, `record`, `scheduling`).

## 6. Design state of the cited families

Method: the tracker row, the catalog entry, the offline reference states under `design/offline-reference/site/ecrans/` and the roadmap design follow-ups. Figma was not opened; the named exception (design system, section 14) applies and the reconciliation with Figma remains pending.

### 6.1 S-18 — Sourced pre-visit brief (CORE)

- **Tracker (Verified observation).** `Approved by Aymen` on 2026-11-20 on the CORE review page, batch answer "APPROUVÉE" with no remark (UD-46). The tablet and mobile columns say the primary state only; `exceptions` still reads "Documented desktop findings corrected; full responsive/component/token/prototype review … remain pending".
- **Conflict (Verified observation).** The reference states are `brouillon`, `en-file`, `en-cours`, `echec` (task AI-A-002, `PROVIDER_TIMEOUT`), `louis` (no prior visit), `perime`, `relecture` (IN_REVIEW) and `valide` (VALIDATED). Actions include "Relire phrase par phrase", "Exporter en PDF", "Créer une nouvelle version" and "Réessayer". No state offers "marquer comme lu". The catalog row still lists DRAFT, IN_REVIEW, VALIDATED and "submit/review; export P-01". Roadmap follow-ups DF-1 (replace the review states by DRAFT, an acknowledged marker and a freshness banner), DF-15 (a computed brief has no provider timeout; the action becomes a recalculation) and DF-16 (show the mechanical-check result) are open. UD-46 approved the reference as shown, which predates their application. User decisions UD-22 and UD-30 take precedence over the reference.
- **Proposal.** Keep the approved shell, annotation layout and reading width. Replace the lifecycle states as in decision A. Required evidence (AT-020-C, CORE) is in section 8.
- **Shell pinned for UD-60 (Verified observation).** Practitioner shell `.etaye-app`: navigation on `fond`, content on `surface`, top bar 56 px, page width capped at 1440 px, 6:2 annotation identity. All states of S-18 stay in this shell. Expiry moves to the neutral session screen S-38 and removes the brief. The restricted state reuses S-36 inside the practitioner shell [Proposal].

### 6.2 S-40 — AI processing activity and task detail (SAMPLED)

- **Tracker.** `Ready for design`, `Not approved`; 12 desktop states structurally verified, no visual comparison.
- **Reference states.** `liste`, `detail`, `en-file` (QUEUED, cancel), `en-cours` (no completion percentage), `termine` (completion after navigation), `doublon`, `echec` (`PROVIDER_TIMEOUT`, retry), `annule`, `quota`, `source-modifiee`, `louis-en-file`, `canal`.
- **Alignment needed (DF-15).** Provider timeout and provider wording assume a model call. A computed brief has none. The failure state needs a neutral cause (safety deadline, lease lost, composer error) that does not name a provider, and the `source-modifiee` state belongs to the staleness work of story 5.4.

### 6.3 I-14 — Generate or regenerate draft (SAMPLED)

- **Tracker.** `Ready for design`, `Not approved`; 6 desktop states structurally verified.
- **Reference states.** `ouvert`, `existant`, `doublon`, `erreur`, `louis`, `quota`.
- **Catalog.** Dialog "Générer un brouillon sourcé" with purpose, selected dated inputs, missing or contradictory warnings, existing draft notice; primary "Générer un nouveau brouillon". For a brief the **selected inputs** field contradicts BR-011 (the server derives the manifest and rejects a client subset). The dialog must show the derived manifest read-only [Proposal].

### 6.4 Reused approved families

S-17 (running UI approved under UD-149 and UD-150 within story 4.5) is the entry and the source of the patient report. S-09 and S-10 carry the approved source disclosure of story 3.2 that a citation label can link to until 5.3. S-36 and S-38 are the approved forbidden and expired-session screens. I-15 (CORE) is the edit interaction, owned by 6.3 for reports.

## 7. Gaps and open questions

| ID | Point | Qualification | Effect |
| --- | --- | --- | --- |
| G-01 | The record watermark is not maintained. `patient_record.record_revision` starts at 1; no code increments it (the 3.1 record states that nothing reads it yet). Story 4.5 submissions do not touch it. `source_revision`, assertions, measurements and lab results have no runtime write path. | **Verified observation** | BR-011 derives the manifest from it and BR-014 defines staleness by it. Decision C. |
| G-02 | Patient reports are not citable sources. The seed stores SRC-A-005 as a `PATIENT_PREPARATION` source revision. The 4.5 implementation stores submissions in `preparation_submission` only, with no `source_revision` reference (V21, `PreparationService`). The runtime role holds `SELECT` only on `source_revision`. `Citation` targets a `sourceRevisionId` only. | **Verified observation** | A brief cannot cite a real patient report. Decision D. |
| G-03 | Execution model. The contract, the epic and the AI specification run the brief as an asynchronous task (202), while UD-30 and DF-15 say the brief is computed and has no provider timeout. AT-020-B still lists quota, duplicate, timeout and cancellation. | **Verified observation** | Decision B. |
| G-04 | The reference designs of S-18, S-40 and I-14 predate UD-22, UD-30 and UD-31 (section 6). | **Verified observation** | Decision A. Specimens must be produced and approved. |
| G-05 | "Changes since the previous visit" has no defined baseline. No consultation exists until 6.1. The synthetic dataset has consultations CONS-A-001 and a 14 September consultation as evidence, not as a record entity. | **Verified observation**; baseline **Proposal** | Decision E. |
| G-06 | `listDocumentVersions` (GET /practices/{practiceId}/records/{recordId}/document-versions) is record-scoped and cursor-paginated but has no `purpose` filter, so a brief screen would receive reports and explanations as well. `createDocumentDraft` accepts `purpose` CLINICIAN_BRIEF with client-authored `humanContent`, which contradicts a server-composed brief. | **Verified observation** | Additive contract work, section 11. |
| G-07 | The content of a brief has no structure in the contract: one string up to 50,000 characters plus up to 100 citations. A statement has no kind (SOURCE_FACT, CONTRADICTION, MISSING_INFORMATION per the AI specification). A gap or an omission has no source to cite, while `Citation` requires one. The 100-citation cap makes the brief "bounded" by contract, and the story title says bounded. | **Verified observation**; shape **Proposal** | Contract shape, section 11. Bounds in section 12. |
| G-08 | AT-020-B requires `BRIEF_NOT_REVIEWABLE` on review and validation requests, but `submitDocumentForReview`, `requestDocumentChanges` and `validateDocumentVersion` are not served. No non-brief document can exist before 6.2. | **Verified observation** | Serve the three routes guard-first in 5.2 [Proposal]; decision F. |
| G-09 | The delivered acknowledgement history is current-version only: `DocumentVersion` carries `acknowledgedBy` and `acknowledgedAt`, while BR-012 keeps earlier acknowledgements and records version counter, watermark and freshness. | **Verified observation** | Additive field for the history. |
| G-10 | Where S-18 is entered. S-06 belongs to 5.1 (later) and the S-09 brief panel and timeline events are deferred under D-61. | **Verified observation** | Decision G. |
| G-11 | The CORE evidence of AT-020-C cannot be met with what exists: tablet and mobile captures cover the primary state only, and no loading or restricted state was captured. | **Verified observation** | Evidence plan, section 8. |
| G-12 | The configured quota values (20 requests per practice per day, one active task per record and purpose, 30 s deadline) are working targets of the AI specification, not decisions. | **[ASSUMPTION]** | Set at implementation, tested with low values. |
| G-13 | Whether the brief acknowledgement requires an active same-practice practitioner profile, as the 4.5 acknowledgement does. | **Proposal** by analogy; **To verify** with the access-matrix rule "active membership and practitioner profile" | Default D-3 below. |
| G-14 | Task read and cancel rights. The contract names `AUTHORIZED_TASK_READER` and `AUTHORIZED_REQUESTER` without a definition. BR-011 says "requester or authorized practitioner". | **Proposal** | Default D-1 and D-2 below. |
| G-15 | Demo reset and staging delivery. New tables must be restored or truncated by the reset function, and the migration must pass the expand-only gate (D-84 option P1: no artificial non-additive migration). | **Verified observation** | Impact, section 11. |

### Defaults proposed unless Aymen objects

- **D-1.** A task is readable by any practitioner with CLINICAL_READ on the record in the practice (practice-wide clinical model, A-03). Any other actor receives the established `403` or existence-hiding `404`.
- **D-2.** Cancel is offered to the requester or any CLINICAL_WRITE practitioner of the practice while the task is QUEUED (UD-151 F1: cancellation in the queue). The in-process composer runs for a bounded short time, so no cancel control is shown while RUNNING; a result that arrives after a cancellation is still discarded and tested.
- **D-3.** Brief acknowledgement requires current CLINICAL_WRITE, an active same-practice practitioner profile and record access, with `If-Match` on the exact version.
- **D-4.** The composer applies no clinical threshold, trend interpretation, risk score, normality label or recommendation. A reference interval flag stays informational as BR-009 says. Two units of one concept are two series with no cross-unit change statement and an explicit "not comparable" gap.
- **D-5.** A brief of a record with a CONFLICTING section lists both statements oldest first and states the conflict; it resolves nothing (BR-008).
- **D-6.** Generation and acknowledgement write one audit event each in the same transaction. A task success sends no patient notification and no email (S-40 rule).
- **D-7.** Duplicate request: while a task for the same record and purpose is active, a request with another key returns that task (no second one). Same key and body returns the same task. Changed body with the same key is `IDEMPOTENCY_CONFLICT`.

## 8. Required evidence (AT-020-C and the strategy)

**S-18, CORE.** Open captures at 1440×1024, 1024×768 and 390×844 with 320 CSS px reflow, long French content, keyboard focus, and the failed, loading and restricted states, in light and dark themes (UD-60), compared with the approved reference and the approved specimens, kept as separate visual evidence. States to cover: no prior visit, insufficient sources, queued or computing, draft, read-marked, stale, failed or limited, restricted (403), expired session (S-38), CONFLICTING allergy, missing sections, mixed units, long statements.

**S-40 and I-14, SAMPLED.** Functional assertions and automated axe-core checks for every state, plus opened desktop and mobile captures for a subset sampled by risk (8 to 10 screens across all sampled families, at two widths, UD-37). Proposed sample: S-40 detail (RUNNING), S-40 list with a duplicate, S-40 quota, I-14 first generation, I-14 regeneration with an existing draft, I-14 quota, I-14 request not sent.

Functional evidence is separate from visual evidence. The running UI is compared at matching viewports before the implementation review, and Aymen approves the running UI separately.

## 9. Arbitration requested — design and scope (A to G)

**Decided 2026-12-07 (UD-151): A1, B1, C1, D1, E1, F1, G1.** The seven defaults D-1 to D-7 stand. Each point has a recommendation (first option). The [review page](https://github.com/Aymenchaghoub/etaye/blob/ac74f7bf1b3c72b27c4a9bf7ce7120c850360a63/docs/design/reviews/2026-12-07-story-5-2-phase0-review.html) shows the same choices with the current and proposed states. Aymen answers in French, for example "A1, B1, C1, D1, E1, F1, G1".

| Point | Question | Options |
| --- | --- | --- |
| **A. S-18 states and actions** (DF-1, DF-16) | How does the approved reference change for UD-22? | **A1** Keep the approved shell and layout. Draft with "Marquer comme lu", a read marker with author, date and version, a stale banner that still allows reading it, and no review, validation, new-version or PDF action. **A2** Same, plus a visible disabled "Exporter en PDF" that names story 8.1. |
| **B. Execution** (DF-15) | Is the brief an asynchronous task or a synchronous recalculation? | **B1** Keep `requestGeneration` (202 Task): an in-process deterministic composer runs under the existing lease, quota and idempotency machinery, so S-40 and AT-020-B keep their meaning. The deadline is a defensive safety bound, not a provider timeout. **B2** Synchronous recalculation that returns the DocumentVersion (a contract change; S-40 and the task states leave this story). |
| **C. Record watermark** | How is `record_revision` defined? | **C1** A maintained counter that advances in the same transaction as every evidence insert (source revision, assertion, measurement, lab result, preparation submission), enforced in the database so a later writer cannot forget it; an additive migration retrofits 4.5. **C2** A watermark derived on read from the immutable evidence tables, with no write-path coupling. |
| **D. Patient reports as sources** | How does a brief cite a real patient submission? | **D1** The 4.5 submission commit also writes an immutable `PATIENT_PREPARATION` source revision, in the same `records` transaction, through one narrow insert path; additive migration with a backfill of existing synthetic submissions and an updated reset. **D2** Extend `Citation` with a typed target (source revision or preparation submission), an additive contract change that 5.3 and S-13 must also read. |
| **E. "Since the previous visit"** | What is the baseline instant? | **E1** The completion instant of the latest COMPLETED appointment of the record in the practice. Evidence recorded after it is a change; none yet means "no prior visit" and no changes section. **E2** The watermark of the previous generated brief of the record. |
| **F. Scope line** | What does 5.2 deliver and what stays elsewhere? | **F1** 5.2: request, read, acknowledge (stale recorded), freshness derivation and banner, duplicate reuse, quota, safety deadline, cancel while queued, S-40 list and detail, citation labels with a link to the existing source disclosure, and the three review routes served guard-first (brief → 422). Elsewhere: retry, failed and changed-source handling → 5.4; drawer and mechanical checks → 5.3; brief correction (I-15) → 6.3, recorded as a new deferred item; PDF → 8.1. **F2** Also deliver the brief correction (I-15) in 5.2. |
| **G. Entry point** | How does a practitioner reach S-18 before 5.1? | **G1** A link from S-17 and from S-16, plus a "Brief de préparation" link in the S-09 record header. The S-09 timeline events and panel stay under D-61. **G2** From S-17 and S-16 only. |

## 10. Approvals and encodings requested (separate)

These stay distinct (AGENTS.md). None is implied by an answer to A to G.

1. **Design approval** of S-18 (changed states), S-40 and I-14, scoped to story 5.2. Because the references conflict with UD-22 and UD-30, the sequence proposed is: your answers to A to G → specimens of the changed and added states, reviewed on a page like the 4.4 and 4.5 reviews → your design approval, recorded as a new UD. I will not produce specimens before you answer A and B.
2. **Written development authorization** for story 5.2 only, to be recorded as a UD, then added to `authorized_stories` in `_bmad/custom/config.toml` (default deny stays; `development_authorized` stays false). Proposal: request it after the design approval, with the final BMAD review assignment as in UD-148.
3. **Running UI approval and merge authorization**, later and separate.

Deferred register: D-86 (brief correction, I-15 → story 6.3, milestone M4) was added with UD-151. Rephrasing stays D-26, export stays D-27 and story 8.1, retry and changed-source handling are in 5.4 already.

## 11. Contract and test impact

### Contract (precedes code, as in story 10.2)

All changes are additive within `/api/v1` and checked by the SDK drift gate.

1. **Read the briefs of a record.** Reuse `listDocumentVersions` with an allowlisted `purpose` filter (AD-10 allowlisted filters), and `getDocumentVersion` for one version with its ETag. No new route is needed for the read. Role `CLINICAL_READ`. [Proposal]
2. **Structured brief content.** Add `statements[]` to `DocumentVersion` (id, kind SOURCE_FACT, CONTRADICTION or MISSING_INFORMATION, text, citations; a gap carries its basis, such as the section and its derived state, instead of a source). `humanContent` stays the rendered text. [Proposal]
3. **Acknowledgement history and watermark.** Expose the append-only acknowledgements (actor, time, version counter, watermark, freshness at acknowledgement) and the record watermark of the version. [Proposal]
4. **Generation semantics.** Document that for CLINICIAN_BRIEF `recordRevision` must equal the current watermark (otherwise a stale-watermark refusal), that a client subset is refused with a typed code (the existing schema gives a 400; AT-020-B says "rejected" and needs one stated code), and that `createDocumentDraft` refuses `purpose` CLINICIAN_BRIEF from a client. [To decide]
5. **Review routes.** Keep the three routes; for a brief they answer 422 `BRIEF_NOT_REVIEWABLE`. `publishVersion` stays 422 `PUBLICATION_INELIGIBLE` and belongs to 7.x; its guard must be tested when 7.2 serves it.
6. **Citation target** if decision D2 is chosen (typed target); none for D1.

### Persistence

- A new additive migration (V22 or the next free) for the document, version, review-event, source-snapshot and processing-task tables, with composite practice and record keys, forced row-level security, a non-owner runtime role and grants, an immutability guard on acknowledged and generated content, a typed link from `Task.resultId`, and the watermark mechanism of decision C. The static expand-only gate and the V21 → candidate compatibility rehearsal apply.
- The demo reset function and its migration are extended (D-54 pattern) so a brief and a task created in a session do not survive the reset.
- Receipts use the typed targets already allowed by V20 (`PROCESSING_TASK`, `DOCUMENT_VERSION`) for the first time; no receipt stores brief text.

### Existing test suites

| Suite | Impact |
| --- | --- |
| `apps/api` (`./mvnw -B -ntp verify`, Testcontainers) | New domain, service, HTTP and PostgreSQL tests: composer determinism and a labelled corpus (changes, contradictions, gaps, mixed units, CONFLICTING sections, unknown dates, correction lineage); watermark advance on every evidence insert and on none of the others; task lifecycle and lease fencing (late result after cancel, expired lease, revoked membership during RUNNING); quota, duplicate and idempotency including the 24-hour boundary on the typed targets; atomic rollback across task, version, audit and receipt; RLS and pool reuse; the isolation matrix gains `getProcessingTask` and the brief read (D-55 pattern); `BRIEF_NOT_REVIEWABLE` and `NOT_A_BRIEF`. Coverage floors and the 80 percent changed-line gate apply. |
| `apps/web` (`corepack pnpm verify`, `build`, `test:smoke`) | New S-18, S-40, I-14 code with Vitest on logic modules (polling bounds, state mapping, version and stale handling), smoke and axe-core for every state, regenerated SDK with no drift. The `.tsx` files have no line measure, so assertions must carry the proof. |
| Real stack (`apps/web/e2e`, demo package) | New real-stack spec for generate, read, acknowledge, regenerate over an acknowledged version, duplicate request and cross-practice refusal; an additive entry in the package job. The outage spec is untouched. |
| Delivery | The migration passes the expand-only gate; staging delivery follows the delivery rules after merge authorization. |

### Risks and edge states to cover

Concurrent generate and evidence write (watermark race); acknowledge while a regeneration commits (exact `If-Match`); two tabs; practice switch or session expiry during polling (S-38, nothing kept in shared storage); a brief with more than 100 statements (bounded with an explicit omission, section 12); long French statements; a revoked grant while a task runs; a retried key after 24 hours; a client-supplied subset; a synthetic record with no prior visit; a correction that supersedes a cited revision after generation (stale banner, old text kept).

## 12. Bounds proposed for "bounded" [ASSUMPTION]

The contract caps a version at 100 citations and 50,000 characters. Proposal: at most 100 statements; when more facts qualify, order them deterministically (corrections and contradictions first, then most recent event date) and add one explicit omission statement that names how many were left out and where to read them. The numbers are working values to confirm at implementation and test with low limits; they are not measured results and not clinical judgments.

## 13. What this packet does not claim

No application behavior was run. The only check is `python3 tools/validate_docs.py`, which validates documentary links and invariants (see the continuation record for its result). No clinical validation, certification or readiness for real patients is claimed. All people and values in the referenced fixtures are synthetic.

## 14. Next action

The 24 specimens for the changed S-18 states, S-40 and I-14 under the A1, B1 and E1 choices are in [the specimen folder](https://github.com/Aymenchaghoub/etaye/blob/ac74f7bf1b3c72b27c4a9bf7ce7120c850360a63/docs/design/reviews/2026-12-07-story-5-2-specimens/README.md), shown on the [design review page](https://github.com/Aymenchaghoub/etaye/blob/ac74f7bf1b3c72b27c4a9bf7ce7120c850360a63/docs/design/reviews/2026-12-07-story-5-2-design-review.html). Aymen approved them under UD-152. Next: his written development authorization for story 5.2 only (a new UD, then the `authorized_stories` entry and the BMAD readiness review). The global development gate remains false throughout.
