"""Log hygiene of the workflows and delivery scripts (story 11.6, AT-051, ADR-017).

A workflow log is public on a public repository. The check fails, naming the file and line, when a workflow or a delivery script:
turns on shell tracing (`set -x`, `set -v`, `bash -x`), turns on runner debug logging, dumps the whole environment (`env`, `printenv`,
`export -p`), prints a variable named like a secret (password, token, secret, key, hash, credential, a `_URL` connection string)
other than through `::add-mask::` or a pipe into another command, or interpolates `${{ secrets.X }}` outside an `env:` mapping or a `with:`
input (an interpolated value lands in the script text, and so in the log, and is open to injection). GitHub masks registered secrets
at run time; this is the static counterpart. It reads text only.
"""

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SECRET_NAME = r"[A-Za-z_]*(?:PASSWORD|PASSWD|TOKEN|SECRET|APIKEY|API_KEY|PRIVATE_KEY|(?<!PUBLIC)_KEY|HASH|CREDENTIAL|_URL|OIDC)[A-Za-z_]*"
RULES = [
    (re.compile(r"(?:^|[;&|\s])set\s+(?:-[a-zA-Z]+\s+)*-[a-zA-Z]*[xv][a-zA-Z]*\b|\bset\b[^\n#;|&]*-o\s+(?:xtrace|verbose)\b|\b(?:ba|da|z)?sh\s+-[a-zA-Z]*[xv][a-zA-Z]*\b"),
     "shell tracing prints every command with its expanded values"),
    (re.compile(r"\bdeclare\s+-[a-zA-Z]*p\b|\bprintenv\s+\S"), "printing a variable by name prints its value"),
    (re.compile(r"\bACTIONS_(?:STEP|RUNNER)_DEBUG\b|\bRUNNER_DEBUG\b"), "runner debug logging prints expanded values"),
    # One pattern anchored at the start of the line (after an optional list dash and `run:`), one after a control operator.
    (re.compile(r"^\s*(?:-\s+)?(?:run:\s*)?(?:env|printenv|export\s+-p|set)\s*(?:$|[;&|)])"), "the whole environment must never be printed"),
    (re.compile(r"[;&|(]\s*(?:env|printenv|export\s+-p|set)\s*(?:$|[;&|)])"), "the whole environment must never be printed"),
]
PRINT_SECRET = re.compile(rf"\b(?:echo|printf)\b[^#|]*\$\{{?{SECRET_NAME}\}}?|<<<\s*\"?\$\{{?{SECRET_NAME}\}}?", re.I)
# Any `secrets.X`, `secrets['X']` or whole-context use inside an expression.
INTERPOLATED_SECRET = re.compile(r"\$\{\{[^}]*\bsecrets\b", re.I)
# A secret may only sit as the value of an `env:` entry or a `with:` input, never of `run`, `name`, `if` or `shell`.
MAPPING_VALUE = re.compile(r"^\s*(?:-\s+)?(?!(?:run|name|if|shell|id|working-directory)\s*:)[A-Za-z_][A-Za-z0-9_.-]*\s*:\s*['\"]?\$\{\{", re.I)
# A write to the step log (`/dev/stderr`, `/dev/stdout`, a tty, a file descriptor) or to the run summary is a print, not a file.
FILE_REDIRECT = re.compile(
    r"(?<![0-9&>])>{1,2}\s*(?!&|[\"']?(?:/dev/(?:stdout|stderr|tty|fd/)|/proc/self/fd/|\$\{?GITHUB_STEP_SUMMARY))[\"$./\w]")
PASSWORD_STDIN = re.compile(r"\|[^\n]*\s-{1,2}(?:password-)?stdin\b")
COMMENT = re.compile(r"^\s*#")


def check_text(name, text, workflow):
    problems = []
    for number, line in enumerate(text.splitlines(), 1):
        if COMMENT.match(line):
            continue
        for pattern, reason in RULES:
            if pattern.search(line):
                problems.append(f"{name}:{number}: {reason}")
        printed = PRINT_SECRET.search(line)
        # Piped output is allowed only into a command that is told to read the value from its standard input (`--password-stdin`, `-stdin`).
        # The exemptions apply to the command that prints, not to a later one: the remainder stops at `;`, `&&` and `||`.
        rest = re.split(r";|&&|\|\|", line[printed.end() - 1:], maxsplit=1)[0] if printed else ""
        # Written to a file (`> path`, `>> path`) is not a log; `>&2` and every other form still count.
        if printed and "::add-mask::" not in line and not PASSWORD_STDIN.search(rest) and not FILE_REDIRECT.search(rest):
            problems.append(f"{name}:{number}: a variable named like a secret is printed; mask it with ::add-mask:: or pipe it, never echo it")
        if workflow and INTERPOLATED_SECRET.search(line) and not MAPPING_VALUE.match(line):
            problems.append(f"{name}:{number}: ${{{{ secrets.* }}}} must be passed through env: or with:, never written into a script line")
    return problems


def scan(root):
    root = Path(root)
    problems = []
    files = 0
    workflow_dir = root / ".github/workflows"
    for path in sorted([*workflow_dir.glob("*.yml"), *workflow_dir.glob("*.yaml")]):
        files += 1
        problems += check_text(f".github/workflows/{path.name}", path.read_text(encoding="utf-8"), True)
    for path in sorted((root / "tools").glob("*.sh")) + sorted((root / "infra").rglob("*.sh")):
        files += 1
        problems += check_text(path.relative_to(root).as_posix(), path.read_text(encoding="utf-8"), False)
    return files, problems


def main(root=ROOT):
    files, problems = scan(root)
    for problem in problems:
        print(f"FAIL log hygiene: {problem}")
    if not files:
        print("FAIL log hygiene: no workflow or script found, so nothing was checked")
        return 1
    if not problems:
        print(f"PASS log hygiene: {files} workflows and scripts print no secret-named value and keep tracing off")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
