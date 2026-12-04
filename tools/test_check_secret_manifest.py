import copy
import json
import shutil
import tempfile
import unittest
from pathlib import Path

import check_secret_manifest as check

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = json.loads((ROOT / check.MANIFEST).read_text(encoding="utf-8"))
BICEP = (ROOT / check.BICEP).read_text(encoding="utf-8")
ROTATION = (ROOT / check.ROTATION).read_text(encoding="utf-8")
WORKFLOWS = {path.name: path.read_text(encoding="utf-8") for path in sorted((ROOT / ".github/workflows").glob("*.yml"))}


def mutated(mutate):
    manifest = copy.deepcopy(MANIFEST)
    mutate(manifest)
    return manifest


class SecretManifestTest(unittest.TestCase):
    def problems(self, manifest=MANIFEST, workflows=WORKFLOWS, bicep=BICEP, rotation=ROTATION):
        return check.check(manifest, workflows, bicep, rotation)

    def assertFails(self, problems, fragment):
        self.assertTrue(any(fragment in problem for problem in problems), f"{fragment!r} not in {problems}")

    def test_the_repository_agrees_with_its_manifest(self):
        self.assertEqual([], self.problems())

    def test_main_reports_success_and_failure(self):
        self.assertEqual(0, check.main(ROOT))
        with tempfile.TemporaryDirectory() as directory:
            for name in (".github/workflows", "infra/azure", "docs/operations"):
                shutil.copytree(ROOT / name, Path(directory) / name)
            manifest = Path(directory) / check.MANIFEST
            manifest.write_text(manifest.read_text(encoding="utf-8").replace('"SONAR_TOKEN", "usedBy"', '"SONAR_RENAMED", "usedBy"'), encoding="utf-8")
            self.assertEqual(1, check.main(directory))

    def test_a_workflow_secret_missing_from_the_manifest_fails(self):
        workflows = dict(WORKFLOWS, **{"new.yml": "env:\n  X: ${{ secrets.NEW_SECRET_TOKEN }}\n"})
        self.assertFails(self.problems(workflows=workflows), "NEW_SECRET_TOKEN")

    def test_a_workflow_variable_missing_from_the_manifest_fails(self):
        workflows = dict(WORKFLOWS, **{"new.yml": "if: ${{ vars.NEW_SWITCH == 'true' }}\n"})
        self.assertFails(self.problems(workflows=workflows), "NEW_SWITCH")

    def test_references_in_unbraced_conditions_brackets_and_second_positions_are_seen(self):
        for line in ("if: vars.NEW_SWITCH == 'true'", "X: ${{ secrets.KNOWN_ONE || secrets.NEW_SECOND }}",
                     "X: ${{ secrets['NEW_BRACKET'] }}"):
            name = line.split("NEW_")[1].split()[0].strip("'\"]}")
            workflows = dict(WORKFLOWS, **{"new.yml": line + "\n"})
            self.assertFails(self.problems(workflows=workflows), "NEW_" + name)

    def test_names_and_contexts_are_read_without_regard_to_case(self):
        for line in ("X: ${{ SECRETS.new_lower_secret }}", "X: ${{ Vars.New_Mixed }}", "X: ${{ secrets['new_bracket_lower'] }}"):
            workflows = dict(WORKFLOWS, **{"new.yml": line + "\n"})
            self.assertFails(self.problems(workflows=workflows), line.split(".")[-1].split("'")[1].upper() if "'" in line else line.split(".")[-1].split(" ")[0].upper())
        workflows = dict(WORKFLOWS, **{"new.yml": "X: ${{ TOJSON(secrets) }}\n"})
        self.assertFails(self.problems(workflows=workflows), "whole secrets or vars context")

    def test_a_token_like_string_in_any_field_fails(self):
        def leak(manifest):
            manifest["githubEnvironments"]["staging"]["secrets"][0]["note"] = "Abcdefghijklmnopqrstuvwxyz0123456789_-Xy"
            manifest["githubEnvironments"]["staging"]["secrets"][1]["where"] = "ghp_" + "a" * 8
        problems = self.problems(mutated(leak))
        self.assertFails(problems, "looks like a value")
        self.assertEqual(2, len([p for p in problems if "looks like a value" in p]))

    def mounted_fixture(self):
        manifest = mutated(lambda item: item["containerApp"]["secrets"].append(
            {"name": "mounted-key", "mountedAs": "/run/etaye-secrets", "rotation": "receipt-signing-key"}
        ))
        bicep = BICEP.replace(
            "{ name: 'db-identity', value: identityPassword }",
            "{ name: 'db-identity', value: identityPassword }\n        { name: 'mounted-key', value: mountedKey }",
        ).replace(
            "          env: [\n            { name: 'ETAYE_INGRESS_HOST'",
            "          volumeMounts: [\n            {\n              volumeName: 'mounted-key'\n              mountPath: '/run/etaye-secrets'\n            }\n          ]\n          env: [\n            { name: 'ETAYE_INGRESS_HOST'",
        ).replace(
            "      scale: {",
            "      volumes: [\n        {\n          name: 'mounted-key'\n          storageType: 'Secret'\n          secrets: [ { secretRef: 'mounted-key', path: 'mounted' } ]\n        }\n      ]\n      scale: {",
        )
        self.assertIn("volumeMounts:", bicep)
        self.assertIn("volumes:", bicep)
        return manifest, bicep

    def test_a_multi_line_secret_declaration_is_read(self):
        bicep = BICEP.replace("{ name: 'db-identity', value: identityPassword }", "{ name: 'db-identity', value: identityPassword }\n        {\n          name: 'extra-key'\n          value: extraKey\n        }")
        self.assertFails(self.problems(bicep=bicep), "declares the secret extra-key")
        env = BICEP.replace("{ name: 'ETAYE_IDENTITY_PASSWORD', secretRef: 'db-identity' }", "{\n  name: 'ETAYE_IDENTITY_PASSWORD'\n  secretRef: 'db-runtime'\n}")
        self.assertFails(self.problems(bicep=env), "ETAYE_IDENTITY_PASSWORD")

    def test_a_secrets_list_that_cannot_be_read_fails_instead_of_passing(self):
        unreadable = BICEP.replace("name: 'db-runtime', value:", "value: runtimePassword, name_: 'db-runtime', other:")
        unreadable = unreadable.replace("{ name: 'db-identity', value: identityPassword }", "{ value: identityPassword, label: 'db-identity' }")
        self.assertFails(self.problems(bicep=unreadable), "cannot be read by these rules")

    def test_a_mounted_path_the_template_does_not_mount_fails(self):
        manifest, bicep = self.mounted_fixture()
        self.assertEqual([], self.problems(manifest=manifest, bicep=bicep))
        self.assertFails(self.problems(manifest=manifest, bicep=bicep.replace("mountPath: '/run/etaye-secrets'", "mountPath: '/run/elsewhere'")), "does not put that secret in a volume mounted there")

    def test_a_declaration_with_the_value_first_is_still_read(self):
        bicep = BICEP.replace("{ name: 'db-identity', value: identityPassword }", "{ name: 'db-identity', value: identityPassword }\n        {\n          value: extraValue\n          name: 'extra-key'\n        }")
        self.assertFails(self.problems(bicep=bicep), "declares the secret extra-key")

    def test_one_unreadable_entry_among_readable_ones_fails(self):
        bicep = BICEP.replace("{ name: 'db-identity', value: identityPassword }", "{ name: 'db-identity', value: identityPassword }\n        { label: 'odd', value: oddValue }")
        self.assertFails(self.problems(bicep=bicep), "1 secrets list entry(ies) cannot be read")

    def test_a_variable_among_the_secrets_entries_fails_instead_of_being_skipped(self):
        bicep = BICEP.replace("{ name: 'db-identity', value: identityPassword }", "{ name: 'db-identity', value: identityPassword }\n        extraSecret")
        self.assertNotEqual(bicep, BICEP)
        self.assertFails(self.problems(bicep=bicep), "1 secrets list entry(ies) cannot be read")

    def test_a_bracket_inside_a_string_does_not_hide_a_secrets_entry(self):
        bicep = BICEP.replace("{ name: 'db-identity', value: identityPassword }", "{ name: 'db-identity', value: identityPassword }\n        { name: 'extra-key', value: ']' }")
        self.assertNotEqual(bicep, BICEP)
        self.assertFails(self.problems(bicep=bicep), "declares the secret extra-key")
        braces = BICEP.replace("{ name: 'db-identity', value: identityPassword }", "{ name: 'db-identity', value: identityPassword }\n        { name: 'other-key', value: '}{[' }")
        self.assertFails(self.problems(bicep=braces), "declares the secret other-key")

    def test_an_unterminated_secrets_list_fails(self):
        self.assertEqual(check._list_objects("secrets: [ { name: 'a', value: x }", "secrets"), ["{ name: 'a', value: x }", "<unterminated list>"])
        self.assertEqual(check._list_objects("secrets: [ 'it\\'s ]', x ]", "secrets"), ["'it\\'s ]'", "x"])

    def test_a_commented_out_mount_is_not_a_mount(self):
        manifest, base_bicep = self.mounted_fixture()
        bicep = base_bicep.replace("mountPath: '/run/etaye-secrets'", "// mountPath: '/run/etaye-secrets'\n          mountPath: '/run/elsewhere'")
        self.assertNotEqual(bicep, base_bicep)
        self.assertFails(self.problems(manifest=manifest, bicep=bicep), "does not put that secret in a volume mounted there")
        block = base_bicep.replace("mountPath: '/run/etaye-secrets'", "mountPath: '/run/elsewhere' /* mountPath: '/run/etaye-secrets' */")
        self.assertFails(self.problems(manifest=manifest, bicep=block), "does not put that secret in a volume mounted there")

    def test_a_double_slash_inside_a_string_is_not_a_comment(self):
        self.assertEqual(check.strip_bicep_comments("a: 'https://x/y' // note"), "a: 'https://x/y' ")

    def test_the_secret_must_be_in_the_volume_that_is_mounted(self):
        manifest, base_bicep = self.mounted_fixture()
        swapped = base_bicep.replace("{ secretRef: 'mounted-key', path: 'mounted' }", "{ secretRef: 'db-runtime', path: 'mounted' }")
        self.assertNotEqual(swapped, base_bicep)
        self.assertFails(self.problems(manifest=manifest, bicep=swapped), "does not put that secret in a volume mounted there")
        renamed = base_bicep.replace("volumeName: 'mounted-key'", "volumeName: 'another-volume'")
        self.assertNotEqual(renamed, base_bicep)
        self.assertFails(self.problems(manifest=manifest, bicep=renamed), "does not put that secret in a volume mounted there")

    def test_yaml_workflows_are_scanned_too(self):
        with tempfile.TemporaryDirectory() as directory:
            for name in (".github/workflows", "infra/azure", "docs/operations"):
                shutil.copytree(ROOT / name, Path(directory) / name)
            (Path(directory) / ".github/workflows/new.yaml").write_text("X: ${{ secrets.NEW_YAML_TOKEN }}\n", encoding="utf-8")
            self.assertEqual(1, check.main(directory))

    def test_a_commented_reference_is_not_a_use(self):
        workflows = dict(WORKFLOWS, **{"new.yml": "# ${{ secrets.NEW_COMMENTED }}\n"})
        self.assertEqual([], self.problems(workflows=workflows))

    def test_passing_the_whole_context_on_fails(self):
        for line in ("    secrets: inherit", "X: ${{ toJSON(secrets) }}", "X: ${{ secrets }}"):
            workflows = dict(WORKFLOWS, **{"new.yml": line + "\n"})
            self.assertFails(self.problems(workflows=workflows), "whole secrets or vars context")

    def test_a_listed_name_no_workflow_reads_fails(self):
        def add(manifest):
            manifest["githubEnvironments"]["staging"]["secrets"].append(
                {"name": "STAGING_UNUSED_KEY", "usedBy": ["deliver-staging.yml"], "rotation": "STAGING_DB_OWNER_URL"})
        self.assertFails(self.problems(mutated(add)), "STAGING_UNUSED_KEY is listed")

    def test_a_workflow_reading_a_name_for_another_file_fails(self):
        def drop(manifest):
            manifest["githubEnvironments"]["staging"]["secrets"][0]["usedBy"].remove("verify-staging-database.yml")
        self.assertFails(self.problems(mutated(drop)), "STAGING_DB_OWNER_URL is read by verify-staging-database.yml")

    def test_a_secret_declared_by_the_template_but_not_listed_fails(self):
        bicep = BICEP.replace("{ name: 'db-identity', value: identityPassword }",
                              "{ name: 'db-identity', value: identityPassword }\n        { name: 'extra-key', value: extraKey }")
        self.assertFails(self.problems(bicep=bicep), "declares the secret extra-key")

    def test_a_listed_container_secret_the_template_lacks_fails(self):
        bicep = BICEP.replace("{ name: 'db-identity', value: identityPassword }", "")
        self.assertFails(self.problems(bicep=bicep), "does not declare it")

    def test_an_environment_variable_mapped_to_another_secret_fails(self):
        bicep = BICEP.replace("{ name: 'ETAYE_IDENTITY_PASSWORD', secretRef: 'db-identity' }",
                              "{ name: 'ETAYE_IDENTITY_PASSWORD', secretRef: 'db-runtime' }")
        self.assertFails(self.problems(bicep=bicep), "ETAYE_IDENTITY_PASSWORD")

    def test_a_reference_to_an_undeclared_secret_fails(self):
        bicep = BICEP.replace("secretRef: 'db-identity'", "secretRef: 'db-missing'")
        self.assertFails(self.problems(bicep=bicep), "db-missing")

    def test_a_secret_without_a_rotation_entry_fails(self):
        def drop(manifest):
            del manifest["containerApp"]["secrets"][0]["rotation"]
        self.assertFails(self.problems(mutated(drop)), "db-runtime has no rotation entry")

    def test_a_rotation_section_that_is_not_written_fails(self):
        rotation = ROTATION.replace("## receipt-signing-key", "## something-else")
        self.assertFails(self.problems(rotation=rotation), "receipt-signing-key has no section")

    def test_a_value_in_the_manifest_fails(self):
        def leak(manifest):
            manifest["githubEnvironments"]["staging"]["secrets"][0]["value"] = "x"
            manifest["githubEnvironments"]["staging"]["secrets"][1]["note"] = "postgresql://user@host/db"
        problems = self.problems(mutated(leak))
        self.assertFails(problems, "more than names")
        self.assertFails(problems, "connection string")

    def test_an_invalid_name_fails(self):
        def bad(manifest):
            manifest["githubEnvironments"]["staging"]["secrets"][0]["name"] = "bad name"
        self.assertFails(self.problems(mutated(bad)), "invalid name")

    def test_the_manifest_is_listed_in_the_repository_without_any_value(self):
        text = (ROOT / check.MANIFEST).read_text(encoding="utf-8")
        self.assertNotRegex(text, r"(postgres(ql)?://|-----BEGIN|ghp_|github_pat_)")


if __name__ == "__main__":
    unittest.main()
