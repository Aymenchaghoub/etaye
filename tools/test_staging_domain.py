import copy
import io
import json
import subprocess
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from staging_domain import APP, HOST, app_state, calendar_reminder, certificate_expiry, main, make_revision_plan, private_output


INGRESS = "ca-etaye-demo.example.belgiumcentral.azurecontainerapps.io"
REVISION = "ca-etaye-demo--known"
REVIEW_HOST = REVISION + INGRESS[INGRESS.index("."):]
RESOURCE_GROUP_ID = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg-etaye-demo"


def azure_fixture():
    app = {
        "id": f"{RESOURCE_GROUP_ID}/providers/Microsoft.App/containerApps/ca-etaye-demo",
        "name": APP, "tags": {"SourceSha": "a" * 40},
        "properties": {
            "provisioningState": "Succeeded", "workloadProfileName": "Consumption",
            "environmentId": f"{RESOURCE_GROUP_ID}/providers/Microsoft.App/managedEnvironments/cae-etaye-demo",
            "latestRevisionName": f"{APP}--latest",
            "configuration": {"activeRevisionsMode": "Multiple", "ingress": {
                "external": True, "allowInsecure": False, "fqdn": INGRESS,
                "ipSecurityRestrictions": [
                    {"name": "demo-operator", "action": "Allow", "ipAddressRange": "192.0.2.1/32"},
                    {"name": "operator-university", "action": "Allow", "ipAddressRange": "198.51.100.2/32"},
                ],
                "traffic": [{"revisionName": REVISION, "weight": 100}],
            }},
        },
    }
    revision = {
        "name": REVISION,
        "properties": {"active": True, "healthState": "Healthy", "template": {
            "revisionSuffix": "known", "scale": {"minReplicas": 0, "maxReplicas": 1},
            "containers": [
                {"name": "web", "image": "ghcr.io/aymenchaghoub/etaye-web@sha256:" + "b" * 64, "env": [
                    {"name": "ETAYE_INGRESS_HOST", "value": INGRESS},
                    {"name": "ETAYE_CUSTOM_INGRESS_HOST", "value": REVIEW_HOST},
                    {"name": "ETAYE_EDGE_AUTH_MODE", "value": "ip-restricted"},
                ]},
                {"name": "api", "image": "ghcr.io/aymenchaghoub/etaye-api@sha256:" + "c" * 64, "env": [
                    {"name": "ETAYE_WEB_ALLOWED_ORIGINS", "value": f"https://{INGRESS},https://{REVIEW_HOST}"},
                    {"name": "SPRING_DATASOURCE_PASSWORD", "secretRef": "db-runtime"},
                ]},
            ],
        }},
    }
    return app, revision


class RevisionPlanTest(unittest.TestCase):
    def test_patch_clones_the_pinned_revision_and_only_changes_the_host_and_origins(self):
        app, revision = azure_fixture()
        original = copy.deepcopy(revision)
        expected = copy.deepcopy(revision["properties"]["template"])
        expected["revisionSuffix"] = "domain-1234"
        web, api = expected["containers"]
        web["env"][1]["value"] = HOST
        api["env"][0]["value"] = f"https://{INGRESS},https://{HOST}"
        self.assertEqual(make_revision_plan(app, revision, "domain-1234"), {"properties": {"template": expected}})
        self.assertEqual(revision, original)

    def test_pending_label_wider_ingress_and_existing_binding_each_stop_the_plan(self):
        for key, value in (
            ("traffic", [{"revisionName": REVISION, "weight": 100, "label": "candidate"}]),
            ("ipSecurityRestrictions", [
                {"name": "demo-operator", "action": "Allow", "ipAddressRange": "192.0.2.0/24"},
                {"name": "operator-university", "action": "Allow", "ipAddressRange": "198.51.100.2/32"},
            ]),
            ("ipSecurityRestrictions", [{"name": "demo-operator", "action": "Allow", "ipAddressRange": "192.0.2.1/32"}]),
            ("ipSecurityRestrictions", []),
            ("ipSecurityRestrictions", [
                {"name": "demo-operator", "action": "Allow", "ipAddressRange": "192.0.2.1/32"},
                {"name": "operator-university", "action": "Allow", "ipAddressRange": "192.0.2.1/32"},
            ]),
            ("ipSecurityRestrictions", [
                {"name": "demo-operator", "action": "Allow", "ipAddressRange": "192.0.2.1/32"},
                {"name": "operator-university", "action": "Allow", "ipAddressRange": "198.51.100.2/32"},
                {"name": "unexpected", "action": "Allow", "ipAddressRange": "203.0.113.3/32"},
            ]),
            ("customDomains", [{"name": HOST}]),
        ):
            with self.subTest(key=key):
                app, _ = azure_fixture()
                app["properties"]["configuration"]["ingress"][key] = value
                with self.assertRaises(ValueError):
                    app_state(app)

    def test_plan_rejects_an_unreviewed_origin_or_another_source_revision(self):
        app, revision = azure_fixture()
        revision["properties"]["template"]["containers"][1]["env"][0]["value"] += ",https://unexpected.example.test"
        with self.assertRaisesRegex(ValueError, "additional aliases or origins"):
            make_revision_plan(app, revision, "domain-1234")
        revision["name"] = "ca-etaye-demo--different"
        with self.assertRaisesRegex(ValueError, "pinned serving revision"):
            make_revision_plan(app, revision, "domain-1234")

    def test_plan_rejects_an_app_outside_the_staging_environment(self):
        app, revision = azure_fixture()
        app["properties"]["environmentId"] = f"{RESOURCE_GROUP_ID}/providers/Microsoft.App/managedEnvironments/other"
        with self.assertRaisesRegex(ValueError, "expected settled Consumption configuration"):
            make_revision_plan(app, revision, "domain-1234")

    def test_cli_writes_a_private_plan_from_two_read_only_commands(self):
        app, revision = azure_fixture()
        responses = [
            subprocess.CompletedProcess("az", 0, json.dumps(app)),
            subprocess.CompletedProcess("az", 0, json.dumps(revision)),
        ]
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "plan.json"
            args = ["prepare-revision", "--expected-revision", REVISION, "--suffix", "domain-1234", "--output", str(path)]
            with patch("staging_domain.subprocess.run", side_effect=[*responses, subprocess.CompletedProcess("git", 128)]) as run:
                self.assertEqual(main(args), 0)
            azure_calls = [call.args[0] for call in run.call_args_list if call.args[0][0] == "az"]
            self.assertEqual([call[:4] for call in azure_calls],
                             [("az", "containerapp", "show", "-g"), ("az", "containerapp", "revision", "show")])
            self.assertEqual(path.stat().st_mode & 0o777, 0o600)
            self.assertEqual(json.loads(path.read_text()), make_revision_plan(app, revision, "domain-1234"))

    def test_cli_fails_closed_without_printing_azure_diagnostics(self):
        app, _ = azure_fixture()
        failures = [
            (subprocess.CompletedProcess("az", 1, "", "private upstream diagnostic"), "Azure read failed"),
            (subprocess.CompletedProcess("az", 0, "private upstream diagnostic"), "local command"),
            (subprocess.CompletedProcess("az", 0, "{}"), "missing an expected staging field"),
            (subprocess.CompletedProcess("az", 0, json.dumps(app)), "serving revision changed"),
        ]
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "plan.json"
            args = ["prepare-revision", "--expected-revision", "ca-etaye-demo--stale", "--suffix", "domain-1234", "--output", str(path)]
            for response, message in failures:
                with self.subTest(message=message), patch("staging_domain.subprocess.run", return_value=response) as run, \
                        patch("staging_domain.sys.stderr", new_callable=io.StringIO) as errors:
                    self.assertEqual(main(args), 1)
                    self.assertIn(message, errors.getvalue())
                    self.assertNotIn("private upstream diagnostic", errors.getvalue())
                    self.assertEqual(run.call_count, 1)
                    self.assertFalse(path.exists())


class CertificateTest(unittest.TestCase):
    def create_certificate(self, directory, name):
        subprocess.run(["openssl", "req", "-new", "-x509", "-noenc", "-newkey", "rsa:2048",
                        "-subj", "/CN=Temporary test certificate", "-days", "40", "-addext", f"subjectAltName=DNS:{name}",
                        "-keyout", str(directory / "key.pem"), "-out", str(directory / "cert.pem")],
                       check=True, capture_output=True)
        return directory / "cert.pem"

    def test_local_rehearsal_trusts_only_the_explicit_ca_and_exact_hostname(self):
        with tempfile.TemporaryDirectory() as temp:
            directory = Path(temp)
            certificate = self.create_certificate(directory, HOST)
            expiry = certificate_expiry(certificate, certificate, certificate)
            with self.assertRaisesRegex(ValueError, "chain"):
                certificate_expiry(certificate, certificate)
            self.assertIsNotNone(expiry.tzinfo)
            certificate = self.create_certificate(directory, "unrelated.example.test")
            with self.assertRaisesRegex(ValueError, "exactly"):
                certificate_expiry(certificate, certificate, certificate)

    def test_reminder_uses_actual_expiry_and_does_not_replace_an_existing_file(self):
        with tempfile.TemporaryDirectory() as temp:
            certificate = self.create_certificate(Path(temp), HOST)
            expiry = certificate_expiry(certificate, certificate, certificate)
            output = Path(temp) / "reminder.ics"
            args = SimpleNamespace(certificate=certificate, chain=certificate, output=output)
            with patch("staging_domain.certificate_expiry", return_value=expiry):
                calendar_reminder(args)
            self.assertIn(b"BEGIN:VALARM\r\n", output.read_bytes())
            self.assertEqual(output.stat().st_mode & 0o777, 0o600)
            with self.assertRaisesRegex(ValueError, "new output"):
                private_output(output)

    def test_reminder_inside_the_renewal_window_has_a_future_alarm(self):
        now = datetime(2026, 12, 3, 23, 45, tzinfo=timezone.utc)
        expiry = now + timedelta(days=20)
        with tempfile.TemporaryDirectory() as temp:
            output = Path(temp) / "reminder.ics"
            args = SimpleNamespace(certificate=None, chain=None, output=output)
            with patch("staging_domain.certificate_expiry", return_value=expiry), \
                    patch("staging_domain.datetime", wraps=datetime) as clock:
                clock.now.return_value = now
                calendar_reminder(args)
            content = output.read_text()
            start = next(line.removeprefix("DTSTART:") for line in content.splitlines() if line.startswith("DTSTART:"))
            renewal = datetime.strptime(start, "%Y%m%dT%H%M%SZ").replace(tzinfo=timezone.utc)
            self.assertEqual(renewal.date().isoformat(), "2026-12-04")
            self.assertIn("TRIGGER:-PT1H", content)
            self.assertLess(now, renewal - timedelta(hours=1))
            self.assertLess(renewal, expiry)

    def test_package_rejects_an_empty_passphrase_before_publishing_the_pfx(self):
        with tempfile.TemporaryDirectory() as temp:
            directory = Path(temp)
            certificate = self.create_certificate(directory, HOST)
            expiry = certificate_expiry(certificate, certificate, certificate)
            path = directory / "cert.pfx"
            args = ["package", "--certificate", str(certificate), "--chain", str(certificate),
                    "--private-key", str(directory / "key.pem"), "--output", str(path)]
            real_run = subprocess.run

            def export_without_password(command, **kwargs):
                if command[:3] == ["openssl", "pkcs12", "-export"]:
                    command = [*command, "-passout", "pass:"]
                return real_run(command, **kwargs)

            with patch("staging_domain.certificate_expiry", return_value=expiry), \
                    patch("staging_domain.sys.stdin.isatty", return_value=True), \
                    patch("staging_domain.subprocess.run", side_effect=export_without_password), \
                    patch("staging_domain.sys.stderr", new_callable=io.StringIO) as errors:
                self.assertEqual(main(args), 1)
                self.assertIn("nonempty export passphrase", errors.getvalue())
            self.assertFalse(path.exists())
