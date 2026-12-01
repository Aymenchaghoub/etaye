# ADR-018 — Access and domain for staging and the prod skeleton

Status: Accepted by Aymen on 2026-12-01 (UD-109), on the choices A1, B1, C1, D1, E1 and F1 of the [access and domain review](../design/reviews/2026-12-01-access-domain-review.html). Date: 2026-12-01. Related: ADR-016 (environments), ADR-017 (secrets and migrations), UD-77, UD-107, UD-108.

**Not implemented.** This record fixes the rules. No Azure rule, secret, domain or workflow changes until the stories of the continuous-delivery milestone ship, each with its own phase 0 and Aymen's written authorization.

## Context

Verified on 2026-12-01 with `az`, read-only: the Container App ingress is external, HTTPS only, with one allow rule (Aymen's IPv4), single-revision mode and no custom domain; the secret `visitor-auth` for the Basic edge mode still exists for rollback; HSTS was measured at 300 seconds on 2026-11-28; the monthly budget is 1 EUR, the maximum replica count is 1 and the student spending limit is on. The automatic smoke checks of ADR-016 run on a GitHub-hosted runner, whose address changes. The domain check of 2026-11-28 found `etaye.fr` already registered and `etaye-app.fr` and `projet-etaye.fr` free, at about 6 to 7 EUR for a first year; it must be repeated before any purchase.

## Choice

1. **Smoke checks reach staging (A1).** The deployment job reads the public address of its own runner, adds it to the allow list of staging for the duration of the smoke checks and removes it in a step that always runs, even on failure. Every run first removes any test rule left by an earlier run. Staging stays private to Aymen.
2. **Who opens staging (B1).** Aymen only. A one-off reviewer is added by an address rule on request and removed afterwards.
3. **Prod access when activated (C1).** A showcase with synthetic data: the notice that only fictional data is used before sign-in, sign-in through the fictional identities only, the existing attempt limits, one replica at most, budget alerts, and a longer HSTS once a stable domain exists. The activation of prod, its domain and its cost are a separate decision.
4. **Domain (D1).** None for now. Staging keeps the generated Azure hostname. The domain is chosen and bought when prod is activated, after availability and price are checked again and with Aymen's approval of the spending.
5. **Basic fallback (E1).** The `visitor-auth` secret and the Basic mode are removed once the first automatic staging release has passed on the new chain and the rollback revision has been retired.
6. **Guard rails (F1).** The CI checks that the infrastructure keeps a maximum of one replica, no public ingress without an approved profile and no address rule left open at the end of a run, in addition to the existing budget alert.

## Alternatives not chosen

Smoke checks from inside Azure (one more job to build and keep); staging open to the internet behind the Basic credential (a pre-release build reachable by anyone, a password to rotate); a Basic credential for any reviewer of staging; a prod that is private or never public by default; buying a domain now; asking for `etaye.fr`; keeping the Basic fallback indefinitely; manual review of infrastructure changes only.

## Consequences

The deployment identity needs permission to edit the ingress restrictions of the staging app and no wider. A run that dies after adding the runner address leaves a rule open until the next run removes it, which the cleanup step and the CI check bound. Removing the Basic fallback removes one rollback path, which is why it waits for the new chain to be proven. The Azure managed certificate needs the ingress to be reachable by its issuer, so a custom domain on a restricted app needs an existing certificate: another reason to defer the domain.
