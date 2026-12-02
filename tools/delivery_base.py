"""The revision a delivery run compares the merge against (story 11.3, AC-3).

GitHub keeps one pending run per concurrency group and cancels the older pending ones. A merge whose run was cancelled
was never evaluated, so a documentation-only merge after it must not hide its changes: the base is the head of the latest
run that ran to a conclusion (success or failure), not the `before` revision of the push. A red run counts as evaluated:
its stop is recorded and re-running it is the way to retry. With no run at all (the first delivery) the classifier uses its
default base. With runs but none evaluated in the window, the base is a word git cannot resolve, so the classifier fails
closed and delivers: falling back to the push would silently drop the changes of every cancelled run.
"""

import json
import re
import subprocess
import sys

WORKFLOW = "deliver-staging.yml"
EVALUATED = {"success", "failure"}
UNEVALUATED = "unevaluated"
SHA = re.compile(r"^[a-f0-9]{40}$")


def select_base(runs):
    """The head SHA of the newest evaluated run, from runs listed newest first.

    None when there is no run at all; UNEVALUATED, which no revision can resolve to, when there are runs and none is evaluated."""
    for run in runs:
        if run.get("conclusion") in EVALUATED and SHA.fullmatch(str(run.get("headSha", ""))):
            return run["headSha"]
    return UNEVALUATED if runs else None


def main():
    listing = subprocess.check_output([
        "gh", "run", "list", "--workflow", WORKFLOW, "--branch", "main", "--event", "push", "--limit", "30",
        "--json", "headSha,conclusion",
    ], text=True)
    base = select_base(json.loads(listing))
    if base:
        print(base)
    return 0


if __name__ == "__main__":
    sys.exit(main())
