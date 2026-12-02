# Acceptance scenario index

Entries of the stories merged by 2026-12-01 (milestone M2: 3.1 to 3.4 and 4.2 to 4.4) are executed; their evidence and limits are in each story's implementation record. Every other entry is planned, not executed. Exact Given/When/Then conditions are in the referenced story. A=authorized behavior, B=negative/edge case, C=independent visual/accessibility review. Critical combined adversarial journeys are in test-strategy.md.

| Test design | Story | Intent | Evidence required later |
|---|---|---|---|
| AT-001-A/B/C | [1.1](../planning-artifacts/epics/epic-1.md) | Activate an intended invitation | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-002-A/B/C | [1.2](../planning-artifacts/epics/epic-1.md) | Sign in, recover and expire safely | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-003-A/B/C | [1.3](../planning-artifacts/epics/epic-1.md) | Select and switch practice context | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-004-A/B/C | [1.4](../planning-artifacts/epics/epic-1.md#story-14-demonstrate-server-side-resource-isolation) | Demonstrate server-side resource isolation | Real record assertions, CI report, local browser replay and opened visual evidence. Track source, task and export evidence by owning delivery under [UD-59](../planning-artifacts/decisions-assumptions.md) and [D-55](../traceability.md#story-14-isolation-verification). |
| AT-005-A/B/C | [2.1](../planning-artifacts/epics/epic-2.md) | Invite and manage team permissions | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-006-A/B/C | [2.2](../planning-artifacts/epics/epic-2.md) | Deactivate access without losing accountability | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-007-A/B/C | [2.3](../planning-artifacts/epics/epic-2.md) | Maintain operational practice settings | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-008-A/B/C | [2.4](../planning-artifacts/epics/epic-2.md) | Inspect scoped audit and own preferences | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-009-A/B/C/D | [3.1](../planning-artifacts/epics/epic-3.md) | Find and register a local patient. AT-009-D is the server-side scheduler boundary added by [UD-63](../planning-artifacts/decisions-assumptions.md) | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-010-A/B/C | [3.2](../planning-artifacts/epics/epic-3.md) | Explore chronology and explicit assertions | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-011-A/B/C | [3.3](../planning-artifacts/epics/epic-3.md) | Enter and correct measurements | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-012-A/B/C | [3.4](../planning-artifacts/epics/epic-3.md) | Enter and correct laboratory results | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-013-A/B/C | [3.5](../planning-artifacts/epics/epic-3.md) | Upload and inspect authorized documents | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-014-A/B/C | [4.1](../planning-artifacts/epics/epic-4.md) | Define availability and exceptions | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-015-A/B/C | [4.2](../planning-artifacts/epics/epic-4.md) | Book a real appointment | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-016-A/B/C | [4.3](../planning-artifacts/epics/epic-4.md) | Reschedule or cancel an appointment | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-017-A/B/C | [4.4](../planning-artifacts/epics/epic-4.md) | Record arrival, completion or no-show | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-018-A/B/C | [4.5](../planning-artifacts/epics/epic-4.md) | Prepare a visit and inspect patient reports | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-019-A/B/C | [5.1](../planning-artifacts/epics/epic-5.md) | Read a daily preparation workspace | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-020-A/B/C | [5.2](../planning-artifacts/epics/epic-5.md) | Generate a bounded clinician brief | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-021-A/B/C | [5.3](../planning-artifacts/epics/epic-5.md) | Inspect dated statement support | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-022-A/B/C | [5.4](../planning-artifacts/epics/epic-5.md) | Handle changed sources and failed tasks | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-023-A/B/C | [6.1](../planning-artifacts/epics/epic-6.md) | Conduct an encounter with or without appointment | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-024-A/B/C | [6.2](../planning-artifacts/epics/epic-6.md) | Draft a consultation report | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-025-A/B/C | [6.3](../planning-artifacts/epics/epic-6.md) | Review, correct and compare versions | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-026-A/B/C | [6.4](../planning-artifacts/epics/epic-6.md) | Validate the exact reviewed version | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-027-A/B/C | [7.1](../planning-artifacts/epics/epic-7.md) | Prepare a separately reviewed patient explanation | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-028-A/B/C | [7.2](../planning-artifacts/epics/epic-7.md) | Publish selected validated content | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-029-A/B/C | [7.3](../planning-artifacts/epics/epic-7.md) | Replace or withdraw a publication | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-030-A/B/C | [7.4](../planning-artifacts/epics/epic-7.md) | Read only own published information | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-031-A/B/C | [7.5](../planning-artifacts/epics/epic-7.md) | Manage patient appointments and authorized files | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-032-A/B/C | [8.1](../planning-artifacts/epics/epic-8.md) | Export a practitioner-only brief | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-033-A/B/C | [8.2](../planning-artifacts/epics/epic-8.md) | Export reports and patient explanations | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-034-A/B/C | [8.3](../planning-artifacts/epics/epic-8.md) | Deliver minimal transactional notifications | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-035-A/B/C | [9.1](../planning-artifacts/epics/epic-9.md) | Enter and reset bounded synthetic journeys | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-036-A/B/C | [9.2](../planning-artifacts/epics/epic-9.md) | Produce real-stack quality and release evidence | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-037-A/B/C | [9.3](../planning-artifacts/epics/epic-9.md) | Recover unavailable services and releases | Real assertions/report plus opened visual evidence; record commit/fixture/environment and limitations |
| AT-038-A/B/C | [10.1](../planning-artifacts/epics/epic-10.md) | Walking skeleton and secure request path | Real assertions and recorded reports; record commit/fixture/environment and limitations (no visual review) |
| AT-039-A/B/C | [10.2](../planning-artifacts/epics/epic-10.md) | Generated client, token bridge and multi-client foundations | Real assertions and recorded reports; record commit/fixture/environment and limitations (no visual review) |
| AT-040-A/B/C | [10.3](../planning-artifacts/epics/epic-10.md) | Hosting benchmark and decision | Real assertions and recorded reports; record commit/fixture/environment and limitations (no visual review) |
| AT-041-A/B/C | [10.4](../planning-artifacts/epics/epic-10.md) | Installable web app (PWA) | Real assertions and recorded reports; record commit/fixture/environment and limitations (no visual review) |
| AT-042-A/B/C | [10.5](../planning-artifacts/epics/epic-10.md) | Native session transport and device registry | Real assertions and recorded reports; record commit/fixture/environment and limitations (no visual review) |
| AT-043-A/B/C | [10.6](../planning-artifacts/epics/epic-10.md) | Native Android app (React Native) | Real assertions/report plus opened visual evidence beside the approved 390×844 web designs; record commit/fixture/environment, device and limitations |
| AT-044-A/B/C | [10.7](../planning-artifacts/epics/epic-10.md) | Content-free push notifications | Real assertions and recorded reports; record commit/fixture/environment and limitations (no visual review) |
| AT-045-A/B/C | [10.8](../planning-artifacts/epics/epic-10.md) | iOS build and distribution gate | Real assertions and recorded reports; record commit/fixture/environment and limitations (no visual review) |
| AT-046-A/B/C | [11.1](../planning-artifacts/epics/epic-11.md) | Parameterize the infrastructure and add the prod skeleton | Real assertions and recorded reports; record commit/fixture/environment and limitations (no visual review) |
| AT-047-A/B/C | [11.2](../planning-artifacts/epics/epic-11.md) | Issue the staging environment and its identity | Real assertions and recorded reports; record commit/fixture/environment and limitations (no visual review) |
| AT-048-A/B/C | [11.3](../planning-artifacts/epics/epic-11.md) | Deploy to staging automatically after a useful merge | Real assertions and recorded reports; record commit/fixture/environment and limitations (no visual review) |
| AT-049-A/B/C | [11.4](../planning-artifacts/epics/epic-11.md) | Migrate staging with a backup and a compatibility proof | Real assertions and recorded reports; record commit/fixture/environment and limitations (no visual review) |
| AT-050-A/B/C | [11.5](../planning-artifacts/epics/epic-11.md) | Smoke-test the candidate and roll back safely | Real assertions and recorded reports; record commit/fixture/environment and limitations (no visual review) |
| AT-051-A/B/C | [11.6](../planning-artifacts/epics/epic-11.md) | Guard the delivery chain and its secrets | Real assertions and recorded reports; record commit/fixture/environment and limitations (no visual review) |
| AT-052-A/B/C | [11.7](../planning-artifacts/epics/epic-11.md) | Close the continuous-delivery milestone | Real assertions and recorded reports; record commit/fixture/environment and limitations (no visual review) |
| AT-053-A/B/C | [11.8](../planning-artifacts/epics/epic-11.md) | Attach etaye.app to the staging app | Real assertions and recorded reports; record commit/fixture/environment and limitations (no visual review) |
| AT-054-A/B/C | [11.9](../planning-artifacts/epics/epic-11.md) | Prove the candidate with an authenticated smoke and a real rollback | Real assertions and recorded reports; record commit/fixture/environment and limitations (no visual review) |

## Scheduling registration boundary (PD-001, accepted UD-17)

UD-63 splits the delivery. Story 3.1 executes the server assertions of these two scenarios as AT-009-D on the real stack (grants, projection, refusals, scoped candidates, idempotency). Story 4.2 executes them in the browser with the restricted S-07 and S-08 screens and the return to the retained slot.

- **AT-015-D:** Given Mila's explicitly assigned SCHEDULE_MANAGE and PATIENT_REGISTER in PRA-A, lookup returns only SchedulingPatient fields. Registration creates an identity and empty local record and returns to the retained booking slot. GET clinical search/record/source stays forbidden. Birth date/contact validation, scoped duplicate candidates and idempotent retries must avoid duplicate people and preserve separate portal activation.
- **AT-015-E:** With only SCHEDULE_MANAGE, existing-patient lookup and booking are available. The API refuses registration with 403. The S-08 restriction keeps the slot. Administrator-only has neither path. A PRA-B identifier or query keeps PRA-A identity, contact and clinical details private. The denied variants use explicit grants and synthetic fixtures.

See the executed API and Web assertions and their evidence limits in the [story 4.2 implementation record](../implementation-artifacts/story-4-2-implementation-record.md#post-review-verification-and-acceptance).

## Delivery artifact boundary

**AT-036-D (future verification target):** Inspect the actual backend image and frontend artifact manifests. They include required reviewed runtime assets and license notices, and exclude planning documents, raw Figma evidence, agent skills, repository metadata, personal settings and credentials. The manifest links exact validated commit/artifact digests; no application build has run in this phase.
