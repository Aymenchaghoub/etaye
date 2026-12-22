"""Read and check the story registry (docs/planning-artifacts/development-gate.toml).

The registry is the only place where authorization, merge and working order are written. The validator, the project state and
the cockpit generator of the sibling repository all read it. Every defect raises ValueError: nothing is authorized by default.
"""
import datetime
import json
import re
import tomllib

GATE = "docs/planning-artifacts/development-gate.toml"
REGISTER = "docs/planning-artifacts/decisions-assumptions.md"
INDEX = "docs/planning-artifacts/epics/story-index.json"
STORY = re.compile(r"\d{1,2}\.\d{1,2}|D-\d+")
DECISION = re.compile(r"UD-(\d+)")
NEGATED = re.compile(r"\b(?:not|never|no\s+longer)(?:\s+\w+){0,3}\s+(?:authorized|validated|granted|covers?)\b|refus|withdrawn")
STORY_KEYS = {"id", "decision", "mandate", "phase_0", "pr", "merged"}


def _tables(data, name, allowed):
    tables = data.get(name, [])
    if not isinstance(tables, list) or any(not isinstance(item, dict) for item in tables):
        raise ValueError(f"{name} must be written as [[{name}]] entries")
    seen = set()
    for item in tables:
        ident = item.get("id")
        if not isinstance(ident, str) or not ident:
            raise ValueError(f"[[{name}]] requires an id")
        if item.keys() - allowed:
            raise ValueError(f"Unknown keys in [[{name}]] {ident}")
        if ident in seen:
            raise ValueError(f"duplicate {name} ID: {ident}")
        seen.add(ident)
    return tables


def _story_list(item, name):
    stories = item.get("stories")
    if not isinstance(stories, list) or not stories or any(not isinstance(story, str) for story in stories):
        raise ValueError(f"[[{name}]] {item['id']} requires a list of story IDs")
    if len(set(stories)) != len(stories):
        raise ValueError(f"[[{name}]] {item['id']} lists a story twice")
    return stories


def _decision_number(value, owner):
    match = DECISION.fullmatch(value) if isinstance(value, str) else None
    if not match:
        raise ValueError(f"{owner} requires a decision such as UD-41")
    return int(match[1])


def load(root, read=None):
    """Return {"stories": [...], "mandates": [...], "milestones": [...]} in file order, or raise ValueError.

    `read` maps a path to its text, to read another revision than the files of `root`; it raises OSError when it cannot.
    """
    read = read or (lambda name: (root / name).read_text(encoding="utf-8"))
    try:
        data = tomllib.loads(read(GATE))
    except (OSError, UnicodeError) as exc:
        raise ValueError(f"unreadable registry: {exc}") from exc
    if data.keys() - {"etaye", "milestone", "mandate", "story"}:
        raise ValueError("Unknown keys in the story registry")
    etaye = data.get("etaye")
    if not isinstance(etaye, dict) or etaye.get("development_authorized") is not False:
        raise ValueError("[etaye] development_authorized must be false")
    if etaye.keys() - {"development_authorized", "phase", "test_artifacts"}:
        raise ValueError("Unknown keys in [etaye] authorization config")
    if any(not isinstance(etaye.get(key, ""), str) for key in ("phase", "test_artifacts")):
        raise ValueError("[etaye] phase and test_artifacts must be strings")

    stories = _tables(data, "story", STORY_KEYS)
    mandates = _tables(data, "mandate", {"id", "decision", "stories"})
    milestones = _tables(data, "milestone", {"id", "title", "stories"})
    known = None
    if stories or mandates or milestones:
        try:
            known = {story["id"] for story in json.loads(read(INDEX))}
        except (OSError, ValueError, KeyError, TypeError) as exc:
            raise ValueError(f"unreadable story index: {exc}") from exc

    for item in milestones:
        if set(_story_list(item, "milestone")) - known:
            raise ValueError(f"unknown story in milestone {item['id']}")
    ordered = [story for item in milestones for story in item["stories"]]
    if milestones and (len(ordered) != len(set(ordered)) or set(ordered) != known):
        raise ValueError("the milestones must list every story of the index exactly once")

    covered = {}
    for item in mandates:
        number = _decision_number(item.get("decision"), f"mandate {item['id']}")
        if set(_story_list(item, "mandate")) - known:
            raise ValueError(f"unknown story in mandate {item['id']}")
        covered[item["id"]] = (number, item["stories"])

    previous, pull_requests = 0, set()
    for item in stories:
        ident = item["id"]
        if not STORY.fullmatch(ident) or (not ident.startswith("D-") and ident not in known):
            raise ValueError(f"unknown authorized story: {ident}")
        if "mandate" in item:
            if "decision" in item:
                raise ValueError(f"story {ident} has both a decision and a mandate")
            if item["mandate"] not in covered or ident not in covered[item["mandate"]][1]:
                raise ValueError(f"story {ident} is not covered by an active mandate")
            if "phase_0" not in item:
                raise ValueError(f"story {ident} requires the validation of its phase 0 under mandate {item['mandate']}")
            number = _decision_number(item["phase_0"], f"the phase 0 of story {ident}")
            if number <= covered[item["mandate"]][0]:
                raise ValueError(f"the phase 0 of story {ident} must be validated after its mandate")
        else:
            if "phase_0" in item:
                raise ValueError(f"the phase 0 of story {ident} authorizes nothing without a mandate")
            number = _decision_number(item.get("decision"), f"story {ident}")
        if number <= previous:
            raise ValueError(f"story {ident} breaks the order of the decisions")
        previous = number
        if ("pr" in item) != ("merged" in item):
            raise ValueError(f"story {ident} requires pr and merged together")
        if "pr" in item:
            if type(item["pr"]) is not int or item["pr"] < 1 or type(item["merged"]) is not datetime.date:
                raise ValueError(f"story {ident} requires a pull request number and a merge date")
            if item["pr"] in pull_requests:
                raise ValueError(f"pull request {item['pr']} is recorded for two stories")
            pull_requests.add(item["pr"])
    return {"stories": stories, "mandates": mandates, "milestones": milestones}


def grants(registry):
    """What Aymen granted, without the merge data: a new element is a new authorization."""
    return ({("story", item["id"], item.get("decision"), item.get("mandate"), item.get("phase_0")) for item in registry["stories"]}
            | {("mandate", item["id"], item["decision"], *item["stories"]) for item in registry["mandates"]})


def visible_text(text):
    """Keep line boundaries while ignoring fenced examples and hidden comments."""
    return re.sub(
        r"^ {0,3}(?P<fence>`{3,})[^`\n]*(?:\n|\Z).*?(?:^ {0,3}(?P=fence)`*[ \t]*$|\Z)"
        r"|<!--.*?(?:-->|\Z)",
        lambda hidden: "\n" * hidden[0].count("\n"),
        text,
        flags=re.MULTILINE | re.DOTALL,
    )


def read_register(root):
    try:
        return visible_text((root / REGISTER).read_text(encoding="utf-8"))
    except (OSError, UnicodeError):
        return ""


def _decision_cell(register, decision):
    rows = re.findall(rf"^[ \t]*\|[ \t]*{decision}[ \t]*\|(?:([^|\n]*)\|)?", register, re.MULTILINE)
    return rows[0].casefold() if len(rows) == 1 else ""


def _grants(cell, wording, stories):
    pattern = r"\b(?:\d{1,2}\.\d{1,2}|d-\d+)\b" if any(story.startswith("D-") for story in stories) else r"\b\d{1,2}\.\d{1,2}\b"
    return bool(re.search(wording, cell) and set(re.findall(pattern, cell)) == {story.casefold() for story in stories}
                and not NEGATED.search(cell))


def register_errors(registry, register):
    """Every authorization must be written, alone and without negation, in the decision cell of its register row."""
    errors = []
    for mandate in registry["mandates"]:
        wording = rf"\bmandate for milestone {re.escape(mandate['id'].casefold())} covers stor(?:y|ies)\b.*\bonly\b"
        if not _grants(_decision_cell(register, mandate["decision"]), wording, mandate["stories"]):
            errors.append(f"Mandate {mandate['id']} requires {mandate['decision']} in {REGISTER} to cover exactly its stories")
    for story in registry["stories"]:
        ident, name = story["id"], re.escape(story["id"].casefold())
        if "mandate" in story:
            if not _grants(_decision_cell(register, story["phase_0"]),
                           rf"\bphase 0 validated for \*{{0,2}}story {name} only\b\*{{0,2}}", [ident]):
                errors.append(f"Story {ident} requires {story['phase_0']} in {REGISTER} to validate the phase 0 of only story {ident}")
        elif not _grants(_decision_cell(register, story["decision"]),
                         rf"\bauthorized for \*{{0,2}}story {name} only\b\*{{0,2}}", [ident]):
            errors.append(f"Story {ident} authorization requires {story['decision']} in {REGISTER} to authorize only story {ident}")
    return errors
