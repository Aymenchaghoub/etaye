"""Expand-only gate for the managed migrations between the serving release and a candidate (story 11.4, AT-049, ADR-017 D1).

The staging database is migrated without a signed receipt only when every migration the candidate adds is additive, so the
release still serving keeps working while the schema moves. The gate reads the SQL of the added files and refuses anything it
cannot show to be additive: a drop, a rename, a type change, NOT NULL on an existing column, a data statement, an unknown
statement, or a change to a migration that was already applied. A constraint or a policy may be dropped only when the same file
creates one with the same name again (the widening of a check). The gate prints the file, the kind of statement and the reason,
never the SQL text, and exits 3 when it refuses: the run then stops and asks for a signed receipt, as for any migration.
"""

import re
import subprocess
import sys

MIGRATIONS = "apps/api/src/main/resources/db/migration"
FILENAME = re.compile(r"^V[0-9]+__[A-Za-z0-9_]+\.sql$")
REFUSED = 3
# Statements that only add something. Matched on the normalized start of a statement.
# A statement that replaces something (`or replace`), runs code (`select`, `set`), adds a trigger to a table or takes a privilege away is
# not on the list: the previous release may depend on it, so a signed receipt decides.
ADDITIVE = (
    "create table", "create unlogged table", "create index", "create unique index", "create function", "create policy",
    "create extension", "create type", "create sequence", "create view", "create schema", "grant ", "comment on ",
)
# `REVOKE ... FROM PUBLIC` closes the default access of an object this very migration creates; any other revoke takes a grant
# from a role the serving release uses.
REVOKE_FROM_PUBLIC = re.compile(r"^revoke .+ from public$")
NOT_NULL_ADDED = re.compile(r" add (?:column )?(?:if not exists )?\S+ .*\bnot null\b")
CREATED_TABLE = re.compile(r"^create (?:unlogged )?table (?:if not exists )?(?P<name>\S+)")
# `ALTER TABLE ... <action>`: the actions that add or tighten nothing the previous release relies on.
ALTER_ADDITIVE = (
    re.compile(r"^alter table (?:only )?(?:if exists )?\S+ add (?:column )?(?!constraint )"),
    re.compile(r"^alter table (?:only )?(?:if exists )?\S+ add constraint "),
)
RLS_SWITCH = re.compile(r"^alter table (?:only )?(?:if exists )?(?P<name>\S+) (?:enable|force) row level security$")
DROP_REPLACED = re.compile(
    r"^alter table (?:only )?(?:if exists )?(?P<table>\S+) drop constraint (?:if exists )?(?P<name>\S+)$")
DROP_POLICY = re.compile(r"^drop policy (?:if exists )?(?P<name>\S+) on (?P<table>\S+)$")
ADD_CONSTRAINT = re.compile(r"^alter table (?:only )?(?:if exists )?\S+ add constraint (?P<name>\S+)")
CREATE_POLICY = re.compile(r"^create policy (?P<name>\S+) on ")
NOT_NULL = re.compile(r" (?:set not null|alter column \S+ (?:set data )?type |rename |drop column|drop not null)")


def statements(sql):
    """Split SQL into statements, ignoring comments, string literals and dollar-quoted bodies."""
    out, current, i, n = [], [], 0, len(sql)
    while i < n:
        two = sql[i:i + 2]
        if two == "--":
            i = sql.find("\n", i)
            i = n if i < 0 else i
            continue
        if two == "/*":
            j = sql.find("*/", i + 2)
            i = n if j < 0 else j + 2
            continue
        char = sql[i]
        if char == "'":
            j = i + 1
            while j < n:
                if sql[j] == "'" and sql[j + 1:j + 2] == "'":
                    j += 2
                elif sql[j] == "'":
                    break
                else:
                    j += 1
            current.append("''")
            i = j + 1
            continue
        if char == "$":
            tag = re.match(r"\$[A-Za-z_]*\$", sql[i:])
            if tag:
                end = sql.find(tag.group(0), i + len(tag.group(0)))
                current.append("$body$")
                i = n if end < 0 else end + len(tag.group(0))
                continue
        if char == ";":
            out.append("".join(current))
            current = []
        else:
            current.append(char)
        i += 1
    out.append("".join(current))
    return [re.sub(r"\s+", " ", item).strip().lower() for item in out if item.strip()]


def review_sql(sql):
    """The reasons this migration is not additive; empty when it is."""
    reasons = []
    parsed = statements(sql)
    recreated = {m.group("name") for item in parsed for m in (ADD_CONSTRAINT.match(item), CREATE_POLICY.match(item)) if m}
    created = {m.group("name") for item in parsed for m in [CREATED_TABLE.match(item)] if m}
    for item in parsed:
        kind = " ".join(item.split()[:3])
        if item.startswith("revoke "):
            if not REVOKE_FROM_PUBLIC.match(item):
                reasons.append(f"{kind}: a privilege is taken away from a role the serving release uses")
            continue
        rls = RLS_SWITCH.match(item)
        if rls:
            if rls.group("name") not in created:
                reasons.append(f"{kind}: row-level security is switched on for a table this migration did not create")
            continue
        if item.startswith("alter table"):
            if NOT_NULL_ADDED.search(item) and " default " not in item and " add constraint " not in item:
                reasons.append(f"{kind}: a NOT NULL column without a default breaks the inserts of the serving release")
                continue
            if NOT_NULL.search(item):
                reasons.append(f"{kind}: a rename, a type change, a dropped column or a NOT NULL change breaks the serving release")
                continue
            drop = DROP_REPLACED.match(item)
            if drop:
                if drop.group("name") not in recreated:
                    reasons.append(f"{kind}: a constraint is dropped and not created again in the same migration")
                continue
            if not any(rule.match(item) for rule in ALTER_ADDITIVE):
                reasons.append(f"{kind}: an ALTER TABLE action the gate cannot show to be additive")
            continue
        policy = DROP_POLICY.match(item)
        if policy:
            if policy.group("name") not in recreated:
                reasons.append(f"{kind}: a policy is dropped and not created again in the same migration")
            continue
        if not item.startswith(ADDITIVE):
            reasons.append(f"{kind}: a statement the gate cannot show to be additive")
    return reasons


def _git(*args):
    return subprocess.run(["git", *args], capture_output=True, check=False, timeout=30)


def review_range(active, candidate, git=_git):
    """(refused reasons, names of the migrations the candidate adds) between two source revisions."""
    listing = git("diff", "--name-status", "--no-renames", "-z", "--end-of-options", active, candidate, "--", MIGRATIONS)
    if listing.returncode != 0:
        return ["the migrations of the two releases cannot be compared"], []
    fields = [field.decode("utf-8", "surrogateescape") for field in listing.stdout.split(b"\0") if field]
    reasons, added = [], []
    for status, path in zip(fields[0::2], fields[1::2]):
        name = path.rsplit("/", 1)[-1]
        if not FILENAME.fullmatch(name):
            reasons.append(f"{name}: an unexpected migration file name")
        elif status != "A":
            reasons.append(f"{name}: an applied migration was changed or removed (applied migrations are immutable)")
        else:
            content = git("show", f"{candidate}:{path}")
            if content.returncode != 0:
                reasons.append(f"{name}: unreadable")
                continue
            added.append(name)
            reasons += [f"{name}: {reason}" for reason in review_sql(content.stdout.decode("utf-8", "replace"))]
    return reasons, added


def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    if len(argv) != 2 or not all(re.fullmatch(r"[a-f0-9]{40}", value) for value in argv):
        print("usage: check_expand_only.py <active-sha> <candidate-sha>", file=sys.stderr)
        return 2
    reasons, added = review_range(*argv)
    if reasons:
        for reason in reasons:
            print(f"REFUSED {reason}", file=sys.stderr)
        return REFUSED
    print(f"PASS {len(added)} added migration(s) are additive: {', '.join(added) or 'none'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
