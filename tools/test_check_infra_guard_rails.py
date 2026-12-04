import re
import unittest
from pathlib import Path

import check_infra_guard_rails as guard

ROOT = Path(__file__).resolve().parents[1]
APP = (ROOT / "infra/azure/app.bicep").read_text(encoding="utf-8")


class InfraGuardRailsTest(unittest.TestCase):
    def problems(self, text):
        return guard.check_template("app.bicep", text)

    def assertFails(self, text, fragment):
        problems = self.problems(text)
        self.assertTrue(any(fragment in problem for problem in problems), f"{fragment!r} not in {problems}")

    def test_the_repository_templates_pass(self):
        self.assertEqual([], self.problems(APP))
        self.assertEqual(0, guard.main(ROOT))

    def test_more_than_one_replica_fails(self):
        self.assertFails(APP.replace("maxReplicas: 1", "maxReplicas: 2"), "maxReplicas")

    def test_a_computed_replica_ceiling_fails(self):
        self.assertFails(APP.replace("maxReplicas: 1", "maxReplicas: replicaCount"), "maxReplicas")

    def test_plain_http_on_a_public_ingress_fails(self):
        self.assertFails(APP.replace("allowInsecure: false", "allowInsecure: true"), "allowInsecure")

    def test_a_public_ingress_without_restrictions_fails(self):
        without = re.sub(r"ipSecurityRestrictions: \[.*?\n        \]\n", "", APP, flags=re.S)
        self.assertNotEqual(without, APP)
        self.assertFails(without, "approved profile")

    def test_an_open_range_fails(self):
        self.assertFails(APP.replace("'${operatorIpv4}/32'", "'0.0.0.0/0'"), "single /32")

    def test_a_wide_range_fails(self):
        self.assertFails(APP.replace("'${operatorIpv4}/32'", "'203.0.113.0/24'"), "single /32")

    def test_a_deny_rule_or_a_wide_allow_range_is_not_accepted_as_a_profile(self):
        self.assertFails(APP.replace("action: 'Allow'", "action: 'Deny'"), "Allow rule")

    def test_a_new_access_profile_fails(self):
        self.assertFails(APP.replace("'ip-restricted'\n", "'ip-restricted'\n  'open'\n"), "approved access profile")

    def test_a_runner_rule_baked_into_a_template_fails(self):
        self.assertFails(APP + "\nvar leftover = 'ci-runner-1-1'\n", "ci-runner")
        self.assertEqual([], [p for p in self.problems(APP + "\n// the smoke adds ci-runner-1-1 itself\n") if "ci-runner" in p])

    def test_a_parameter_file_cannot_open_the_ingress_or_the_scale(self):
        self.assertTrue(guard.check_parameters("staging.bicepparam", "param operatorIpv4 = '0.0.0.0'"))
        self.assertTrue(guard.check_parameters("staging.bicepparam", "param maxReplicas = 5"))
        self.assertEqual([], guard.check_parameters("staging.bicepparam", "param environmentName = 'staging'"))

    def test_a_container_app_whose_ingress_or_scale_cannot_be_found_fails(self):
        self.assertFails(APP.replace("ingress: {", "network: {"), "no ingress block")
        self.assertFails(APP.replace("maxReplicas: 1", "scaleCeiling: 1"), "no maxReplicas")

    def test_a_computed_external_flag_cannot_skip_the_public_ingress_rules(self):
        self.assertFails(APP.replace("external: true", "external: isExternal"), "literal true or false")

    def test_computed_rule_fields_cannot_pass_as_no_rule_at_all(self):
        self.assertFails(APP.replace("action: 'Allow'", "action: ruleAction"), "literal Allow rule")
        self.assertFails(APP.replace("'${operatorIpv4}/32'", "operatorRange"), "literal /32")

    def test_a_comment_can_neither_satisfy_nor_hide_a_rule(self):
        self.assertFails(APP.replace("allowInsecure: false", "allowInsecure: true // was allowInsecure: false"), "allowInsecure")
        self.assertFails(APP.replace("'${operatorIpv4}/32'", "'0.0.0.0/0' // '${operatorIpv4}/32'"), "single /32")
        self.assertFails(APP.replace("maxReplicas: 1", "maxReplicas: 2 /* maxReplicas: 1 */"), "maxReplicas")

    def test_every_container_app_of_a_file_is_checked_not_only_the_first(self):
        second = APP[APP.index("resource application"):].replace("resource application", "resource second").replace(
            "external: true", "external: true\n        allowInsecure: true", 1)
        weakened = APP + "\n" + second.replace("allowInsecure: false", "")
        self.assertFails(weakened, "allowInsecure")
        single_second = APP + "\n" + second.replace("activeRevisionsMode: 'Multiple'", "activeRevisionsMode: 'Single'")
        self.assertFails(single_second, "activeRevisionsMode")
        missing_mode = APP + "\n" + second.replace("activeRevisionsMode: 'Multiple'", "")
        self.assertFails(missing_mode, "no activeRevisionsMode")
        unrelated = APP.replace("activeRevisionsMode: 'Multiple'", "") + "\nvar unrelated = {\n  activeRevisionsMode: 'Multiple'\n}\n"
        self.assertFails(unrelated, "no activeRevisionsMode")

    def test_parameter_files_cannot_choose_an_unapproved_profile_or_a_wide_range(self):
        self.assertTrue(guard.check_parameters("p.bicepparam", "param edgeAuthMode = 'open'"))
        self.assertTrue(guard.check_parameters("p.bicepparam", "param operatorRange = '203.0.113.0/24'"))
        self.assertTrue(guard.check_parameters("p.bicepparam", "param operatorUniversityIpv4 = '203.0.113.0/24'"))
        self.assertTrue(guard.check_parameters("p.bicepparam", "param operatorUniversityIpv4 = '0.0.0.0'"))
        self.assertTrue(guard.check_parameters("p.bicepparam", "param x = 'ci-runner-1-1'"))
        self.assertEqual([], guard.check_parameters("p.bicepparam", "param edgeAuthMode = 'ip-restricted'\nparam operatorIpv4 = '203.0.113.7'\nparam operatorUniversityIpv4 = '198.51.100.8'"))

    def test_both_permanent_operator_rules_and_their_parameters_are_required(self):
        university_block = (
            "\n          {\n"
            "            name: 'operator-university'\n"
            "            action: 'Allow'\n"
            "            ipAddressRange: '${operatorUniversityIpv4}/32'\n"
            "          }"
        )
        self.assertIn(university_block, APP)
        missing_university = APP.replace(university_block, "")
        self.assertFails(missing_university, "both permanent operator rules")
        extra_rule = APP.replace(
            university_block,
            university_block + "\n          {\n            name: 'extra'\n            action: 'Allow'\n            ipAddressRange: '198.51.100.9/32'\n          }",
        )
        self.assertFails(extra_rule, "both permanent operator rules")
        computed_name = APP.replace("name: 'operator-university'", "name: universityRule")
        self.assertFails(computed_name, "both permanent operator rules")
        swapped = APP.replace("'${operatorIpv4}/32'", "'${operatorUniversityIpv4}/32'")
        self.assertFails(swapped, "both permanent operator rules")
        hardcoded = APP.replace("'${operatorUniversityIpv4}/32'", "'198.51.100.8/32'")
        self.assertFails(hardcoded, "both permanent operator rules")

    def test_the_allow_list_is_found_whatever_the_decorator_order_and_must_exist(self):
        reordered = APP.replace("@allowed([\n  'ip-restricted'\n])\nparam edgeAuthMode", "@allowed([\n  'ip-restricted'\n  'basic'\n])\n@description('x')\nparam edgeAuthMode")
        self.assertNotEqual(reordered, APP)
        self.assertFails(reordered, "approved access profile")
        removed = APP.replace("@allowed([\n  'ip-restricted'\n])\n", "")
        self.assertNotEqual(removed, APP)
        self.assertFails(removed, "no readable @allowed list")
        self.assertIn("not an approved access profile", "\n".join(guard.check_parameters("p.bicepparam", "param edgeAuthMode = 'basic'")))
        self.assertIn("activeRevisionsMode", "\n".join(guard.check_template("infra/azure/app.bicep", APP.replace("activeRevisionsMode: 'Multiple'", "activeRevisionsMode: 'Single'"))))

    def test_templates_in_subdirectories_are_checked_and_named_by_their_path(self):
        import tempfile
        with tempfile.TemporaryDirectory() as directory:
            nested = Path(directory, "infra/azure/modules")
            nested.mkdir(parents=True)
            (nested / "app.bicep").write_text(APP.replace("maxReplicas: 1", "maxReplicas: 3"), encoding="utf-8")
            self.assertEqual(1, guard.main(directory))

    def test_an_internal_ingress_needs_no_restriction(self):
        text = "ingress: {\n  external: false\n  allowInsecure: false\n}\nmaxReplicas: 1\n"
        self.assertEqual([], self.problems(text))


if __name__ == "__main__":
    unittest.main()
