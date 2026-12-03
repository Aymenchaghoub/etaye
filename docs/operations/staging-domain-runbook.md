# Attach and renew staging.etaye.app

Scope is the existing staging app and its operator-only ingress. [UD-122, UD-123](../planning-artifacts/decisions-assumptions.md#domain-attachment-choices--2026-12-02) and [UD-130](../planning-artifacts/decisions-assumptions.md#conditional-authorization-of-story-118--2026-12-03) govern it. Aymen publishes the Name.com records, owns the private key and performs certificate import and binding in Azure under his own account. The CI identity keeps its current app-scoped role. Use one operator maintenance window with no staging delivery running. Keep `STAGING_PROMOTE` absent during the procedure.

## Preflight and cost

- Read Azure before each live step. The app is `ca-etaye-demo` in `rg-etaye-demo`, inside `cae-etaye-demo`, with Consumption, Multiple revisions, one named revision at 100%, HTTPS only and the permanent operator IPv4 `/32` rules (`demo-operator` and `operator-university` under [UD-137](../planning-artifacts/decisions-assumptions.md#dual-permanent-operator-ip-allowlist-for-staging--2026-12-03), default-deny for all other addresses; the university `/32` address may be shared or change without automatically widening the mask). On 2026-12-03 Azure confirmed this state, with `staging.etaye.app` bound after UD-135. The app Bicep provisioning template uses Single mode. Use the template-only revision plan below for the live app to preserve its Multiple mode, exact ingress and secret references. `infra/azure/staging.bicepparam` configures the environment foundation. The separate app template describes the optional exact staging hostname and its existing certificate resource ID.
- Name.com authoritative DNS was verified on 2026-12-03. The current staging A answer matches a random subdomain and the parked apex, suggesting a parking wildcard. Check **Manage DNS Records** for an exact staging A/AAAA or conflicting redirect before you add a CNAME. Preserve the apex, `www` and wildcard. If an exact staging record exists, record it for rollback and replace only that name after reviewing the diff. The Azure TXT and ACME TXT were absent. Verify authoritative and public recursive answers after every edit. [Name.com CNAME instructions](https://www.name.com/support/articles/115004895548-adding-a-cname-record)
- Let's Encrypt charges no certificate fee. Microsoft's current Consumption billing pages list usage and request charges and no separate imported-certificate or custom-domain meter. This plan uses the existing environment with no additional service or plan change. Both active revisions can briefly consume resources during tests. Name.com's public standard .app price is USD 26.99/year for renewal as checked on 2026-12-03. Confirm the amount, tax and date for the registered domain in **My Domains** before an actual renewal. That account-specific quote was not observed. [Let's Encrypt FAQ](https://letsencrypt.org/docs/faq/) · [Azure Consumption billing](https://learn.microsoft.com/en-us/azure/container-apps/billing) · [Azure certificate options](https://learn.microsoft.com/en-us/azure/container-apps/certificates-overview) · [Name.com standard .app listing](https://www.name.com/tr-tr/domains/app) · [Renewal instructions](https://cs.name.com/hc/en-us/articles/206043427-Renewing-a-domain-name)

## 1. Rehearse DNS-01 from the workstation

Install Certbot through its official package instructions if it is missing, then check `certbot --version` and `openssl version`. The local helper uses OpenSSL 3. Run from the reviewed checkout. Use a private directory outside Git and disable shell tracing. Keep your ACME account, keys and PFX passphrases there or in the password manager. Azure's imported certificate also holds the corresponding private key. The checkout and GitHub receive neither certificate material nor passphrases. [Certbot installation](https://certbot.eff.org/instructions) · [Certbot manual DNS](https://eff-certbot.readthedocs.io/en/stable/using.html) · [Let's Encrypt staging](https://letsencrypt.org/docs/staging-environment/)

On the current workstation, Certbot 5.10.0 also runs with `uvx --from certbot==5.10.0 certbot`. Use that in place of `certbot` in the command below if the binary is absent. [Certbot release](https://pypi.org/project/certbot/5.10.0/)

```bash
set +x
umask 077
store="$HOME/.local/share/etaye/staging-domain"
mkdir -p -m 700 "$store"
certbot certonly --manual --preferred-challenges dns --test-cert \
  --cert-name etaye-staging-rehearsal -d staging.etaye.app \
  --config-dir "$store/test/config" --work-dir "$store/test/work" --logs-dir "$store/test/logs"
```

In Name.com, open `etaye.app` → **Manage DNS Records**. Add TXT with Host `_acme-challenge.staging` and the value printed by Certbot. Keep the default TTL or 300 seconds. While Certbot waits, compare that TXT answer from each authoritative server and a public resolver with the challenge. Continue in Certbot only when the exact expected answer is visible. After success, remove only the TXT value you added. Keep both the ACME account and certificate files in the private rehearsal directory.

```bash
for server in $(dig +short etaye.app NS); do
  dig @"$server" +short _acme-challenge.staging.etaye.app TXT
done
dig @1.1.1.1 +short _acme-challenge.staging.etaye.app TXT
```

Download the matching public staging CA trust file into the private directory using the issuer's [staging roots page](https://letsencrypt.org/docs/staging-environment/#root-certificates). Use it for this verification alone. The following package operation validates the chain and the exact SAN before creating a password-protected PFX. Enter its passphrase at the OpenSSL prompt.

```bash
test_cert="$store/test/config/live/etaye-staging-rehearsal"
python3 tools/staging_domain.py package \
  --certificate "$test_cert/cert.pem" --chain "$test_cert/chain.pem" \
  --private-key "$test_cert/privkey.pem" --staging-ca "$store/staging-ca.pem" \
  --output "$store/rehearsal.pfx"
```

The DNS-01 rehearsal proves test issuance and local verification. Record the expiry and outcome in the private evidence. Local PFX preparation is available for testing. Importing a rehearsal PFX into Azure needs separate approval. If approved, use a unique name and keep it unbound.

## 2. Issue and import the trusted certificate

Proceed with trusted issuance only after separate operator authorization. [UD-134](../planning-artifacts/decisions-assumptions.md#trusted-staging-certificate-issuance-authorization--2026-12-03) authorized the recorded issuance. Repeat DNS-01 with a fresh TXT value for an approved issuance. Keep the real account and keys separate from staging and use a distinct name for each PFX.

```bash
certbot certonly --manual --preferred-challenges dns \
  --cert-name etaye-staging -d staging.etaye.app \
  --config-dir "$store/live/config" --work-dir "$store/live/work" --logs-dir "$store/live/logs"
live_cert="$store/live/config/live/etaye-staging"
stamp=$(date -u +%Y%m%d)
python3 tools/staging_domain.py package \
  --certificate "$live_cert/cert.pem" --chain "$live_cert/chain.pem" \
  --private-key "$live_cert/privkey.pem" --output "$store/staging-$stamp.pfx"
```

After the operator approves trusted certificate import, sign in to the Azure portal and choose the existing `cae-etaye-demo` environment, **Certificates → Bring your own certificates → Add**. Use a unique name such as `etaye-staging-20261203`, upload the corresponding trusted PFX and supply the passphrase in the portal. Read back the subject and expiry. This writes at environment scope, so a staging CI identity assigned only to the app cannot import the certificate. Keep the resulting certificate resource ID and expiry in the private evidence. [Microsoft bring-your-own certificate procedure](https://learn.microsoft.com/en-us/azure/container-apps/custom-domains-certificates)

## 3. Prepare the configuration-only revision and bind the name

Read the current generated hostname and the domain verification code directly in the app's **Custom domains** blade. After the operator approves the permanent DNS changes, add the following records in Name.com for `etaye.app`. Do not alter ingress, the apex, `www` or the DNS wildcard. The Azure binding requires its own explicit operator approval.

| Type | Host | Value |
|---|---|---|
| CNAME | `staging` | The generated hostname of `ca-etaye-demo`, with no scheme or path |
| TXT | `asuid.staging` | The app's exact Custom Domain Verification ID, copied privately |

Use the following commands to prepare and inspect a revision with the same immutable images as the current 100% revision and only the origin settings changed. The previous revision retains its own review hostname. The plan reads Azure and creates a local file only. Review the compact, safe allowlist projection. Keep the full payload private because it contains operational settings. Use a fresh suffix.

```bash
suffix="domain-$(date -u +%Y%m%d%H%M)"
plan="$store/$suffix.json"
source_revision=$(az containerapp show -g rg-etaye-demo -n ca-etaye-demo \
  --query 'properties.configuration.ingress.traffic[?weight==`100`].revisionName | [0]' -o tsv)
python3 tools/staging_domain.py prepare-revision --expected-revision "$source_revision" --suffix "$suffix" --output "$plan"
jq '.properties.template | {revisionSuffix, images: [.containers[].image], scale}' "$plan"
candidate="ca-etaye-demo--$suffix"
app_id=$(az containerapp show -g rg-etaye-demo -n ca-etaye-demo --query id -o tsv)
```

The next step changes Azure. Before applying, confirm that no delivery is running and the saved revision still has 100% of the traffic. If anything in Azure changed, rerun the plan with a fresh suffix and review it again. Run this template-only update under the operator's Azure sign-in. It leaves the old revision at 100% and adds the configuration-only candidate at 0%.

```bash
az rest --method patch --url "https://management.azure.com$app_id?api-version=2025-07-01" \
  --body "@$plan" --only-show-errors --output none
az containerapp revision show -g rg-etaye-demo -n ca-etaye-demo --revision "$candidate" \
  --query '{active:properties.active, weight:properties.trafficWeight, health:properties.healthState, images:properties.template.containers[].image}'
```

Wait for the candidate to be active and Healthy, with the reviewed digests and 0% weight. Confirm the app is still in Multiple mode and the permanent operator rules (`demo-operator` and `operator-university`) are unchanged. Go to the app's **Networking → Custom domains → Add custom domain → Bring your own certificate**. Enter `staging.etaye.app`, choose the trusted imported certificate and validate the CNAME. The old revision still receives traffic at this point and may reject the new host with 421 until the next step. For the explicitly approved configuration-only switch, set the candidate to 100% under the same operator account. The images and `SourceSha` stay paired because the candidate cloned the serving revision.

```bash
az containerapp ingress traffic set -g rg-etaye-demo -n ca-etaye-demo \
  --revision-weight "$candidate=100" --output none
```

Read back the two permanent `/32` rules (`demo-operator` and `operator-university`) and the weight and verify from both networks. From an allowed operator address, check hostname, chain, expiry, HTTPS `/connexion`, authenticated read and wrong-practice denial, CSRF, same-origin API and secure-cookie behavior with the synthetic accounts. From an independent non-allowlisted network, require 403 on the alias and generated hostname. Check the generated hostname still loads from the operator address. `curl` must perform ordinary TLS verification. Record only response status, test names and public certificate metadata. The [private rollout procedure](cloud-demo-access.md#private-rollout-and-rollback) lists route expectations.

```bash
curl -sS --max-time 90 --output /dev/null --write-out '%{http_code}\n' https://staging.etaye.app/connexion
```

Run the same command on both networks. Expect 200 from the operator address and 403 from the independent address. Run it again using the generated Azure hostname.

### Rollback

If a post-bind check fails, restore the previous 100% revision first and confirm its tag and ingress in a read-back:

```bash
az containerapp ingress traffic set -g rg-etaye-demo -n ca-etaye-demo \
  --revision-weight "$source_revision=100" --output none
```

Remove only the `staging.etaye.app` binding using **Custom domains**. Aymen removes the exact staging CNAME and verification TXT, and restores any exact staging record saved in preflight. Compare DNS again and confirm that the generated hostname serves the previous app and independent traffic is still denied. Preserve the prior revision and certificates until any removal is separately approved. The database and the deployment promotion variable are outside this rollback.

The rollback acceptance test needs a separate operator-approved rehearsal of the binding and DNS reversal. When using the real staging name, record the initial successful two-network check, execute the rollback above, then confirm the restored traffic, tag, ingress and DNS. Keep the trusted certificate available for reattachment. With approval, reapply the rehearsed DNS and binding, confirm the reviewed candidate is healthy with the expected images, and restore its 100% pin using the approved traffic switch. Repeat the two-network checks before recording the name as active. If either check fails, repeat the rollback above.

## 4. Renew without switching application traffic

After trusted issuance, generate a calendar reminder from the certificate's observed expiry. It schedules renewal 30 days before expiry, or the next day for a certificate already in the renewal window. The event starts at 09:00 UTC and the alert is one hour earlier. Import the file into your calendar. **Next renewal: 2027-02-01.** The current private certificate expires on 2027-03-03 at 08:33:40 UTC. Its reminder was generated in `~/.local/share/etaye/staging-domain/staging-etaye-app-renewal-2027-02-01.ics` and awaits import. Let's Encrypt plans shorter default lifetimes from February 2027, so derive the date from each issued certificate.

```bash
python3 tools/staging_domain.py reminder \
  --certificate "$live_cert/cert.pem" --chain "$live_cert/chain.pem" \
  --output "$store/staging-renewal-$stamp.ics"
```

Rehearse the manual DNS-01 flow. At the agreed renewal date, rerun the trusted `certbot certonly` command with `--force-renewal` and use the fresh challenge values. Package the resulting certificate, import it under a new name, and change only the hostname's SNI binding. Keep the same traffic pin and ingress rules. Compare the observed certificate identity and expiry with the new leaf and repeat the two-network checks. If it fails, rebind the last valid certificate while it is still available. Replace the old calendar reminder with the one from the newly verified certificate and update the cockpit and this runbook. [Let's Encrypt default lifetime changes](https://letsencrypt.org/2026/10/07/64-day-certs.html)
