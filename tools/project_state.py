#!/usr/bin/env python3
"""Print the short state of the project: where the work stands, what blocks the next story and what this checkout holds.

Everything is computed from the story registry, the planning files and local Git. Nothing is fetched and nothing is written.
`--github` also asks GitHub for the open pull requests. A source that cannot be read is named, never replaced by a guess.
"""
import argparse
import csv
import datetime
import json
import os
import re
import subprocess
import sys
from pathlib import Path

import story_registry

COVERAGE = "docs/design/coverage.csv"
DEFERRED = "docs/planning-artifacts/deferred-work.md"
HANDOFF = "docs/continuation.md"


def run(command, cwd, timeout=10):
    try:
        done = subprocess.run(command, cwd=cwd, capture_output=True, text=True, timeout=timeout, check=False)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return done.stdout.rstrip("\n") if done.returncode == 0 else None


def git(root, *args):
    return run(["git", *args], root)


def git_lines(root):
    branch = git(root, "branch", "--show-current")
    if branch is None:
        return ["Git: unreadable"]
    head = git(root, "rev-parse", "--short", "HEAD")
    lines = [f"Here: {root} on {branch or 'a detached HEAD'} at {head}"]
    gap = git(root, "rev-list", "--left-right", "--count", "HEAD...origin/main")
    if gap is None:
        lines.append("origin/main: unknown here")
    else:
        ahead, behind = gap.split()
        fetched = Path(git(root, "rev-parse", "--path-format=absolute", "--git-common-dir") or root) / "FETCH_HEAD"
        age = "never" if not fetched.exists() else datetime.datetime.fromtimestamp(fetched.stat().st_mtime).strftime("%Y-%m-%d %H:%M")
        lines.append(f"Against origin/main: {ahead} ahead, {behind} behind (last fetch: {age})")
    changes = (git(root, "status", "--porcelain") or "").splitlines()
    if changes:
        names = ", ".join(line[3:] for line in changes[:5])
        lines.append(f"Uncommitted: {len(changes)} path(s): {names}{', ...' if len(changes) > 5 else ''}")
    hooks = git(root, "config", "core.hooksPath")
    hook = Path(git(root, "rev-parse", "--path-format=absolute", "--git-path", "hooks/reference-transaction") or "")
    if not hooks:
        lines.append("Git guard rails: not active here, see docs/agent-setup.md#guard-rails")
    elif not os.access(hook, os.X_OK) or hook.is_dir():
        lines.append(f"WARNING: Git guard rails are configured but {hook} is missing or not executable. Git ignores this "
                     "silently and main is NOT protected: see docs/agent-setup.md#guard-rails")
    others = []
    for block in (git(root, "worktree", "list", "--porcelain") or "").split("\n\n"):
        fields = dict(line.partition(" ")[::2] for line in block.splitlines())
        if fields.get("worktree") and Path(fields["worktree"]) != root:
            others.append(f"{fields['worktree']} ({fields.get('branch', 'detached').removeprefix('refs/heads/')})")
    if others:
        lines.append("Other worktrees: " + "; ".join(others))
    return lines


def unrecorded_merges(root, registry):
    """Stories whose branch or title reached origin/main while the registry does not record the merge, and the reverse."""
    log = git(root, "log", "--first-parent", "--format=%s", "origin/main")
    if log is None:
        return ["Merge check: origin/main is not readable"]
    subjects = {int(match[1]): line for line in log.splitlines() if (match := re.search(r"\(#(\d+)\)$", line))}
    lines = []
    for story in registry["stories"]:
        if "pr" in story and story["pr"] not in subjects:
            lines.append(f"Check: {story['id']} is recorded as merged in #{story['pr']}, absent from origin/main")
        elif "pr" not in story:
            pattern = re.compile(rf"^feat\b.*\b(?:story )?{re.escape(story['id'])}\b")
            lines += [f"Check: #{number} looks like the merge of {story['id']}, not recorded in the registry"
                      for number, line in subjects.items() if pattern.search(line)]
    return lines


def blockers(root, story, registry):
    entries = {item["id"]: item for item in registry["stories"]}
    ident, found = story["id"], []
    waiting = [dep for dep in story["dependsOn"] if "pr" not in entries.get(dep, {})]
    if waiting:
        found.append("dependencies not merged: " + ", ".join(waiting))
    try:
        with (root / COVERAGE).open(encoding="utf-8", newline="") as stream:
            status = {row["id"]: row["design_status"] for row in csv.DictReader(stream)}
        families = re.findall(r"\b[A-Z]{1,2}-\d{2}\b", f"{story['screens']} {story['interactions']}")
        missing = [family for family in families if not status.get(family, "").startswith("Approved")]
        if missing:
            found.append("design not approved: " + ", ".join(missing))
    except (OSError, KeyError):
        found.append(f"design status unreadable in {COVERAGE}")
    if ident not in entries:
        mandates = [item["id"] for item in registry["mandates"] if ident in item["stories"]]
        found.append(f"phase 0 not validated under mandate {mandates[0]}" if mandates
                     else "no development authorization and no active mandate")
    return found


def deferred_items(root, ident):
    try:
        text = (root / DEFERRED).read_text(encoding="utf-8")
    except OSError:
        return None
    pattern = re.compile(rf"\b[Ss]tor(?:y|ies)\b[^|.]*(?<![\d.]){re.escape(ident)}(?![\d.]*\d)")
    return [match[1] for line in text.splitlines() if (match := re.match(r"\| (D-\d+) \|", line)) and pattern.search(line)]


def story_lines(root, registry):
    index = {story["id"]: story for story in json.loads((root / story_registry.INDEX).read_text(encoding="utf-8"))}
    merged = [story for story in registry["stories"] if "pr" in story and story["id"] in index]
    done = {story["id"] for story in merged}
    lines = [f"Delivered: {len(done)}/{len(index)} stories"]
    if merged:
        last = max(merged, key=lambda story: (story["merged"], story["pr"]))
        lines[0] += f"; last: {last['id']} (#{last['pr']}, {last['merged']})"
    active = [story["id"] for story in registry["stories"] if "pr" not in story]
    lines.append("Authorized and not merged: " + (", ".join(active) or "none"))
    lines.append("Active mandates: " + (", ".join(f"{item['id']} ({', '.join(item['stories'])})" for item in registry["mandates"])
                                        or "none"))
    for milestone in registry["milestones"]:
        rest = [ident for ident in milestone["stories"] if ident not in done]
        if not rest:
            continue
        story = index[rest[0]]
        lines.append(f"Next in order: {story['id']} {story['title']} ({milestone['id']} {milestone['title']}, "
                     f"{len(milestone['stories']) - len(rest)}/{len(milestone['stories'])} done)")
        found = blockers(root, story, registry)
        lines.append("  Blocked by: " + ("; ".join(found) or "nothing recorded"))
        related = deferred_items(root, story["id"])
        if related is None:
            lines.append(f"  Deferred items: {DEFERRED} is unreadable")
        elif related:
            lines.append(f"  Deferred items that name it: {', '.join(related)} ({DEFERRED})")
        lines.append(f"  Story: {story['path']}")
        break
    return lines


def github_lines(root):
    raw = run(["gh", "pr", "list", "--state", "open", "--limit", "50", "--json",
               "number,title,author,isDraft,statusCheckRollup"], root, timeout=20)
    if raw is None:
        return ["Open pull requests: GitHub did not answer"]
    pulls, bots, lines = json.loads(raw), [], []
    for pull in pulls:
        if pull["author"].get("is_bot"):
            bots.append(f"#{pull['number']}")
            continue
        results = [check.get("conclusion") or check.get("state") or check.get("status") for check in pull["statusCheckRollup"]]
        failed = sum(result in {"FAILURE", "ERROR", "CANCELLED", "TIMED_OUT", "ACTION_REQUIRED"} for result in results)
        running = sum(result in {"IN_PROGRESS", "QUEUED", "PENDING", "EXPECTED", "WAITING"} for result in results)
        verdict = f"{failed} failed" if failed else f"{running} running" if running else "checks passed" if results else "no checks"
        lines.append(f"  #{pull['number']} {pull['title']} ({'draft, ' if pull['isDraft'] else ''}{verdict})")
    return [f"Open pull requests: {len(pulls)}", *lines] + ([f"  Dependency updates: {', '.join(bots)}"] if bots else [])


def state(root, github=False):
    lines = ["Étaye state, computed from the registry and local Git", *git_lines(root)]
    try:
        registry = story_registry.load(root)
        lines += story_lines(root, registry) + unrecorded_merges(root, registry)
    except (ValueError, OSError, KeyError) as exc:
        lines.append(f"Registry unreadable, nothing is authorized: {exc}")
    lines += github_lines(root) if github else ["Open pull requests: not queried (add --github)"]
    lines.append(f"Handoff of the last session: {HANDOFF}")
    return lines


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--github", action="store_true", help="also list the open pull requests (network)")
    args = parser.parse_args(argv)
    here = git(Path.cwd(), "rev-parse", "--show-toplevel")
    root = Path(here) if here and (Path(here) / story_registry.GATE).is_file() else Path(__file__).resolve().parents[1]
    print("\n".join(state(root, args.github)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
