"""Parity of the per-environment Azure parameters (story 11.1, AC-7).

The parameter files and the environment map are twins: a key present for one environment and absent for the
other is how a configuration drifts between staging and prod. These tests read the Bicep sources as text, so they
need neither Bicep nor Azure; tools/run_bicep_check.sh proves the files build.
"""

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
INFRA = ROOT / "infra" / "azure"
ENVIRONMENTS = ("staging", "prod")


def parameter_keys(name: str) -> list[str]:
    """Every declared parameter, whatever its type, in file order."""
    text = (INFRA / f"{name}.bicepparam").read_text(encoding="utf-8")
    return re.findall(r"^param\s+(\w+)\s*=", text, flags=re.MULTILINE)


def parameter_assignments(name: str) -> dict[str, str]:
    text = (INFRA / f"{name}.bicepparam").read_text(encoding="utf-8")
    return dict(re.findall(r"^param (\w+) = '([^']*)'$", text, flags=re.MULTILINE))


def environment_map() -> dict[str, dict[str, str]]:
    text = (INFRA / "environments.bicep").read_text(encoding="utf-8")
    block = re.search(r"var environments = \{(.*)\n\}", text, flags=re.DOTALL)
    assert block, "environments.bicep must define the `environments` variable"
    entries = {}
    for match in re.finditer(r"^  (\w+): \{\n(.*?)\n  \}", block.group(1), flags=re.DOTALL | re.MULTILINE):
        entries[match.group(1)] = dict(re.findall(r"^\s+(\w+): '([^']*)'$", match.group(2), flags=re.MULTILINE))
    return entries


class EnvironmentParameterParity(unittest.TestCase):
    def test_parameter_files_declare_the_same_keys(self):
        keys = {name: parameter_keys(name) for name in ENVIRONMENTS}
        self.assertEqual(keys["staging"], keys["prod"], "the two files must declare the same keys in the same order")
        self.assertIn("environmentName", keys["staging"])

    def test_parameter_files_select_their_own_environment(self):
        for name in ENVIRONMENTS:
            self.assertEqual(parameter_assignments(name)["environmentName"], name)

    def test_parameter_files_use_the_same_template(self):
        usings = {
            name: re.search(r"^using '([^']+)'$", (INFRA / f"{name}.bicepparam").read_text(encoding="utf-8"), re.MULTILINE)
            for name in ENVIRONMENTS
        }
        for name, found in usings.items():
            self.assertIsNotNone(found, f"{name}.bicepparam must start with a using statement")
        self.assertEqual(usings["staging"].group(1), usings["prod"].group(1))

    def test_environment_map_has_both_environments_with_the_same_fields(self):
        entries = environment_map()
        self.assertEqual(set(entries), set(ENVIRONMENTS))
        self.assertEqual(set(entries["staging"]), set(entries["prod"]))
        self.assertTrue(entries["staging"], "an environment entry must not be empty")

    def test_no_name_is_shared_between_environments(self):
        entries = environment_map()
        for field in entries["staging"]:
            if field == "tag":
                continue
            self.assertNotEqual(
                entries["staging"][field], entries["prod"][field], f"{field} must differ between environments"
            )

    def test_environment_tag_matches_the_key(self):
        for name, entry in environment_map().items():
            self.assertEqual(entry["tag"], name)

    def test_the_identity_proof_script_names_the_staging_app(self):
        # verify_staging_identity.sh keeps the app names as constants; the names map is their single home.
        script = (ROOT / "tools" / "verify_staging_identity.sh").read_text(encoding="utf-8")
        staging = environment_map()["staging"]
        self.assertIn(f"resource_group={staging['resourceGroup']}\n", script)
        self.assertIn(f"app={staging['containerApp']}\n", script)

    def test_prod_is_not_deployable_yet(self):
        # P1 (UD-111): the allowed list holds only staging until the prod activation story.
        for template in ("foundation.bicep", "app.bicep"):
            text = (INFRA / template).read_text(encoding="utf-8")
            allowed = re.search(r"@allowed\(\[([^\]]*)\]\)\s*\nparam environmentName", text)
            self.assertIsNotNone(allowed, f"{template} must restrict environmentName")
            self.assertEqual(re.findall(r"'(\w+)'", allowed.group(1)), ["staging"], template)


if __name__ == "__main__":
    unittest.main()
