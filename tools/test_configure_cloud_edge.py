"""The host guard configuration of the web container: which hostnames the edge accepts (story 11.9, candidate label address)."""

import os
import subprocess
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "tools" / "configure_cloud_edge.sh"
DOMAIN = "jollysky-cdc941d1.belgiumcentral.azurecontainerapps.io"
HOST = f"ca-etaye-demo.{DOMAIN}"
CANDIDATE = f"ca-etaye-demo---candidate.{DOMAIN}"


def configure(**environment):
    with tempfile.TemporaryDirectory() as directory:
        env = {"PATH": os.environ["PATH"], "ETAYE_EDGE_CONFIG_DIR": directory, "ETAYE_EDGE_AUTH_MODE": "ip-restricted",
               "ETAYE_INGRESS_HOST": HOST}
        env.update(environment)
        result = subprocess.run(["sh", str(SCRIPT)], env=env, capture_output=True, text=True, check=False)
        written = Path(directory, "allowed-hosts.inc")
        return result, written.read_text(encoding="utf-8") if written.exists() else None


class EdgeHostsTest(unittest.TestCase):
    def test_only_the_application_hostname_is_accepted_by_default(self):
        result, hosts = configure()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(hosts.count(" 1;"), 1)
        self.assertIn(f'"{HOST}" 1;', hosts)

    def test_the_custom_alias_is_still_accepted(self):
        result, hosts = configure(ETAYE_CUSTOM_INGRESS_HOST="staging.example.test")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('"staging.example.test" 1;', hosts)

    def test_the_candidate_label_address_is_accepted_as_one_exact_name(self):
        result, hosts = configure(ETAYE_CANDIDATE_INGRESS_HOST=CANDIDATE)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn(f'"{CANDIDATE}" 1;', hosts)
        self.assertEqual(hosts.count(" 1;"), 2)
        self.assertNotIn("*", hosts)
        self.assertNotIn("~", hosts)

    def test_a_candidate_name_that_is_not_a_label_address_is_refused(self):
        for bad in (f"ca-etaye-demo--git-abc-1.{DOMAIN}", f"www.{DOMAIN}", HOST, "ca-etaye-demo---candidate.other.example.test",
                    "ca-etaye-demo---candidate", "*.example.test", f"other-app---candidate.{DOMAIN}", f"ca-etaye-demo---a---b.{DOMAIN}", f"ca-etaye-demo---candidate.{DOMAIN}\nevil.example.test",
                    f"CA-ETAYE-DEMO---CANDIDATE.{DOMAIN}"):
            with self.subTest(bad=bad):
                result, hosts = configure(ETAYE_CANDIDATE_INGRESS_HOST=bad)
                self.assertNotEqual(result.returncode, 0)
                self.assertIsNone(hosts)

    def test_a_candidate_that_equals_the_alias_is_refused(self):
        result, _ = configure(ETAYE_CUSTOM_INGRESS_HOST=CANDIDATE, ETAYE_CANDIDATE_INGRESS_HOST=CANDIDATE)
        self.assertNotEqual(result.returncode, 0)

    def test_the_candidate_variable_is_never_required(self):
        result, _ = configure(ETAYE_CANDIDATE_INGRESS_HOST="")
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_default_mode_is_ip_restricted_and_retired_basic_mode_is_refused(self):
        with tempfile.TemporaryDirectory() as directory:
            env = {"PATH": os.environ["PATH"], "ETAYE_EDGE_CONFIG_DIR": directory, "ETAYE_INGRESS_HOST": HOST}
            default_run = subprocess.run(["sh", str(SCRIPT)], env=env, capture_output=True, text=True, check=False)
            self.assertEqual(default_run.returncode, 0, default_run.stderr)
        for bad_mode in ("basic", "disabled", ""):
            with self.subTest(bad_mode=bad_mode):
                result, _ = configure(ETAYE_EDGE_AUTH_MODE=bad_mode)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("Invalid edge authentication mode.", result.stderr)


if __name__ == "__main__":
    unittest.main()
