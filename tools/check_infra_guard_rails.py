"""Static guard rails of the staging infrastructure templates (story 11.6, AT-051, ADR-016/017).

The templates under infra/azure describe what may exist in the cloud environment. The check fails, naming the file and the rule, when a
change would let the application scale past one replica, expose a public ingress that is not restricted to single approved addresses,
accept plain HTTP, allow a wider access mode than the approved profiles, or bake a runner address rule into a template (runner rules
are created and removed by the smoke test and must never persist). It reads text only and prints no value.
"""

import re
import sys
from pathlib import Path

from staging_ingress import OPERATOR_RULE_NAMES

ROOT = Path(__file__).resolve().parents[1]
TEMPLATES = "infra/azure"
APPROVED_PROFILES = {"ip-restricted"}
MAX_REPLICAS = 1
OPERATOR_PARAMETERS = {"demo-operator": "operatorIpv4", "operator-university": "operatorUniversityIpv4"}


def _balanced_at(text, begin):
    """Return the balanced `{ ... }` or `[ ... ]` starting at index `begin`, or None."""
    opener = text[begin]
    closer = "]" if opener == "[" else "}"
    depth = 0
    for index in range(begin, len(text)):
        if text[index] == opener:
            depth += 1
        elif text[index] == closer:
            depth -= 1
            if depth == 0:
                return text[begin:index + 1]
    return None


def _block(text, key):
    """The balanced `{ ... }` or `[ ... ]` that follows `key:` the first time, or None."""
    match = re.search(rf"\b{re.escape(key)}\s*:\s*([\[{{])", text)
    return _balanced_at(text, match.end() - 1) if match else None


def _strip_comments(text):
    """Bicep line and block comments: a commented value must never satisfy, or hide, a rule."""
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
    return re.sub(r"(?m)//.*$", "", text)


def _blocks(text, key):
    """Every balanced `{ ... }` or `[ ... ]` that follows `key:`, not only the first one."""
    found, start = [], 0
    while True:
        match = re.search(rf"\b{re.escape(key)}\s*:\s*([\[{{])", text[start:])
        if not match:
            return found
        begin = start + match.end() - 1
        block = _balanced_at(text, begin)
        if block is not None:
            found.append(block)
        start = begin + 1


def _container_app_blocks(text):
    """Every `Microsoft.App/containerApps` resource `{ ... }` block in the template."""
    return [
        block for match in re.finditer(r"\bresource\s+\w+\s+'Microsoft\.App/containerApps@[^']+'\s*=\s*\{", text)
        if (block := _balanced_at(text, match.end() - 1)) is not None
    ]


def check_template(name, text):
    text = _strip_comments(text)
    problems = []
    for value in re.findall(r"\bmaxReplicas\s*:\s*([^\s\n]+)", text):
        if not value.isdigit() or int(value) > MAX_REPLICAS:
            problems.append(f"{name}: maxReplicas must be a literal of at most {MAX_REPLICAS}, found {value}")
    if re.search(r"\bci-runner-", text):
        problems.append(f"{name}: a runner address rule (ci-runner-*) must never be part of a template: the smoke test adds and removes it")
    if re.search(r"0\.0\.0\.0|ipAddressRange\s*:\s*'[^']*/(?:[0-9]|[12][0-9]|30|31)'", text):
        problems.append(f"{name}: an ingress range must be a single /32 address, never 0.0.0.0 or a wider range")
    # Bicep accepts the decorators of a parameter in any order; the allow-list must be readable whenever the parameter exists.
    for match in re.finditer(r"((?:@\w+\((?:[^()]|\([^()]*\))*\)\s*)*)param\s+edgeAuthMode\b", text):
        allowed = re.search(r"@allowed\(\[([^\]]*)\]\)", match.group(1))
        if allowed is None:
            problems.append(f"{name}: param edgeAuthMode has no readable @allowed list, so its access profiles cannot be checked")
            continue
        modes = set(re.findall(r"'([^']+)'", allowed.group(1)))
        if not modes <= APPROVED_PROFILES:
            problems.append(f"{name}: edgeAuthMode allows {sorted(modes - APPROVED_PROFILES)}, which is not an approved access profile")
    ingresses = _blocks(text, "ingress")
    apps = _container_app_blocks(text)
    if "Microsoft.App/containerApps" in text:
        # A refactor that hides the ingress, configuration or scale from these text rules must fail, never pass by finding nothing.
        if not apps:
            problems.append(f"{name}: a Container App resource block cannot be read by these rules")
        if not ingresses:
            problems.append(f"{name}: the Container App declares no ingress block that these rules can read")
        if not re.search(r"\bmaxReplicas\s*:", text):
            problems.append(f"{name}: the Container App declares no maxReplicas that these rules can read")
    for app in apps:
        configuration = _block(app, "configuration")
        if configuration is None:
            problems.append(f"{name}: a Container App declares no configuration block that these rules can read")
            continue
        mode = re.search(r"\bactiveRevisionsMode\s*:\s*([^\s\n]+)", configuration)
        if mode is None:
            problems.append(f"{name}: a Container App declares no activeRevisionsMode that these rules can read")
        elif mode.group(1) != "'Multiple'":
            problems.append(f"{name}: activeRevisionsMode must be 'Multiple', found {mode.group(1)}")
    for ingress in ingresses:
        external = re.search(r"\bexternal\s*:\s*([^\s,\n]+)", ingress)
        if external and external.group(1) not in ("true", "false"):
            problems.append(f"{name}: ingress.external must be the literal true or false, so that the rules below can be applied")
        if external and external.group(1) != "false":  # true, or a value these rules cannot read: treated as public
            if not re.search(r"\ballowInsecure\s*:\s*false\b", ingress):
                problems.append(f"{name}: a public ingress must set allowInsecure: false")
            restrictions = _block(ingress, "ipSecurityRestrictions")
            ranges = re.findall(r"\bipAddressRange\s*:\s*([^\n]+)", restrictions or "")
            actions = re.findall(r"\baction\s*:\s*([^\n]+)", restrictions or "")
            names = re.findall(r"\bname\s*:\s*'([^']+)'", restrictions or "")
            if restrictions is None or not ranges:
                problems.append(f"{name}: a public ingress needs an approved profile: ipSecurityRestrictions with at least one rule")
            else:
                if len(actions) != len(ranges) or any(action.strip() != "'Allow'" for action in actions):
                    problems.append(f"{name}: every ingress rule must be a literal Allow rule")
                if any(not re.fullmatch(r"'(?:\$\{[A-Za-z0-9_]+\}|[0-9.]+)/32'", value.strip()) for value in ranges):
                    problems.append(f"{name}: every ingress rule must be one literal /32 address, never a wider or computed range")
                if "Microsoft.App/containerApps" in text and (
                    len(names) != len(ranges) or len(names) != len(OPERATOR_RULE_NAMES) or set(names) != OPERATOR_RULE_NAMES
                    or any(value.strip() != f"'${{{OPERATOR_PARAMETERS[rule]}}}/32'" for rule, value in zip(names, ranges))
                ):
                    problems.append(f"{name}: public staging ingress must use both permanent operator rules and their own IPv4 parameters")
    return problems


def check_parameters(name, text):
    text = _strip_comments(text)
    problems = []
    if re.search(r"\bmaxReplicas\b|0\.0\.0\.0", text):
        problems.append(f"{name}: a parameter file must not set the replica ceiling or open the ingress")
    for mode in re.findall(r"\bparam\s+edgeAuthMode\s*=\s*'([^']*)'", text):
        if mode not in APPROVED_PROFILES:
            problems.append(f"{name}: edgeAuthMode {mode!r} is not an approved access profile")
    if any(prefix != "32" for prefix in re.findall(r"\b\d{1,3}(?:\.\d{1,3}){3}/(\d{1,2})\b", text)):
        problems.append(f"{name}: a parameter file must not carry an address range wider than /32")
    if re.search(r"\bci-runner-", text):
        problems.append(f"{name}: a runner address rule (ci-runner-*) must never be part of a parameter file")
    return problems


def main(root=ROOT):
    root = Path(root)
    problems = []
    templates = sorted((root / TEMPLATES).rglob("*.bicep"))
    for path in templates:
        problems += check_template(path.relative_to(root).as_posix(), path.read_text(encoding="utf-8"))
    for path in sorted((root / TEMPLATES).rglob("*.bicepparam")):
        problems += check_parameters(path.relative_to(root).as_posix(), path.read_text(encoding="utf-8"))
    if not templates:
        problems.append(f"{TEMPLATES}: no template found, so nothing was checked")
    for problem in problems:
        print(f"FAIL infrastructure guard rail: {problem}")
    if not problems:
        print(f"PASS infrastructure guard rails: {len(templates)} templates keep at most {MAX_REPLICAS} replica and only restricted public ingress")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
