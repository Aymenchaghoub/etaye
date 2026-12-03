# Story 11.8 context packet — Attach etaye.app to the staging app

**Current authorization, 2026-12-03.** Aymen approved R1, K1, T1 and N1 with a calendar reminder in [UD-130](../planning-artifacts/decisions-assumptions.md#conditional-authorization-of-story-118--2026-12-03). The [live smoke and rollback evidence](story-11-9-live-evidence-2026-12-03.md#live-rollback-drill) satisfied the condition, recorded under UD-132. Phase 0 below is preserved as the earlier baseline.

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

## Preparation and implementation — 2026-12-03

Sources are the current tree at `1001907`, including the PRD (FR-019/020), business rules (BR-018 and the access boundary), access matrix, functional journeys (J-08), epic 11 and the packets for its relevant 11.6 and 11.9 dependencies, DESIGN and EXPERIENCE, the runtime architecture and ADRs 016–018, data model and documentary API (session and origin), AI and security specifications, test strategy, deferred decisions and existing staging guides. Microsoft, Name.com, Let's Encrypt and Certbot evidence is linked from the [domain runbook](../operations/staging-domain-runbook.md). This changes the staging host configuration and operator procedure. Application contract, tenant rules, data, AI and product screens have no changes. AT-053-A and AT-053-B keep their live evidence requirements. Figma has no new product surface to verify.

**Verified observation:** the current staging foundation parameter file configures the environment, and `app.bicep` configures Single revision mode. Applying it over the current Multiple deployment would change revision handling. The app template now constrains the optional hostname to `staging.etaye.app`. A separate local template-only plan clones the current healthy serving revision with immutable digests, requires the operator-only ingress and exact origins, and changes only the candidate suffix and two host settings. The existing revision keeps its former review alias. The operator imports the certificate and performs the staged hostname binding and same-image traffic switch. This is the safe application of the approved scope to the verified current deployment.

**Evidence and limits:** 659 tooling tests pass with 93.52% line and 88.91% branch coverage. Disposable OpenSSL certificates exercise exact SAN/trust validation and calendar generation. A local PFX opened with its passphrase, rejected an incorrect passphrase and had mode 0600. The app-template compile and a local template-only plan generated from real read-only Azure state pass. Documentary validation and the three security checks pass. No Azure write, Name.com edit, issuer request, production step or calendar creation was performed for story 11.8. The live rehearsal and end-to-end issuance, binding, two-network tests, rollback rehearsal and observed renewal date remain operator work. [Operator procedure](../operations/staging-domain-runbook.md) · [Local review](../design/reviews/2026-12-03-staging-domain-operator-review.html).

**Local review page:** the existing Étaye review shell and the original logos use the offline reference tokens `fond` and `surface`. Chromium captures were opened at 1440 × 960, 768 × 1024 and 390 × 844 in light and dark. Focus and horizontal reflow were checked. Page SHA-256 `b78c60dfd4b430a7491bf7f19165a6f05efd84f62cd154b517046c9737cd03b8`. The current cockpit and its tests passed and the rendered staging status was opened. Local captures and matching SHA-256 manifest are under `~/Projets/etaye-design-receipts/2026-12-03-staging-domain/`. This is a local decision aid rather than product running-UI validation.

**Review limit:** the required read-only Codex CLI review of the staged tree `9d9b21f7411a55e8b73ddd30937a0ed582be588b` stopped at the account usage limit and returned no findings report. The author reviewed the three delivery lenses and tightened validation of the target Azure environment and local output file. Independent local review evidence remains unavailable. The pull request is a draft pending operator evidence and review.

**Draft follow-up:** [PR #166](https://github.com/Aymenchaghoub/etaye/pull/166) first passed the nine required GitHub checks. [SonarQube Tooling](https://github.com/Aymenchaghoub/etaye/actions/runs/47074459225/job/144142142447) reported 64.8% coverage on new code against its 80% floor. Tests now exercise the CLI's read-only Azure plan and safe error paths, and an empty PFX export passphrase is refused. The local suite passed 662 tests with 94.49% line and 89.08% branch coverage. The domain helper measured 97% locally.

## Live DNS-01 test issuance — 2026-12-03

Aymen approved the Let’s Encrypt Staging rehearsal only and accepted the account terms under [UD-133](../planning-artifacts/decisions-assumptions.md#staging-dns-01-rehearsal-approval--2026-12-03). Certbot 5.10.0 ran with `--test-cert` and isolated local paths. The four Name.com authoritative servers returned no TXT before the operation. After Aymen added the temporary TXT, all four authorities and recursive resolvers 1.1.1.1 and 8.8.8.8 agreed with the exact challenge before Certbot resumed at 09:24:57 UTC.

Certbot exited 0 and issued the test leaf. The local read-back at 09:25:24 UTC verified the exact DNS SAN `staging.etaye.app`, issuer `(STAGING) Baloney Bulgur YE2`, expiry `2027-02-05T08:26:34Z`, and SHA-256 `10653c622d2f169d5bb999790a4562994b9b1d1c6b89f3954642af366b212bb3`. OpenSSL accepted the chain with the four official test roots in the private bundle and refused the chain under ordinary trust. The private key file is operator-owned with mode 0600. The challenge value and certificate material are excluded from the repository. No trusted certificate, permanent DNS record, Azure action, renewal date or calendar entry was created under this rehearsal.

Aymen removed the temporary TXT. At 09:27:08 UTC all four authoritative servers and both recursive resolvers returned `NOERROR` without the challenge. This closes the isolated DNS-01 issuance-and-cleanup rehearsal. The live Azure import, binding, two-network acceptance and rollback rehearsal remain pending.

## Publicly trusted certificate issuance — 2026-12-03

Aymen accepted the rehearsal and authorized public issuance under [UD-134](../planning-artifacts/decisions-assumptions.md#trusted-staging-certificate-issuance-authorization--2026-12-03). Certbot 5.10.0 used the production ACME directory with a distinct private account and certificate directory. The four Name.com authoritative servers returned no challenge TXT before the operation. After Aymen published the fresh TXT, all four authorities and resolvers 1.1.1.1 and 8.8.8.8 matched it at 09:32:03 UTC, before Certbot resumed.

OpenSSL verified the publicly trusted chain and exact DNS SAN `staging.etaye.app` at 09:32:24 UTC. The issuer is Let's Encrypt YE1, the expiry is `2027-03-03T08:33:40Z`, and the leaf SHA-256 is `c44126681ab55d8ab68c426e53724012c0f8e8a455988e29adf38a4f7787d34b`. The operator owns the private key in mode 0600. The helper generated a private calendar file with renewal on **2027-02-01**. The private key and challenge value are outside repository evidence.

Aymen removed the temporary TXT. At 09:33:13 UTC the four Name.com authorities and both public recursive resolvers returned `NOERROR` without it. Permanent DNS publication, Azure certificate import and binding, the traffic switch, and two-network acceptance remain outside this issuance step.

Direct Azure read-back after cleanup again showed the previous revision at 100%, `SourceSha` `5a71c40`, HTTPS-only operator access through one IPv4 /32 rule and no custom binding. GitHub still reported `STAGING_PROMOTE` absent. Before recording this issuance, the nine required checks passed on draft PR #166 head `1aea4b8`. [Package verify](https://github.com/Aymenchaghoub/etaye/actions/runs/47076247764) actually ran the real-stack journeys and proxy check. [SonarQube Tooling](https://sonarcloud.io/dashboard?id=aymenchaghoub_etaye-tooling&pullRequest=166) passed with 96.9% new-code coverage.

The [next operator review page](../design/reviews/2026-12-03-staging-domain-binding-review.html) presents the preserved 100% revision and the two separate decisions. It uses the existing review shell, logos and offline `fond` and `surface` tokens. Chromium renders were opened in light and dark at 1440 × 960, 768 × 1024 and 390 × 844. Keyboard focus and horizontal reflow were checked. Page SHA-256 `a46ce5ef5a31e9643d6e08b2f5167903b2d37f70f597be796b6fc766889fee72`. Local captures and matching SHA-256 manifest are under `~/Projets/etaye-design-receipts/2026-12-03-staging-domain-binding/`.

CodeRabbit reviewed `1aea4b8` and reported three actionable findings. The runbook now makes approval explicit for trusted issuance, certificate imports, permanent DNS, binding and the traffic switch. Its reattachment rehearsal restores the reviewed candidate pin before testing the alias again. The calendar uses a 09:00 UTC renewal event and a validated one-hour alert, with a regression case for a certificate already in the renewal window. The actual certificate was used to regenerate the private calendar file in mode 0600. These corrections require no cloud changes.

## Live binding with the serving revision pinned — 2026-12-03

[UD-135](../planning-artifacts/decisions-assumptions.md#staging-domain-attachment-authorization--2026-12-03) authorized PFX preparation, operator import, two Name.com records and binding with the current revision pinned to 100%. The password-protected PFX was validated locally, and ARM confirmed the operator import `etaye-staging-20261203` in `cae-etaye-demo`. The thumbprint matched the issued trusted leaf, and Azure reported `Succeeded` and expiry `2027-03-03T08:33:40Z`.

After Aymen published the CNAME and verification TXT, all four Name.com authorities and resolvers `1.1.1.1` and `8.8.8.8` returned the app's expected records. The authorities no longer returned the earlier parking A response at the apex or at the arbitrary-subdomain control after publication. The cause was not established from DNS answers. The agent made no DNS writes.

A read-only follow-up confirmed `NOERROR` with no A or AAAA answer at `etaye.app` on all four authorities, a valid SOA and `NXDOMAIN` for an unused subdomain. Name.com documents default parking as a registrar-provided service. The before/after answers are consistent with that parking service or its records being cleared when the custom zone was published. Public DNS does not establish which registrar action caused the change. The staging CNAME is scoped to its exact name. [Name.com registration agreement](https://www.name.com/policies/registration-agreement) · [RFC 2308, negative answers](https://www.rfc-editor.org/rfc/rfc2308.html#section-2.2)

A template-only PATCH created `ca-etaye-demo--domain-202612031002` as an active, healthy and provisioned revision at 0%. Read-back matched the serving image digests, the planned environment values and secret references, and the zero-to-one replica limits. The operator CLI validated the DNS and bound `staging.etaye.app` to the imported certificate at 10:04:37 UTC. ARM read-back confirmed `SniEnabled`, the expected certificate resource, the same source tag, Multiple mode, HTTPS only, the exact operator IPv4 /32 rule and `ca-etaye-demo--review-ip-restricted-180152` at 100%. Both revisions were healthy and `STAGING_PROMOTE` was absent.

Ordinary TLS verification passed on the alias, and its served leaf SHA-256 matched the issued leaf. Both the alias and generated Azure host returned HTTP 403 for `/connexion` from the workstation's current network. Checks from the allowed network, authenticated acceptance after the traffic switch and the rollback rehearsal remain pending. The 100% revision and restrictions were preserved throughout attachment.

## Dual operator allowlist and live traffic switch — 2026-12-03

Under [UD-137](../planning-artifacts/decisions-assumptions.md#dual-permanent-operator-ip-allowlist-for-staging--2026-12-03), Aymen manually authorized his university IPv4 `/32` rule (`operator-university`) alongside `demo-operator` on `ca-etaye-demo` and confirmed access to the original Azure hostname from the university network. Repository scripts, Bicep templates (`infra/azure/app.bicep` with `@secure()` `operatorIpv4` and `operatorUniversityIpv4`), `tools/staging_ingress.py`, `tools/check_infra_guard_rails.py`, `tools/staging_domain.py`, `tools/stage_azure_demo.sh`, `tools/smoke_staging.sh`, `tools/ci_scope.py`, unit tests and operational documentation were updated to require and preserve both distinct permanent `/32` `Allow` rules while keeping default-deny for all other addresses and systematic `ci-runner-*` cleanup. No literal operator IP address was published in sources, logs, tests or public artifacts.

Before switching traffic under [UD-136](../planning-artifacts/decisions-assumptions.md#staging-custom-domain-traffic-switch-authorization--2026-12-03), fresh read-only Azure and GitHub checks confirmed: both `ca-etaye-demo--review-ip-restricted-180152` (weight 100) and `ca-etaye-demo--domain-202612031002` (weight 0) were active, `Healthy`, `Provisioned`, scale 0–1, with identical immutable API and Web image digests (`5a71c40ec434cf36b0ab08cabac7471b1bb9ed4f`) and `SPRING_FLYWAY_ENABLED=false`; `ca-etaye-demo--domain-202612031002` configured `ETAYE_CUSTOM_INGRESS_HOST=staging.etaye.app` and `ETAYE_WEB_ALLOWED_ORIGINS` for both hosts; certificate `etaye-staging-20261203` in `cae-etaye-demo` reported `Succeeded`, `CN=staging.etaye.app`, expiry `2027-03-03T08:33:40`, matching leaf SHA-256 `c44126681ab55d8ab68c426e53724012c0f8e8a455988e29adf38a4f7787d34b`; `tools/staging_ingress.py` passed with only `demo-operator` and `operator-university` and zero `ci-runner-*` rules; no `deliver-staging.yml` or `deploy-demo.yml` run was active; and `STAGING_PROMOTE` remained absent. Before the switch, `https://staging.etaye.app/connexion` returned `421` from the allowed university network because the older revision was still serving 100%.

Using the runbook command (`az containerapp ingress traffic set --revision-weight ca-etaye-demo--domain-202612031002=100`), traffic moved to `ca-etaye-demo--domain-202612031002` (100%, `RunningAtMaxScale`, 1 replica, `Healthy`). Read-back confirmed `Multiple` mode, `SniEnabled` for `staging.etaye.app`, `allowInsecure: false`, `SourceSha` `5a71c40ec434cf36b0ab08cabac7471b1bb9ed4f`, and `tools/staging_ingress.py` passing with only the two permanent operator rules. Live checks from the allowed university network verified:

- `http://staging.etaye.app/connexion` -> `301` redirect to `https://staging.etaye.app/connexion`
- `https://staging.etaye.app/` -> `200`, headless Chromium rendered `<h1>Étaye · Démonstration</h1>`
- `https://staging.etaye.app/connexion` -> `200`, ordinary TLS verification passed, no Basic challenge, expected security headers (`strict-transport-security: max-age=300`, `x-frame-options: DENY`, `cache-control: no-store`, `x-robots-tag: noindex, nofollow`, CSP), headless Chromium rendered `<h1>Se connecter</h1>` with sign-in form
- `https://ca-etaye-demo.jollysky-cdc941d1.belgiumcentral.azurecontainerapps.io/connexion` -> `200` with matching security headers
- `GET https://staging.etaye.app/api/v1/csrf` with `Origin: https://staging.etaye.app` -> `200`, `Access-Control-Allow-Origin: https://staging.etaye.app`, CSRF JSON payload and `__Host-etaye-session` cookie (`Path=/; Secure; HttpOnly; SameSite=Lax`)
- `GET https://staging.etaye.app/api/v1/csrf` with `Origin: https://evil.example.test` -> `403` (`Invalid CORS request`)
- Unauthenticated `GET https://staging.etaye.app/api/v1/practices/.../records/...` -> `401` (`application/problem+json`)
- `GET https://staging.etaye.app/connexion` with spoofed `Host: evil.example.test` -> `404` before Nginx

**Operator authenticated and mobile-network checks — 2026-12-03.** On the switched custom domain `https://staging.etaye.app`, Aymen ran `tools/smoke_authenticated.py` with his synthetic practice-A account (local evidence file `/tmp/etaye-auth.PZ4eOi/staging-domain-auth.json`, exit status `0`): `authenticated: passed`, with all five checks passing (`csrf-token-issued`, `sign-in-succeeds`, `reads-own-practice-record`, `refuses-foreign-record-on-own-route`, `refuses-foreign-record-on-foreign-route`). From an independent non-allowlisted mobile network, Aymen confirmed the site is unreachable (the exact HTTP status code was not recorded on the phone; pre-switch `403` was directly observed on both hostnames from a non-allowlisted workstation, and post-switch Azure read-back plus `tools/staging_ingress.py` confirm default-deny with only `demo-operator` and `operator-university`).

### Acceptance criteria summary (AT-053)

| Criterion | Status | Evidence / scope note |
|---|---|---|
| AC-1 (HTTPS custom domain + auth + non-allowlisted denial) | Met (with noted mobile-code limit) | `https://staging.etaye.app` serves valid Let's Encrypt TLS, passes `smoke_authenticated.py` (5/5 checks, exit `0`) and renders `/connexion` and `/` from allowlisted networks; pre-switch non-allowlisted workstation returned `403` on both hostnames, and post-switch mobile-network check confirmed the site is unreachable (exact HTTP code not recorded). |
| AC-2 (Renewal documented & exercised) | Met | [Staging domain runbook](../operations/staging-domain-runbook.md#4-renew-without-switching-application-traffic), live DNS-01 staging rehearsal, trusted issuance, and calendar reminder (`2027-02-01`). |
| AC-3 (Ingress never opened) | Met | `tools/staging_ingress.py`, `tools/check_infra_guard_rails.py`, and Azure ARM read-backs after every live step show only the permanent `/32` `Allow` rules (`demo-operator` and `operator-university`) and default-deny. |
| AC-4 (Cost checked with source) | Met | Sources linked in [runbook preflight](../operations/staging-domain-runbook.md#preflight-and-cost); no additional paid Azure/Let's Encrypt service added. |
| AC-5 (DNS/Azure rollback documented & rehearsed) | Documented; live DNS/unbind rehearsal deferred ([D-85](../planning-artifacts/deferred-work.md)) | Full rollback procedure documented in [runbook](../operations/staging-domain-runbook.md#rollback) and `ca-etaye-demo--review-ip-restricted-180152` retained at 0% for immediate traffic rollback; live DNS/binding detach-and-reattach rehearsal was not executed per operator instruction not to alter DNS or certificates. |
| AC-6 (No prod touch, no leaked secrets/IPs) | Met | Production untouched, `STAGING_PROMOTE` absent, `gitleaks` (`0` leaks), `check_log_hygiene.py`, `validate_docs.py` and diff IP checks clean. |
