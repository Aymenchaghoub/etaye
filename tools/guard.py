#!/usr/bin/env python3
"""Refuse three mistakes before they reach main: code on main, code of an unauthorized story, a changed merged migration.

The same rules run in three places:
  guard.py claude                              PreToolUse hook of Claude Code, reads the tool call on stdin
  guard.py pre-commit                          Git hook, checks the staged files
  guard.py ci --base REF --branch B --title T  pull request check, compares REF with HEAD

The repository and the branch come from the edited file, so one session can work in several worktrees. No rule grants a
permission: without objection nothing is printed. An internal error refuses (exit 2). Nothing uses the network.

In a pull request the authorization must already be on the base branch: a change cannot grant itself the right to its own code.

What the rules cannot see: a file written through a shell command before it is committed, a commit made with --no-verify before
the pull request, and code of a story on a fix branch that does not name it. CI prints a notice for the last case.
"""
import argparse
import json
import os
import re
import subprocess
import sys
from pathlib import Path

import story_registry

MIGRATION = re.compile(r"apps/api/src/main/resources/db/migration/V[^/]*\.sql")
PRODUCTION = re.compile(r"apps/(?:api/src/main|web/src)/.+")
WEB_TEST = re.compile(r"apps/web/src/(?:.*/)?(?:__tests__/.+|[^/]+\.(?:test|spec)\.tsx?)")
CODE = ("apps/", "infra/", "tools/", ".github/", ".githooks/")
BRANCH_STORY = re.compile(r"^[a-z]+/(?:(\d{1,2})[.-](\d{1,2})|d-?(\d+))(?=-|$)", re.IGNORECASE)
TITLE_STORY = re.compile(r"\bstor(?:y|ies)\s+((?:\d{1,2}\.\d{1,2}(?:\s*(?:,|and|&)\s*)?)+)|\b(D-\d+)\b", re.IGNORECASE)


def git(root, *args):
    done = subprocess.run(["git", "-C", str(root), *args], capture_output=True, text=True, timeout=20, check=False)
    if done.returncode:
        raise RuntimeError(f"git {' '.join(args)}: {done.stderr.strip()}")
    return done.stdout.rstrip("\n")


def git_or_none(root, *args):
    try:
        return git(root, *args)
    except RuntimeError:
        return None


def named_stories(branch, title=""):
    stories = []
    if match := BRANCH_STORY.match(branch):
        stories.append(f"D-{match[3]}" if match[3] else f"{match[1]}.{match[2]}")
    for match in TITLE_STORY.finditer(title):
        stories += [match[2].upper()] if match[2] else re.findall(r"\d{1,2}\.\d{1,2}", match[1])
    return list(dict.fromkeys(stories))


def production_files(changes):
    return {path: status for path, status in changes.items() if PRODUCTION.fullmatch(path) and not WEB_TEST.fullmatch(path)}


def story_errors(root, branch, title, changes):
    """Return (errors, notices) for the production files of a change. `changes` maps each path to its Git status letter."""
    files = production_files(changes)
    if not files:
        return [], []
    added = sorted(path for path, status in files.items() if status == "A")
    sample = f"{len(files)} production file(s), such as {(added or sorted(files))[0]}"
    named = named_stories(branch, title)
    if named:
        try:
            registry = story_registry.load(root)
            problems = story_registry.register_errors(registry, story_registry.read_register(root))
        except ValueError as exc:
            return [f"The story registry is unreadable, so no story is authorized: {exc}"], []
        if problems:
            return [f"The story registry is not supported by the decision register: {problems[0]}"], []
        authorized = {story["id"] for story in registry["stories"]}
        return [f"Story {story} is not authorized in {story_registry.GATE}, and this change holds {sample}. "
                "Aymen authorizes a story; an agent never adds the entry on its own."
                for story in named if story not in authorized], []
    if branch.startswith("feat/"):
        return [f"The branch {branch} must name its story (feat/<story-id>-<slug>): this change holds {sample}."], []
    if branch.startswith("fix/"):
        return [], [f"{branch} names no story and changes {sample}, {len(added)} new. Check that it only corrects delivered behavior."]
    if added:
        return [f"{branch or 'A detached HEAD'} adds {len(added)} new production file(s), such as {added[0]}. "
                "Use feat/<story-id>-<slug> for a story or fix/<slug> for a correction."], []
    return [], []


def grant_errors(root, base, branch, title, changes):
    """Refuse application code that arrives with its own authorization: Aymen's decision is merged first, alone."""
    if not production_files(changes):
        return []

    def read(name):
        text = git_or_none(root, "show", f"{base}:{name}")
        if text is None:
            raise OSError(f"{name} is absent from the base branch")
        return text

    before = story_registry.load(root, read)
    new = story_registry.grants(story_registry.load(root)) - story_registry.grants(before)
    named = named_stories(branch, title)
    granted = {item[1] for item in new if item[0] == "story"}
    own = [story for story in named if story in granted]
    if own or (new and not named):
        what = ", ".join(sorted(f"{item[0]} {item[1]}" for item in new))
        return [f"This pull request grants an authorization ({what}) and holds application code. Merge the authorization first, "
                "in a pull request without application code, then update this branch."]
    return []


def migration_errors(root, base, changes, final):
    """A migration of `base` keeps its exact content. `final` returns the blob of a path after the change, or None."""
    errors = []
    for path in sorted(filter(MIGRATION.fullmatch, changes)):
        merged = git_or_none(root, "rev-parse", "--verify", "--quiet", f"{base}:{path}")
        if merged and final(path) != merged:
            errors.append(f"{path} is already merged and may be applied: it never changes. Add a new migration instead.")
    return errors


def parse_changes(raw):
    fields = raw.split("\0")
    return {path: status[0] for status, path in zip(fields[::2], fields[1::2]) if path}


def current_branch(root):
    """The checked-out branch; during a rebase HEAD is detached and Git keeps the name aside."""
    branch = git(root, "branch", "--show-current")
    if branch:
        return branch
    for state in ("rebase-merge", "rebase-apply"):
        name = Path(git(root, "rev-parse", "--path-format=absolute", "--git-path", f"{state}/head-name"))
        if name.is_file():
            return name.read_text(encoding="utf-8").strip().removeprefix("refs/heads/")
    return ""


def on_main(branch):
    return f"This is {branch}, which only follows origin/main. Work in a branch: git switch -c fix/<slug>"


def pre_commit():
    root = Path(git(Path.cwd(), "rev-parse", "--show-toplevel"))
    branch = current_branch(root)
    if branch == "main":
        return [on_main(branch)], []
    changes = parse_changes(git(root, "diff", "--cached", "--no-renames", "--name-status", "-z"))
    errors, notices = [], []
    # A merge also stages the files of the other side; the pull request check judges its result.
    if git_or_none(root, "rev-parse", "--verify", "--quiet", "MERGE_HEAD") is None:
        errors, notices = story_errors(root, branch, "", changes)
    return errors + migration_errors(root, "refs/remotes/origin/main", changes,
                                     lambda path: git_or_none(root, "rev-parse", "--verify", "--quiet", f":{path}")), notices


def claude(stream):
    call = json.load(stream)
    values = call["tool_input"]
    target = values.get("file_path") or values.get("notebook_path")
    if not target:
        raise ValueError(f"{call.get('tool_name')} names no file")
    path = Path(os.path.realpath(Path(call.get("cwd") or ".") / target))
    folder = path.parent
    while not folder.is_dir():
        folder = folder.parent
    top = git_or_none(folder, "rev-parse", "--show-toplevel")
    if top is None or not (Path(top) / story_registry.GATE).is_file():
        return [], []  # outside Étaye
    root = Path(top)
    name = path.relative_to(os.path.realpath(root)).as_posix()
    if git_or_none(root, "check-ignore", "--quiet", "--", name) is not None:
        return [], []
    branch = current_branch(root)
    if branch == "main" and name.startswith(CODE):
        return [on_main(branch)], []
    errors, _ = story_errors(root, branch, "", {name: "M" if path.exists() else "A"})
    if MIGRATION.fullmatch(name) and git_or_none(root, "rev-parse", "--verify", "--quiet", f"refs/remotes/origin/main:{name}"):
        errors.append(f"{name} is already merged and may be applied: it never changes. Add a new migration instead.")
    return errors, []


def ci(args):
    root = Path(git(Path.cwd(), "rev-parse", "--show-toplevel"))
    changes = parse_changes(git(root, "diff", "--no-renames", "--name-status", "-z", args.base, "HEAD"))
    errors, notices = story_errors(root, args.branch, args.title, changes)
    if not errors:
        errors = grant_errors(root, args.base, args.branch, args.title, changes)
    if story_registry.GATE in changes:
        notices.append(f"This pull request changes {story_registry.GATE}: check that Aymen granted every new authorization.")
    return errors + migration_errors(root, args.base, changes,
                                     lambda path: git_or_none(root, "rev-parse", "--verify", "--quiet", f"HEAD:{path}")), notices


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    modes = parser.add_subparsers(dest="mode", required=True)
    modes.add_parser("claude")
    modes.add_parser("pre-commit")
    pull = modes.add_parser("ci")
    for option in ("--base", "--branch", "--title"):
        pull.add_argument(option, required=True)
    args = parser.parse_args(argv)
    try:
        errors, notices = claude(sys.stdin) if args.mode == "claude" else pre_commit() if args.mode == "pre-commit" else ci(args)
    except Exception as exc:  # a guard that cannot decide refuses
        errors, notices = [f"internal error, refused by default: {type(exc).__name__}: {exc}"], []
    in_ci = args.mode == "ci"
    for notice in notices:
        print(f"::warning::{notice}" if in_ci else f"Étaye guard, to check: {notice}", file=sys.stdout if in_ci else sys.stderr)
    for error in errors:
        print(f"::error::{error}" if in_ci else f"Étaye guard: {error}", file=sys.stdout if in_ci else sys.stderr)
    if in_ci and not errors:
        print("PASS guard rails: no unauthorized story code and no changed merged migration")
    return 2 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
