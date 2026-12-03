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


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--allow-runner-rules", action="store_true", help="Ignore temporary rules during delivery and cleanup.")
    args = parser.parse_args(argv)
    try:
        ingress = json.load(sys.stdin)["properties"]["configuration"]["ingress"]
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
