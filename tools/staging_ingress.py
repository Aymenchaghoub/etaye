"""Validate the permanent staging allowlist without logging its addresses."""

import argparse
import ipaddress
import json
import sys


OPERATOR_RULE_NAMES = {"demo-operator", "operator-university"}


def operator_rules(rules, *, allow_runner_rules=False):
    if not isinstance(rules, list) or not all(isinstance(rule, dict) for rule in rules):
        raise ValueError("The staging ingress rules could not be read.")
    permanent = [rule for rule in rules if not (
        allow_runner_rules and str(rule.get("name", "")).startswith("ci-runner-")
    )]
    if len(permanent) != len(OPERATOR_RULE_NAMES) or {rule.get("name") for rule in permanent} != OPERATOR_RULE_NAMES:
        raise ValueError("Staging requires both permanent operator rules and no other rules outside a CI smoke run.")
    addresses = set()
    for rule in permanent:
        address = rule.get("ipAddressRange", "")
        if rule.get("action") != "Allow" or not isinstance(address, str) or not address.endswith("/32"):
            raise ValueError("Each staging operator rule must Allow a single IPv4 /32.")
        try:
            network = ipaddress.IPv4Network(address)
        except ValueError:
            raise ValueError("Each staging operator rule must Allow a single IPv4 /32.") from None
        if network.prefixlen != 32 or network.is_unspecified:
            raise ValueError("Each staging operator rule must Allow a single IPv4 /32.")
        addresses.add(network)
    if len(addresses) != len(OPERATOR_RULE_NAMES):
        raise ValueError("The permanent staging operator rules must cover distinct addresses.")
    return sorted(permanent, key=lambda rule: rule["name"])


def assert_staging_app(document, *, allow_runner_rules=False):
    if not isinstance(document, dict):
        raise ValueError("The staging app document could not be read.")
    if document.get("name") != "ca-etaye-demo":
        raise ValueError("The inspected Azure Container App is not ca-etaye-demo.")
    location = str(document.get("location") or "").replace(" ", "").lower()
    if location != "belgiumcentral":
        raise ValueError("The staging app region must remain belgiumcentral.")
    properties = document.get("properties")
    if not isinstance(properties, dict):
        raise ValueError("The staging app properties could not be read.")
    if properties.get("workloadProfileName") != "Consumption":
        raise ValueError("The staging app workload profile must remain Consumption.")
    template = properties.get("template")
    scale = template.get("scale") if isinstance(template, dict) else None
    if not isinstance(scale, dict):
        raise ValueError("The staging app scale configuration could not be read.")
    min_replicas = scale.get("minReplicas")
    max_replicas = scale.get("maxReplicas")
    if type(min_replicas) is not int or type(max_replicas) is not int or min_replicas != 0 or max_replicas != 1:
        raise ValueError("The staging app scale must remain 0 to 1 replica.")
    configuration = properties.get("configuration")
    ingress = configuration.get("ingress") if isinstance(configuration, dict) else None
    if not isinstance(ingress, dict) or ingress.get("allowInsecure") is not False:
        raise ValueError("The staging app ingress must enforce HTTPS only (allowInsecure: false).")
    return operator_rules(ingress.get("ipSecurityRestrictions"), allow_runner_rules=allow_runner_rules)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--allow-runner-rules", action="store_true", help="Ignore temporary rules during delivery and cleanup.")
    parser.add_argument("--assert-app", action="store_true", help="Also verify app identity, region, profile, scale and HTTPS-only ingress.")
    args = parser.parse_args(argv)
    try:
        document = json.load(sys.stdin)
        if args.assert_app:
            rules = assert_staging_app(document, allow_runner_rules=args.allow_runner_rules)
        else:
            ingress = document["properties"]["configuration"]["ingress"]
            rules = operator_rules(ingress["ipSecurityRestrictions"], allow_runner_rules=args.allow_runner_rules)
    except (ValueError, KeyError, TypeError) as error:
        message = str(error) if isinstance(error, ValueError) and not isinstance(error, json.JSONDecodeError) else "The staging ingress rules could not be read."
        print(message, file=sys.stderr)
        return 1
    # Callers capture this private snapshot and compare it with subsequent read-backs.
    print(json.dumps(rules, sort_keys=True, separators=(",", ":")))
    return 0


if __name__ == "__main__":
    sys.exit(main())
