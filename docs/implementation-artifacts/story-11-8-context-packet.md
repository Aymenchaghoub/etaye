# Story 11.8 context packet (proposed) — Attach etaye.app to the staging app

**Phase 0, 2026-12-02. Not authorized.** Aymen asked for the phase 0 packet only. The scope is his design approval of [UD-122](../planning-artifacts/decisions-assumptions.md#domain-attachment-choices--2026-12-02) (H1, I1, J1, K1) and the criteria of [UD-123](../planning-artifacts/decisions-assumptions.md#domain-attachment-choices--2026-12-02). The questions below are **Proposals** waiting for his review: none is taken under delegation, and nothing is created, bought, published or changed in DNS or Azure. Requirements FR-019, FR-020; rule BR-018; journey J-08; acceptance test design AT-053 (operational evidence, no visual review).

## Baseline and gate

- **Verified observation.** `etaye.app` is bought at name.com (UD-122). The staging Container App has one allow rule (the operator's address), no custom domain, the traffic on one revision. `infra/azure/app.bicep` already has an optional parameter `customDemoDomain` (hostname, certificate resource identifier) that feeds the custom domain binding, the edge alias `ETAYE_CUSTOM_INGRESS_HOST` and the browser origins; no parameter file sets it.
- **Gate.** Aymen's written authorization of this story alone, after this packet. It follows story 11.6 (the guard rails that bound "no address rule left open").
- **Review.** Local review, then CodeRabbit, then the live steps one by one with his agreement.

## Sources read for this packet

UD-122 and UD-123, ADR-018 and its amendment, `infra/azure/app.bicep`, `tools/configure_cloud_edge.sh`, the runbook and the access document as read for 11.5 to 11.7, the review page of the domain choices and the guard rails of story 11.6. Not re-read in full: the PRD, business rules, access matrix, functional journeys, UX, data and API documents and the test strategy (no behavior, role, data or screen changes). [Proposal until Aymen accepts that reading depth.]

## Facts and open points

- **F-1 The template is ready on the code side.** The binding, the edge alias and the browser origins already follow `customDemoDomain`. The staging parameter file does not set it, so Azure and the code agree today (no domain). Setting it changes the app definition and needs a certificate resource first.
- **F-2 The managed certificate does not fit.** The free certificate managed by Azure needs its issuer to reach the ingress to validate and to renew; the ingress is closed to one address. [UD-123 point 1, from his pasted review; To verify against the current Azure documentation.] Hence I1: a certificate obtained elsewhere by the DNS challenge and imported.
- **F-3 DNS records (J1).** Aymen publishes them at name.com: a verification `TXT` (the app's domain-verification identifier is read from Azure and never copied into a document), a `CNAME` of `staging` to the app hostname, and a `TXT` `_acme-challenge.staging` for each issuance. The exact values are given to him by the story; no name.com key is shared with an agent or stored in GitHub.
- **F-4 Renewal is a manual, recurring act.** A Let's Encrypt certificate lasts 90 days; with no API key (J1) the DNS challenge is answered by hand, about every 60 days, with a documented command run on his workstation. This is a real operator burden that the review page stated as the price of J1; the alternative J2 (an API token) was not chosen.
- **F-5 The staging identity cannot import a certificate.** Its custom role is scoped to the app and holds `containerApps/read`, `write` and `revisions/read` only. A certificate belongs to the Container Apps environment. The import is therefore a step done by Aymen with his own Azure sign-in, or a one-time permission to be decided (never silently widened). [To verify: the exact scope the import needs.]
- **F-6 Cost (To verify).** The renewal price of the domain after the first year, and that a custom domain with an imported certificate on Container Apps has no fee beyond the plan. No figure is stated here.
- **F-7 HSTS.** `.app` is on the browser preload list: HTTP never works for this name, HTTPS only. The app is HTTPS-only already. A misconfigured certificate makes the name unreachable until fixed, with no HTTP fallback.
- **F-8 Interplay with story 11.9.** The label address of a candidate stays on the generated Azure domain; the edge guard of 11.9 accepts that exact label name, and the custom name stays a separate alias.

## Scope (proposal)

1. **Template and parameters.** Set `customDemoDomain` in the staging parameter file only (hostname `staging.etaye.app`, certificate resource identifier), keep prod untouched; the infrastructure guard rails of 11.6 stay green (no wider ingress, no runner rule).
2. **Certificate procedure.** A runbook section and a script, run on the operator's workstation: issue with the DNS challenge (first against the issuer's staging service to rehearse without a real certificate), export, import into the environment, bind. The certificate material and its password never enter the repository, GitHub or a log.
3. **DNS records** to be published by him, with the exact values produced by the story and a read-back by `dig` (public records only).
4. **Checks** (criteria 1 and 3): HTTPS from his address with a valid chain and the app's response; a refusal from another address (the refusal check of story 11.5, run from a runner after its address rule is added and removed); the host guard answers for `staging.etaye.app`.
5. **Rollback** (criterion 5): unbind the domain and remove the certificate in Azure, delete the DNS records at name.com; the template parameter removed; the app stays reachable by its generated hostname throughout.
6. **Renewal rehearsal** (criterion 2): the procedure is run once end to end against the issuer's staging service, then once for real, with the evidence recorded; the next renewal date is written in the runbook.
7. **Documents and records**: ADR-018 amendment already done (UD-122); the strategy, the runbook, the rotation document (the certificate and its private key), the manifest note, the deferred register.

## Acceptance criteria (draft, from UD-123)

- **AT-053-A / AC-1.** `https://staging.etaye.app` answers from his address with a valid certificate issued by the DNS challenge and imported into Azure; a request from another address is refused.
- **AC-2.** The renewal procedure is documented and was run end to end.
- **AC-3.** At no point was the ingress opened to the Internet: the read-back of the ingress after every live step shows only the operator's rule.
- **AC-4.** Any additional cost was checked and is recorded with its source; no figure without a source.
- **AC-5.** The rollback of the DNS records and of Azure is documented and was run once on a staging copy of the steps (or on the real names, then redone), with evidence.
- **AC-6.** No production resource was touched and no secret or private key appears in a log, a document or a screenshot.

## Questions for Aymen (Proposals, not decided)

- **Q1 Who imports the certificate.** **R1** (recommended) he does, with his own sign-in, from a documented command; the staging identity keeps its narrow role. **R2** widen the staging role to the environment's certificates (more convenient, enlarges a CI permission).
- **Q2 Where the private key lives.** **K1** the private key is generated and kept on his workstation, in a private directory with the passphrase in his password manager; the import necessarily uploads the private certificate (the key included) to the Container Apps environment in Azure, so Azure holds a copy too, and GitHub never does. **K2** an environment secret in GitHub (rejected here: it would put a long-lived key in CI).
- **Q3 Rehearsal.** **T1** rehearse against the issuer's staging service first. **T2** straight to the real issuer (faster, but a mistake counts against the real rate limits).
- **Q4 Renewal reminder.** **N1** a dated entry in the runbook and the cockpit. **N2** a scheduled workflow that opens an issue 15 days before expiry (no secret needed; it only reads the public certificate).

## Approvals the story needs

His written authorization of the story; the DNS records published by him; the import and the binding, each with his agreement; the confirmation of the cost points. No secret value is requested by this story.

## Risks and unverified points

F-2, F-5 and F-6 are To verify. A mistake in the certificate leaves the custom name unreachable (F-7) while the generated hostname keeps working. The challenge records can be seen publicly (they carry no secret).

## Handoff

Phase 0 only. Nothing was created, bought, published or changed.
