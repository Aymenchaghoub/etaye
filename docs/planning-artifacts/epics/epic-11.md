# Epic 11: Continuous delivery to staging

Status: in the [story registry](../development-gate.toml). Design: operational stories, no new screen family; no screen is changed. Source versions: [UD-107](../decisions-assumptions.md#environments-model--2026-12-01), [UD-108](../decisions-assumptions.md#secrets-and-migrations--2026-12-01), [UD-109](../decisions-assumptions.md#access-and-domain--2026-12-01), [UD-110](../decisions-assumptions.md#continuous-delivery-milestone-breakdown--2026-12-01) and [UD-111](../decisions-assumptions.md#continuous-delivery-story-registry--2026-12-01); [ADR-016](../../decisions/ADR-016-environments-and-continuous-delivery.md), [ADR-017](../../decisions/ADR-017-secrets-identities-and-migrations.md), [ADR-018](../../decisions/ADR-018-access-and-domain.md); [ADR-007](../../decisions/ADR-007-delivery-and-hosting.md).

This epic holds the seven stories of the [continuous-delivery milestone](../continuous-delivery-milestone.md) and, after them, two follow-up stories added on 2026-12-02 (11.8, authorized by UD-132 after verified staging evidence; 11.9, authorized by UD-129), formerly the provisional identifiers CD-1 to CD-7 (the review pages of 2026-12-01 keep those names). It runs before milestone M3 by Aymen's instruction (UD-107). The stories 9.2 and 9.3 stay in milestone M6; this epic builds the delivery chain and its guard rails, not the scripted journey in CI nor the failure demonstrations.

These are planning-level slices, not implementation authorization. Shared gate: Aymen's written authorization of each story, one at a time and in order (UD-110 C1), after its phase 0 packet. The D-34 platform story is a separate track (UD-110 B1).

---

## Story 11.1: Parameterize the infrastructure and add the prod skeleton

As the maintainer, I want parameterize the infrastructure and add the prod skeleton so that staging follows `main` safely, with the decisions of ADR-016 to ADR-018 (formerly CD-1).

- Requirements: FR-019, FR-020. Rules: BR-018. Journey: J-08.
- Design: Operational evidence. Acceptance test design: AT-046.
- Dependencies: Story 10.1. Gates: Aymen's written authorization, after the phase 0 packet ([context packet](../../implementation-artifacts/story-11-1-context-packet.md)).
- Delivery: continuous-delivery milestone, before M3 (UD-107, [milestone](../continuous-delivery-milestone.md)).
- Read before refinement: [PRD](../prd/prd.md), [rules](../business-rules.md), [architecture](../architecture/ARCHITECTURE-SPINE.md), [test strategy](../../test-artifacts/test-strategy.md), [deferred register](../deferred-work.md), [CI/CD strategy](../../operations/cicd-deployment-strategy.md), [cloud runbook](../../operations/cloud-demo-runbook.md), the three ADRs above and the milestone proposal.
- Assumptions: apply the unverified points of the milestone proposal as To verify, never as facts.

**AT-046-A:** Given the staging parameter set and the live resources, when the provider what-if runs, then only tag values differ and no resource is created, deleted or recreated. The staging and prod parameter files carry the same keys in the same order, and a first configuration reference gives every setting one home per environment, names only.

**AT-046-B:** Given the prod parameter set, a workflow that gains a federation permission or a trigger other than manual dispatch, or a deployment of prod, when the checks run, then they fail; and when the promotion is dispatched without the activation variable, then it ends in a documented no-op. The dormant promotion requires every required status check green for the exact SHA and a successful staging deployment of the same digest, behind the activation guard.

**AT-046-C:** Not applicable: operational evidence only (workflow runs, reports and read-backs); no visual review is required.

## Story 11.2: Issue the staging environment and its identity

As the maintainer, I want issue the staging environment and its identity so that staging follows `main` safely, with the decisions of ADR-016 to ADR-018 (formerly CD-2).

- Requirements: FR-019, FR-020. Rules: BR-018. Journey: J-08.
- Design: Operational evidence. Acceptance test design: AT-047.
- Dependencies: Story 11.1. Gates: Aymen's written authorization, after the phase 0 packet.
- Delivery: continuous-delivery milestone, before M3 (UD-107, [milestone](../continuous-delivery-milestone.md)).
- Read before refinement: [PRD](../prd/prd.md), [rules](../business-rules.md), [architecture](../architecture/ARCHITECTURE-SPINE.md), [test strategy](../../test-artifacts/test-strategy.md), [deferred register](../deferred-work.md), [CI/CD strategy](../../operations/cicd-deployment-strategy.md), [cloud runbook](../../operations/cloud-demo-runbook.md), the three ADRs above and the milestone proposal.
- Assumptions: apply the unverified points of the milestone proposal as To verify, never as facts.

**AT-047-A:** Given the `staging` environment and its federated credential, when the deployment job federates, then it signs in with only the roles needed to edit the staging app and its ingress restrictions.

**AT-047-B:** Given a job on another ref, another environment or without an environment, when it asks for a token, then it gets none; and the credential issued for the retired `demo` subject cannot be used by a staging job.

**AT-047-C:** Not applicable: operational evidence only (workflow runs, reports and read-backs); no visual review is required.

## Story 11.3: Deploy to staging automatically after a useful merge

As the maintainer, I want deploy to staging automatically after a useful merge so that staging follows `main` safely, with the decisions of ADR-016 to ADR-018 (formerly CD-3).

- Requirements: FR-019, FR-020. Rules: BR-018. Journey: J-08.
- Design: Operational evidence. Acceptance test design: AT-048.
- Dependencies: Story 11.2. Gates: Aymen's written authorization, after the phase 0 packet.
- Delivery: continuous-delivery milestone, before M3 (UD-107, [milestone](../continuous-delivery-milestone.md)).
- Read before refinement: [PRD](../prd/prd.md), [rules](../business-rules.md), [architecture](../architecture/ARCHITECTURE-SPINE.md), [test strategy](../../test-artifacts/test-strategy.md), [deferred register](../deferred-work.md), [CI/CD strategy](../../operations/cicd-deployment-strategy.md), [cloud runbook](../../operations/cloud-demo-runbook.md), the three ADRs above and the milestone proposal.
- Assumptions: apply the unverified points of the milestone proposal as To verify, never as facts.

**AT-048-A:** Given a merge to protected `main` that changes the application, the infrastructure, the migrations or the images, when the chain runs, then one release is built once, scanned, signed and published by digest, and that digest is the one staged.

**AT-048-B:** Given a merge that changes only documentation, a second merge during a run, or a verification that fails, when the chain runs, then nothing is deployed, the runs are serialized, and the current release is unchanged.

**AT-048-C:** Not applicable: operational evidence only (workflow runs, reports and read-backs); no visual review is required.

## Story 11.4: Migrate staging with a backup and a compatibility proof

As the maintainer, I want migrate staging with a backup and a compatibility proof so that staging follows `main` safely, with the decisions of ADR-016 to ADR-018 (formerly CD-4).

- Requirements: FR-019, FR-020. Rules: BR-018. Journey: J-08.
- Design: Operational evidence. Acceptance test design: AT-049.
- Dependencies: Story 11.3. Gates: Aymen's written authorization, after the phase 0 packet.
- Delivery: continuous-delivery milestone, before M3 (UD-107, [milestone](../continuous-delivery-milestone.md)).
- Read before refinement: [PRD](../prd/prd.md), [rules](../business-rules.md), [architecture](../architecture/ARCHITECTURE-SPINE.md), [test strategy](../../test-artifacts/test-strategy.md), [deferred register](../deferred-work.md), [CI/CD strategy](../../operations/cicd-deployment-strategy.md), [cloud runbook](../../operations/cloud-demo-runbook.md), the three ADRs above and the milestone proposal.
- Assumptions: apply the unverified points of the milestone proposal as To verify, never as facts.

**AT-049-A:** Given a candidate whose schema is newer, when the CI has proved that the previous release runs on it, then the chain backs the database up on the runner, migrates, validates with Flyway and moves staging from V15 to V19 after a local rehearsal on a restored dump. The migration step first runs `flyway info` and `validate` and records the pending migrations before it writes, and a second run of the same step changes nothing.

**AT-049-B:** Given a deliberately failing migration, validation or smoke check, when the chain runs, then the backup is restored and the previous revision keeps the traffic; no backup is uploaded and no secret appears in a log.

**AT-049-C:** Not applicable: operational evidence only (workflow runs, reports and read-backs); no visual review is required.

## Story 11.5: Smoke-test the candidate and roll back safely

As the maintainer, I want smoke-test the candidate and roll back safely so that staging follows `main` safely, with the decisions of ADR-016 to ADR-018 (formerly CD-5).

- Requirements: FR-019, FR-020. Rules: BR-018. Journey: J-08.
- Design: Operational evidence. Acceptance test design: AT-050.
- Dependencies: Story 11.4. Gates: Aymen's written authorization, after the phase 0 packet.
- Delivery: continuous-delivery milestone, before M3 (UD-107, [milestone](../continuous-delivery-milestone.md)).
- Read before refinement: [PRD](../prd/prd.md), [rules](../business-rules.md), [architecture](../architecture/ARCHITECTURE-SPINE.md), [test strategy](../../test-artifacts/test-strategy.md), [deferred register](../deferred-work.md), [CI/CD strategy](../../operations/cicd-deployment-strategy.md), [cloud runbook](../../operations/cloud-demo-runbook.md), the three ADRs above and the milestone proposal.
- Assumptions: apply the unverified points of the milestone proposal as To verify, never as facts.

**AT-050-A:** Given a staged candidate revision, when its runner address is added to the allow list, then the smoke checks (readiness, exact SHA, sign-in, a record read, a cross-practice denial, a refusal from a network not allowed) run against its own address and the traffic switches only if they pass.

**AT-050-B:** Given a failing smoke check or a run killed after the address was added, when the next run starts, then the failed candidate never received traffic and the leftover address rule is cleared first.

**AT-050-C:** Not applicable: operational evidence only (workflow runs, reports and read-backs); no visual review is required.

## Story 11.6: Guard the delivery chain and its secrets

As the maintainer, I want guard the delivery chain and its secrets so that staging follows `main` safely, with the decisions of ADR-016 to ADR-018 (formerly CD-6).

- Requirements: FR-019, FR-020. Rules: BR-018. Journey: J-08.
- Design: Operational evidence. Acceptance test design: AT-051.
- Dependencies: Story 11.5. Gates: Aymen's written authorization, after the phase 0 packet.
- Delivery: continuous-delivery milestone, before M3 (UD-107, [milestone](../continuous-delivery-milestone.md)).
- Read before refinement: [PRD](../prd/prd.md), [rules](../business-rules.md), [architecture](../architecture/ARCHITECTURE-SPINE.md), [test strategy](../../test-artifacts/test-strategy.md), [deferred register](../deferred-work.md), [CI/CD strategy](../../operations/cicd-deployment-strategy.md), [cloud runbook](../../operations/cloud-demo-runbook.md), the three ADRs above and the milestone proposal.
- Assumptions: apply the unverified points of the milestone proposal as To verify, never as facts.

**AT-051-A:** Given the infrastructure and the workflows, when the CI runs, then it checks one replica at most, no public ingress without an approved profile, no address rule left open, secret detection and push protection, and logs without values. Every environment has a manifest of its secret names, and a drift check fails when a name used by a workflow, a template or the application is missing from it or when the manifest lists a name nothing uses. A required secret without a default fails the startup (to verify for the identity datasource, which declares an empty default).

**AT-051-B:** Given a change that violates one of these guard rails, when the CI runs, then it fails with a readable reason, and the written rotation covers every secret of ADR-017.

**AT-051-C:** Not applicable: operational evidence only (workflow runs, reports and read-backs); no visual review is required.

## Story 11.7: Close the continuous-delivery milestone

As the maintainer, I want close the continuous-delivery milestone so that staging follows `main` safely, with the decisions of ADR-016 to ADR-018 (formerly CD-7).

- Requirements: FR-019, FR-020. Rules: BR-018. Journey: J-08.
- Design: Operational evidence. Acceptance test design: AT-052.
- Dependencies: Story 11.6. Gates: Aymen's written authorization, after the phase 0 packet.
- Delivery: continuous-delivery milestone, before M3 (UD-107, [milestone](../continuous-delivery-milestone.md)).
- Read before refinement: [PRD](../prd/prd.md), [rules](../business-rules.md), [architecture](../architecture/ARCHITECTURE-SPINE.md), [test strategy](../../test-artifacts/test-strategy.md), [deferred register](../deferred-work.md), [CI/CD strategy](../../operations/cicd-deployment-strategy.md), [cloud runbook](../../operations/cloud-demo-runbook.md), the three ADRs above and the milestone proposal.
- Assumptions: apply the unverified points of the milestone proposal as To verify, never as facts.

**AT-052-A:** Given a proven automatic run on staging, when the milestone closes, then the CI/CD strategy and the runbooks describe the chain, the `demo` environment and the Basic fallback are retired and the measured effort is recorded.

**AT-052-B:** Given a retirement step, when it would remove the last rollback path or an unproven claim, then it waits; no measurement is stated that was not taken.

**AT-052-C:** Not applicable: operational evidence only (workflow runs, reports and read-backs); no visual review is required.

---

## Story 11.8: Attach etaye.app to the staging app

As the maintainer, I want attach `etaye.app` to the staging app so that staging has a stable HTTPS name while it stays closed to every network but mine, with the decisions of [UD-122](../decisions-assumptions.md#domain-attachment-choices--2026-12-02) and [UD-123](../decisions-assumptions.md#domain-attachment-choices--2026-12-02) and ADR-018.

- Requirements: FR-019, FR-020. Rules: BR-018. Journey: J-08.
- Design: Operational evidence. Acceptance test design: AT-053.
- Dependencies: Story 11.6. Gates: [UD-130 and UD-132](../decisions-assumptions.md#conditional-authorization-of-story-118--2026-12-03) authorize development following the verified smoke and rollback. The [context packet](../../implementation-artifacts/story-11-8-context-packet.md) records the exact scope. The operator owns the live DNS and Azure steps.
- Delivery: after the continuous-delivery milestone stories it depends on; no M3 impact.
- Read before refinement: the [CI/CD strategy](../../operations/cicd-deployment-strategy.md), [cloud access](../../operations/cloud-demo-access.md), [cloud runbook](../../operations/cloud-demo-runbook.md), ADR-018, the [review page](../../design/reviews/2026-12-02-domain-attach-review.html), the deferred register.
- Assumptions: the renewal price of the domain and any cost of a custom domain on Container Apps are To verify, never facts.

**AT-053-A:** Given the criteria of UD-123, when the story is built, then `staging.etaye.app` reaches the staging app over HTTPS from the operator's address with a certificate obtained by the DNS challenge and imported into Azure, and a request from another address is refused.

**AT-053-B:** Given the certificate renewal, then the procedure is documented and tested, no step opens the ingress to the Internet, the DNS records and the Azure changes have a documented rollback, any additional cost was checked, and no secret or production resource is exposed.

**AT-053-C:** Not applicable: operational evidence only (read-backs and requests); no visual review is required.

---

## Story 11.9: Prove the candidate with an authenticated smoke and a real rollback

As the maintainer, I want prove the candidate with an authenticated smoke and a real rollback so that staging can follow `main` with traffic and the demonstration path can be retired, with the decisions of [UD-128](../decisions-assumptions.md#authenticated-smoke-and-promotion-choices--2026-12-02) (D-82).

- Requirements: FR-019, FR-020. Rules: BR-018. Journey: J-08.
- Design: Operational evidence. Acceptance test design: AT-054.
- Dependencies: Story 11.5. Gates: Aymen's written authorization given on 2026-12-02 ([UD-129](../decisions-assumptions.md#story-119-authorization--2026-12-02)), after its [phase 0 packet](../../implementation-artifacts/story-11-9-context-packet.md). The retirement steps of story 11.7 wait for its proof (D-84).
- Delivery: after the continuous-delivery milestone stories it depends on; no M3 impact.
- Read before refinement: the packet above, the packets of 11.5 to 11.7, the access matrix, the business rules and the isolation tests, the [CI/CD strategy](../../operations/cicd-deployment-strategy.md), the deferred register.
- Assumptions: the label hostname and the application of the ingress address rules to it are To verify live.

**AT-054-A:** Given a staged candidate with its label, when the smoke runs, then it signs in with a synthetic account, reads a record of its practice and is refused a record of the other practice, against the candidate and not against the serving revision.

**AT-054-B:** Given the rollback drill, then the traffic and the `SourceSha` tag return to the previous revision, the evidence says so, and the label and the runner rule are removed; `STAGING_PROMOTE` is on only after both proofs.

**AT-054-C:** Not applicable: operational evidence only (workflow runs, reports and read-backs); no visual review is required.
