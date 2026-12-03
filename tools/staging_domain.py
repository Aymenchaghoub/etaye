#!/usr/bin/env python3
"""Prepare private, local certificate artifacts and an Azure revision payload for staging.etaye.app."""

import argparse
import copy
import ipaddress
import json
import os
import re
import subprocess
import sys
import tempfile
from datetime import datetime, time, timedelta, timezone
from pathlib import Path


HOST = "staging.etaye.app"
APP = "ca-etaye-demo"
GROUP = "rg-etaye-demo"
ENVIRONMENT = "cae-etaye-demo"
REPOSITORY = Path(__file__).resolve().parents[1]


def require(condition, message):
    if not condition:
        raise ValueError(message)


def run_json(*arguments):
    result = subprocess.run(arguments, check=False, capture_output=True, text=True)
    if result.returncode:
        raise ValueError("The Azure read failed. Verify the operator sign-in and target subscription.")
    return json.loads(result.stdout)


def single_ip(address_range):
    try:
        return ipaddress.IPv4Network(address_range).prefixlen == 32
    except ValueError:
        return False


def app_state(app):
    properties = app["properties"]
    configuration = properties["configuration"]
    ingress = configuration["ingress"]
    resource = re.fullmatch(
        rf"(/subscriptions/[a-f0-9-]+/resourceGroups/{GROUP})/providers/Microsoft\.App/containerApps/{APP}",
        app["id"], re.IGNORECASE,
    )
    require(app["name"] == APP and resource
            and properties["environmentId"].casefold()
            == f"{resource[1]}/providers/Microsoft.App/managedEnvironments/{ENVIRONMENT}".casefold()
            and properties["workloadProfileName"] == "Consumption" and properties["provisioningState"] == "Succeeded",
            "The staging app is not in the expected settled Consumption configuration.")
    rules = ingress["ipSecurityRestrictions"]
    require(len(rules) == 1 and rules[0]["name"] == "demo-operator" and rules[0]["action"] == "Allow"
            and single_ip(rules[0]["ipAddressRange"])
            and ingress["external"] is True and ingress["allowInsecure"] is False,
            "The app must have HTTPS-only ingress and exactly one operator IPv4 /32.")
    traffic = ingress["traffic"]
    require(configuration["activeRevisionsMode"] == "Multiple" and len(traffic) == 1
            and traffic[0]["weight"] == 100 and not traffic[0].get("label") and not traffic[0].get("latestRevision")
            and re.fullmatch(r"ca-etaye-demo--[a-z0-9-]+", traffic[0]["revisionName"]),
            "The app must pin all traffic to one named revision before preparing the domain.")
    require(not ingress.get("customDomains"), "An existing custom binding needs the renewal or rollback procedure.")
    host = ingress["fqdn"]
    require(re.fullmatch(r"ca-etaye-demo\.[a-z0-9.-]+\.azurecontainerapps\.io", host),
            "The staging app does not have the expected generated hostname.")
    require(re.fullmatch(r"[a-f0-9]{40}", app["tags"]["SourceSha"]), "The serving source tag is missing or invalid.")
    return traffic[0]["revisionName"], host


def one_setting(container, name):
    matches = [item for item in container["env"] if item["name"] == name]
    require(len(matches) == 1 and "value" in matches[0], f"Expected exactly one plain setting named {name}.")
    return matches[0]


def make_revision_plan(app, revision, suffix):
    revision_name, host = app_state(app)
    require(re.fullmatch(r"domain-[a-z0-9]+", suffix) and len(suffix) <= 24
            and f"{APP}--{suffix}" not in (revision_name, app["properties"].get("latestRevisionName")),
            "Use a fresh lowercase revision suffix beginning with domain-.")
    properties = revision["properties"]
    require(revision["name"] == revision_name and properties["active"] and properties["healthState"] == "Healthy",
            "The pinned serving revision must be active and healthy.")
    template = copy.deepcopy(properties["template"])
    containers = {container["name"]: container for container in template["containers"]}
    require(len(template["containers"]) == 2 and containers.keys() == {"api", "web"}
            and all(re.fullmatch(rf"ghcr\.io/aymenchaghoub/etaye-{name}@sha256:[a-f0-9]{{64}}", container["image"])
                    for name, container in containers.items())
            and template["scale"]["minReplicas"] == 0 and template["scale"]["maxReplicas"] == 1,
            "Expected the two immutable staging images and the existing zero-to-one replica limit.")
    web, api = containers["web"], containers["api"]
    require(one_setting(web, "ETAYE_EDGE_AUTH_MODE")["value"] == "ip-restricted"
            and one_setting(web, "ETAYE_INGRESS_HOST")["value"] == host,
            "The serving web revision does not enforce the expected edge profile.")
    alias = one_setting(web, "ETAYE_CUSTOM_INGRESS_HOST")
    origins = one_setting(api, "ETAYE_WEB_ALLOWED_ORIGINS")
    review_host = revision_name + host[host.index("."):]
    require(alias["value"] in ("", review_host) and
            origins["value"] == ",".join(f"https://{name}" for name in (host, alias["value"]) if name),
            "The serving revision has additional aliases or origins that require a separate review.")
    alias["value"] = HOST
    origins["value"] = f"https://{host},https://{HOST}"
    template["revisionSuffix"] = suffix
    return {"properties": {"template": template}}


def private_output(name):
    requested = Path(name).expanduser()
    path = requested.parent.resolve() / requested.name
    require(path.parent.is_dir() and path.parent.stat().st_mode & 0o077 == 0,
            "The output directory must already exist and be accessible only to you.")
    git = subprocess.run(["git", "-C", str(path.parent), "rev-parse", "--git-dir"], check=False, capture_output=True)
    require(not path.is_relative_to(REPOSITORY) and git.returncode != 0,
            "Choose an output path outside a Git working tree.")
    require(not path.exists() and not path.is_symlink(), "Use a new output file so the existing artifact is preserved.")
    return path


def publish_local(path, write):
    with tempfile.TemporaryDirectory(dir=path.parent) as temp:
        partial = Path(temp) / path.name
        write(partial)
        os.chmod(partial, 0o600)
        os.link(partial, path)


def prepare_revision(args):
    app = run_json("az", "containerapp", "show", "-g", GROUP, "-n", APP, "-o", "json")
    current, _ = app_state(app)
    require(current == args.expected_revision, "The serving revision changed. Review the current traffic pin again.")
    revision = run_json("az", "containerapp", "revision", "show", "-g", GROUP, "-n", APP,
                        "--revision", current, "-o", "json")
    payload = make_revision_plan(app, revision, args.suffix)
    path = private_output(args.output)
    publish_local(path, lambda partial: partial.write_text(json.dumps(payload, indent=2) + "\n"))
    print(f"Prepared a template-only patch from {current} to {APP}--{args.suffix}.")


def certificate_expiry(certificate, chain, staging_ca=None):
    result = subprocess.run(
        ["openssl", "x509", "-in", str(certificate), "-noout", "-ext", "subjectAltName"],
        check=False, capture_output=True, text=True,
    )
    names = ",".join(result.stdout.splitlines()[1:]).split(",")
    require(result.returncode == 0 and [name.strip() for name in names] == [f"DNS:{HOST}"],
            f"The certificate must have exactly {HOST} as its DNS SAN.")
    verify = ["openssl", "verify", "-purpose", "sslserver", "-verify_hostname", HOST, "-untrusted", str(chain)]
    if staging_ca:
        verify.extend(["-CAfile", str(staging_ca), "-no-CApath", "-no-CAstore"])
    trust = subprocess.run([*verify, str(certificate)], check=False, capture_output=True)
    require(trust.returncode == 0, "The certificate chain, purpose or validity failed verification.")
    result = subprocess.run(
        ["openssl", "x509", "-in", str(certificate), "-noout", "-dateopt", "iso_8601", "-enddate"],
        check=True, capture_output=True, text=True,
    )
    return datetime.fromisoformat(result.stdout.strip().removeprefix("notAfter=").replace("Z", "+00:00"))


def package_certificate(args):
    expiry = certificate_expiry(args.certificate, args.chain, args.staging_ca)
    path = private_output(args.output)
    require(sys.stdin.isatty(), "Run packaging from a terminal to enter the PFX passphrase privately.")

    def write(partial):
        subprocess.run(["openssl", "pkcs12", "-export", "-in", args.certificate, "-certfile", args.chain,
                        "-inkey", args.private_key, "-out", str(partial)], check=True)
        empty_password = subprocess.run(
            ["openssl", "pkcs12", "-in", str(partial), "-noout", "-passin", "pass:"],
            check=False, capture_output=True,
        )
        require(empty_password.returncode != 0, "Enter a nonempty export passphrase for the PFX.")

    publish_local(path, write)
    print(f"Packaged the {'rehearsal' if args.staging_ca else 'publicly trusted'} certificate. Expires {expiry.isoformat()}.")


def calendar_reminder(args):
    expiry = certificate_expiry(args.certificate, args.chain)
    path = private_output(args.output)
    now = datetime.now(timezone.utc)
    renewal_date = max(now.date() + timedelta(days=1), expiry.date() - timedelta(days=30))
    renewal = datetime.combine(renewal_date, time(9), timezone.utc)
    alarm = renewal - timedelta(hours=1)
    require(now < alarm < expiry and renewal < expiry,
            "The certificate is too close to expiry for a future reminder. Renew now.")
    event = [
        "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Etaye//Staging certificate//EN",
        "BEGIN:VEVENT", f"UID:staging-cert-{expiry:%Y%m%dT%H%M%SZ}@etaye.app",
        f"DTSTAMP:{now:%Y%m%dT%H%M%SZ}", f"DTSTART:{renewal:%Y%m%dT%H%M%SZ}",
        "SUMMARY:Renouveler le certificat staging.etaye.app",
        "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:-PT1H", "DESCRIPTION:Renouvellement TLS de staging",
        "END:VALARM", "END:VEVENT", "END:VCALENDAR", "",
    ]
    publish_local(path, lambda partial: partial.write_bytes("\r\n".join(event).encode()))
    print(f"Renew on {renewal_date.isoformat()} before expiry {expiry.isoformat()}. Import the ICS into your calendar.")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(dest="action", required=True)
    plan = actions.add_parser("prepare-revision", help="read Azure and build a local template-only payload")
    plan.add_argument("--expected-revision", required=True)
    plan.add_argument("--suffix", required=True)
    plan.add_argument("--output", required=True)
    plan.set_defaults(handler=prepare_revision)
    package = actions.add_parser("package", help="make an encrypted PFX after verifying its certificate")
    reminder = actions.add_parser("reminder", help="generate an ICS from the issued public certificate")
    for action in (package, reminder):
        action.add_argument("--certificate", required=True)
        action.add_argument("--chain", required=True)
        action.add_argument("--output", required=True)
    package.add_argument("--private-key", required=True)
    package.add_argument("--staging-ca")
    package.set_defaults(handler=package_certificate)
    reminder.set_defaults(handler=calendar_reminder)
    args = parser.parse_args(argv)
    os.umask(0o077)
    try:
        args.handler(args)
    except KeyError:
        print("The Azure response is missing an expected staging field.", file=sys.stderr)
        return 1
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        message = str(error) if isinstance(error, ValueError) and not isinstance(error, json.JSONDecodeError) else (
            "A local command or file operation failed."
        )
        print(message, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
