"""Drift check between the manifest of secret names and what the repository uses (story 11.6, ADR-017 F1, AT-051).

infra/azure/secrets-manifest.json lists, for every GitHub environment and for the Container App, the names of the secrets and variables, where
they are used and which entry of docs/operations/secrets-rotation.md rotates them. The check fails, with a readable reason, when:
a workflow reads a name the manifest does not list; the manifest lists a name no workflow reads, or a workflow it does not name; the
Container App template declares or references a secret the manifest does not map, or the reverse; a secret has no rotation entry;
or the manifest holds anything but names (a value, a URL, a key). It reads names only and never prints more than a name.
"""

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = "infra/azure/secrets-manifest.json"
BICEP = "infra/azure/app.bicep"
ROTATION = "docs/operations/secrets-rotation.md"
NAME = re.compile(r"^[A-Za-z][A-Za-z0-9_-]{1,63}$")
# GitHub reads the contexts and the names without regard to case: the scan does the same and compares the names in upper case.
REFERENCE = re.compile(r"\b(secrets|vars)(?:\.([A-Z][A-Z0-9_]+)|\[\s*['\"]([A-Z][A-Z0-9_]+)['\"]\s*\])", re.I)
WHOLE_CONTEXT = re.compile(r"\bsecrets\s*:\s*inherit\b|\b(?:toJSON|join)\(\s*(?:secrets|vars)\s*[,)]|\$\{\{\s*(?:secrets|vars)\s*\}\}", re.I)
BICEP_REF = re.compile(r"secretRef:\s*'([a-z0-9-]+)'")
ENTRY_FIELDS = {"name", "usedBy", "rotation", "state", "note", "envVar", "mountedAs", "where"}
IGNORED = {"GITHUB_TOKEN"}
# What a value, a token or a connection string looks like. One simple pattern each, with no ambiguous repetition (linear time).
LEAK_PATTERNS = [re.compile(pattern) for pattern in (
    r"postgres(?:ql)?://", r"://[^:/\s@]+:[^/\s@]+@", r"-----BEGIN", r"\b(?:ghp|gho|ghs|github_pat)_", r"[A-Za-z0-9+/_-]{32,}")]


def workflow_references(workflows):
    """{(kind, name): {file}} for every `secrets.X`, `secrets['X']` and `vars.X` in a workflow line that is not a comment.

    A line is read whole, not only inside `${{ }}`: an `if:` condition is an expression without braces, and one expression may read
    several names."""
    found = {}
    for filename, text in workflows.items():
        for line in text.splitlines():
            if line.lstrip().startswith("#"):
                continue
            for kind, dotted, bracketed in REFERENCE.findall(line):
                name = (dotted or bracketed).upper()
                if name not in IGNORED:
                    found.setdefault((kind.lower(), name), set()).add(filename)
    return found


def check_whole_contexts(workflows):
    """A workflow that passes every secret or variable on (`secrets: inherit`, `toJSON(secrets)`) defeats a list of names."""
    problems = []
    for filename, text in workflows.items():
        for number, line in enumerate(text.splitlines(), 1):
            if not line.lstrip().startswith("#") and WHOLE_CONTEXT.search(line):
                problems.append(f"{filename}:{number}: the whole secrets or vars context is passed on, so the manifest cannot list what is used")
    return problems


def github_entries(manifest):
    """[(environment, kind, entry)] with kind `secrets` or `vars` as the workflows spell them."""
    entries = []
    for environment, groups in manifest.get("githubEnvironments", {}).items():
        for group, kind in (("secrets", "secrets"), ("variables", "vars")):
            entries.extend((environment, kind, entry) for entry in groups.get(group, []))
    return entries


def check_schema(manifest):
    problems = []
    every = [entry for _, _, entry in github_entries(manifest)] + manifest.get("containerApp", {}).get("secrets", []) \
        + manifest.get("outsideGithubAndAzure", [])
    for entry in every:
        name = entry.get("name", "")
        if not NAME.fullmatch(name):
            problems.append(f"a manifest entry has an invalid name: {name!r}")
        unexpected = set(entry) - ENTRY_FIELDS
        if unexpected:
            problems.append(f"{name}: the manifest holds more than names ({sorted(unexpected)}): only names, places and notes belong in it")
        if entry.get("state") not in (None, "unset-by-design"):
            problems.append(f"{name}: state must be absent or unset-by-design")
        for field, value in entry.items():
            if field in ("name", "usedBy", "rotation", "state"):
                continue
            if any(pattern.search(str(value)) for pattern in LEAK_PATTERNS):
                problems.append(f"{name}: the field {field} looks like a value, a token or a connection string")
    return problems


def check_workflows(manifest, workflows):
    problems = []
    references = workflow_references(workflows)
    listed = {}
    for environment, kind, entry in github_entries(manifest):
        listed.setdefault((kind, entry["name"]), []).append((environment, entry))
    for (kind, name), files in sorted(references.items()):
        if (kind, name) not in listed:
            problems.append(f"{name} ({'secret' if kind == 'secrets' else 'variable'}) is read by {sorted(files)} but {MANIFEST} does not list it")
    for (kind, name), owners in sorted(listed.items()):
        used = references.get((kind, name), set())
        declared = {filename for _, entry in owners for filename in entry.get("usedBy", [])}
        if not used:
            problems.append(f"{name} is listed in {MANIFEST} but no workflow reads it: remove it or use it")
        for filename in sorted(declared - used):
            problems.append(f"{name} is listed as used by {filename}, which does not read it")
        for filename in sorted(used - declared):
            problems.append(f"{name} is read by {filename}, which the manifest does not list for it")
    return problems


def strip_bicep_comments(text):
    """The template without its `//` and `/* */` comments; quoted strings (which may hold `//`) are kept as they are."""
    out, index, quote = [], 0, False
    while index < len(text):
        char, pair = text[index], text[index:index + 2]
        if quote:
            out.append(char)
            if char == "\\" and index + 1 < len(text):
                out.append(text[index + 1])
                index += 1
            elif char == "'":
                quote = False
        elif char == "'":
            quote = True
            out.append(char)
        elif pair == "//":
            while index < len(text) and text[index] != "\n":
                index += 1
            continue
        elif pair == "/*":
            end = text.find("*/", index + 2)
            index = len(text) if end < 0 else end + 2
            out.append(" ")
            continue
        else:
            out.append(char)
        index += 1
    return "".join(out)


def _list_objects(text, key):
    """The top-level entries of the first list that follows `key:`: `{ ... }` objects whatever the order and layout of their
    properties, and any other expression (a variable, a loop) as its bare text, so that it is reported instead of skipped."""
    match = re.search(rf"\b{re.escape(key)}\s*:\s*\[", text)
    if not match:
        return None
    objects, depth, start, stray, quote, closed = [], 0, None, "", False, False

    def flush():
        nonlocal stray
        if stray.strip():
            objects.append(stray.strip())
        stray = ""

    escaped = False
    for index in range(match.end() - 1, len(text)):
        char = text[index]
        if quote:
            # Brackets and braces inside a string are text, not structure.
            if depth == 1:
                stray += char
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == "'":
                quote = False
            continue
        if char == "'":
            quote = True
            if depth == 1:
                stray += char
        elif char == "[" and depth == 0:
            depth = 1
        elif char == "[":
            depth += 1
        elif char == "]":
            depth -= 1
            if depth == 0:
                flush()
                closed = True
                break
        elif char == "{" and depth == 1:
            flush()
            start, depth = index, depth + 1
        elif char == "{":
            depth += 1
        elif char == "}":
            depth -= 1
            if depth == 1 and start is not None:
                objects.append(text[start:index + 1])
                start = None
        elif depth == 1 and char in ",\n":
            flush()
        elif depth == 1:
            stray += char
    if not closed:
        # An unbalanced list is reported as an entry these rules cannot read, never trusted.
        objects.append("<unterminated list>")
    return objects


def _property(obj, name):
    match = re.search(rf"\b{name}\s*:\s*'([^']*)'", obj)
    return match.group(1) if match else None


def bicep_secrets(bicep):
    """(declared names, entries that cannot be read) of the Container App secrets list; None when the template has no such list."""
    objects = _list_objects(bicep, "secrets")
    if objects is None:
        return None
    declared, unreadable = set(), 0
    for obj in objects:
        name = _property(obj, "name")
        if name and re.search(r"\bvalue\s*:", obj):
            declared.add(name)
        else:
            unreadable += 1
    return declared, unreadable


def bicep_environment(bicep):
    """{environment variable: secret name} for every innermost object that reads a secret, in any property order."""
    environment = {}
    for obj in re.findall(r"\{[^{}]*\}", bicep):
        env, ref = _property(obj, "name"), _property(obj, "secretRef")
        if env and ref and re.fullmatch(r"[A-Z][A-Z0-9_]+", env):
            environment[env] = ref
    return environment


def bicep_mounts(bicep):
    """{secret name: set of mount paths}: the secret is put in a volume, and the volume is mounted at a path."""
    volumes = {}
    for obj in _list_objects(bicep, "volumes") or []:
        volume = _property(obj, "name")
        if volume:
            volumes[volume] = set(re.findall(r"secretRef\s*:\s*'([^']+)'", obj))
    paths = {}
    for obj in re.findall(r"\{[^{}]*\}", bicep):
        volume, path = _property(obj, "volumeName"), _property(obj, "mountPath")
        if volume and path:
            for secret in volumes.get(volume, set()):
                paths.setdefault(secret, set()).add(path)
    return paths


def check_container_app(manifest, bicep):
    problems = []
    bicep = strip_bicep_comments(bicep)
    parsed = bicep_secrets(bicep)
    declared = parsed[0] if parsed else set()
    if parsed is not None and (parsed[1] or not declared):
        # An entry of the secrets list that these rules cannot read must fail, never pass by being skipped.
        problems.append(f"{BICEP}: {parsed[1] or 'the'} secrets list entry(ies) cannot be read by these rules (expected name and value)")
    mapped = {secret["name"]: secret for secret in manifest.get("containerApp", {}).get("secrets", [])}
    for name in sorted(declared - set(mapped)):
        problems.append(f"the Container App declares the secret {name} but {MANIFEST} does not list it")
    for name in sorted(set(mapped) - declared):
        problems.append(f"{MANIFEST} lists the Container App secret {name} but {BICEP} does not declare it")
    environment = bicep_environment(bicep)
    for env, ref in sorted(environment.items()):
        if ref not in mapped:
            problems.append(f"the environment variable {env} reads the secret {ref}, which the manifest does not list")
        elif mapped[ref].get("envVar") != env:
            problems.append(f"the secret {ref} reaches the application as {env} but the manifest says {mapped[ref].get('envVar')}")
    for ref in sorted(set(BICEP_REF.findall(bicep)) - declared):
        problems.append(f"the template references the secret {ref}, which it does not declare")
    for name, secret in sorted(mapped.items()):
        if secret.get("envVar") and environment.get(secret["envVar"]) != name:
            problems.append(f"the manifest maps {name} to {secret['envVar']}, which the template does not set from it")
        if not secret.get("envVar") and not secret.get("mountedAs"):
            problems.append(f"{name} reaches the application neither as an environment variable nor as a mounted file in the manifest")
        if secret.get("mountedAs"):
            mount = secret["mountedAs"]
            if mount not in bicep_mounts(bicep).get(name, set()):
                problems.append(f"the manifest says {name} is mounted at {mount} but {BICEP} does not put that secret in a volume mounted there")
    return problems


def check_rotation(manifest, rotation):
    headings = set(re.findall(r"^##\s+(\S+)\s*$", rotation, re.M))
    entries = [entry for environment, kind, entry in github_entries(manifest) if kind == "secrets"]
    entries += manifest.get("containerApp", {}).get("secrets", []) + manifest.get("outsideGithubAndAzure", [])
    problems = []
    for entry in entries:
        rotation_id = entry.get("rotation")
        if not rotation_id:
            problems.append(f"{entry['name']} has no rotation entry in {MANIFEST}")
        elif rotation_id not in headings:
            problems.append(f"{entry['name']} has no section '## {rotation_id}' in {ROTATION}: its rotation is not written")
    return problems


def check(manifest, workflows, bicep, rotation):
    return (check_schema(manifest) + check_workflows(manifest, workflows) + check_whole_contexts(workflows)
            + check_container_app(manifest, bicep) + check_rotation(manifest, rotation))


def main(root=ROOT):
    root = Path(root)
    workflow_dir = root / ".github/workflows"
    workflows = {path.name: path.read_text(encoding="utf-8")
                 for path in sorted([*workflow_dir.glob("*.yml"), *workflow_dir.glob("*.yaml")])}
    problems = check(json.loads((root / MANIFEST).read_text(encoding="utf-8")), workflows,
                     (root / BICEP).read_text(encoding="utf-8"), (root / ROTATION).read_text(encoding="utf-8"))
    for problem in problems:
        print(f"FAIL secret manifest: {problem}")
    if not problems:
        print(f"PASS secret manifest: {len(workflows)} workflows, the Container App template and the rotation entries agree with {MANIFEST}")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
