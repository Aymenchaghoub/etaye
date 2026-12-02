"""The revision a delivery run compares the merge against (story 11.3, AC-3).

GitHub keeps one pending run per concurrency group and cancels the older pending ones. A merge whose run was cancelled
was never evaluated, so a documentation-only merge after it must not hide its changes: the base is the head of the latest
run that ran to a conclusion (success or failure) and is a strict ancestor of the revision being evaluated, not the
`before` revision of the push. A red run counts as evaluated: its stop is recorded and re-running it is the way to retry.
The ancestor rule keeps a re-run of an older merge from taking a newer merge as its base.

The command prints a base revision, or prints nothing for the first delivery (no run exists; the classifier then uses its
default base), or exits 3 when the merge must be delivered without a diff: a lookup that failed, or runs with none that
can serve as a base. It never falls back to the push, which would silently drop the changes of a cancelled run.
"""

import json
import re
import subprocess
import sys

WORKFLOW = "deliver-staging.yml"
EVALUATED = {"success", "failure"}
SHA = re.compile(r"^[a-f0-9]{40}$")
DELIVER_ALL = 3


def select_base(runs, is_strict_ancestor):
    """The head SHA of the newest evaluated strict ancestor, from runs listed newest first.

    Returns (base, deliver_all): (None, False) when there is no run at all, (None, True) when there are runs and none can
    serve as a base."""
    for run in runs:
        sha = str(run.get("headSha", ""))
        if run.get("conclusion") in EVALUATED and SHA.fullmatch(sha) and is_strict_ancestor(sha):
            return sha, False
    return None, bool(runs)


def _is_strict_ancestor(sha, head):
    if sha == head:
        return False
    return subprocess.run(["git", "merge-base", "--is-ancestor", "--end-of-options", sha, head],
                          capture_output=True, check=False, timeout=10).returncode == 0


def main():
    try:
        head = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True, timeout=10).strip()
        listing = subprocess.check_output([
            "gh", "run", "list", "--workflow", WORKFLOW, "--branch", "main", "--event", "push", "--limit", "30",
            "--json", "headSha,conclusion",
        ], text=True, timeout=60)
        runs = json.loads(listing)
        if not SHA.fullmatch(head) or not isinstance(runs, list):
            raise ValueError("unexpected lookup result")
    except (subprocess.SubprocessError, OSError, ValueError) as exc:
        print(f"run lookup failed ({exc.__class__.__name__}): delivering", file=sys.stderr)
        return DELIVER_ALL
    try:
        base, deliver_all = select_base([run for run in runs if isinstance(run, dict)],
                                        lambda sha: _is_strict_ancestor(sha, head))
    except (subprocess.SubprocessError, OSError) as exc:
        print(f"ancestry check failed ({exc.__class__.__name__}): delivering", file=sys.stderr)
        return DELIVER_ALL
    if deliver_all:
        print("no evaluated ancestor run: delivering", file=sys.stderr)
        return DELIVER_ALL
    if base:
        print(base)
    return 0


if __name__ == "__main__":
    sys.exit(main())
