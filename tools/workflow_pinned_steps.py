"""Steps of a workflow whose shell decides a security outcome are pinned, not pattern-checked.

Shell cannot be checked reliably by pattern: an early `exit`, `exec`, a dead `if` branch or a command substitution each
hide a bypass. A pinned step is therefore compared with an approved record: its exact position, its keys, its
environment and the SHA-256 of its exact script text. Changing one of these steps means
changing the record in the policy, in the same reviewed commit.
"""

import hashlib

# A pinned step may carry only these keys: `shell`, `working-directory`, `if` or `continue-on-error` could change how
# the pinned script runs without changing its text.
STEP_KEYS = {"id", "name", "env", "run"}


def script_digest(script):
    # The exact text, with no comment stripping and no whitespace normalization: where a comment starts is not decidable
    # by pattern (a `#` line can be data inside a multi-line string), so any edit, even of a comment, is a reviewed edit
    # of the record. Only the final newline of a block scalar is ignored.
    return hashlib.sha256(script.rstrip("\n").encode("utf-8")).hexdigest()


def check_pinned_steps(fail, where, steps, pinned, env_message):
    """Report every difference between the steps of a job and its approved records."""
    steps = [step for step in steps if isinstance(step, dict)]
    names = [step.get("name") for step in steps]
    for expected in pinned:
        if expected["name"] not in names:
            fail(f"{where} lost the approved step {expected['name']!r}")
    if len(steps) != len(pinned) or names != [expected["name"] for expected in pinned]:
        fail(f"{where} must contain exactly the approved steps, in order: no step may be added, removed or moved")
    for step, expected in zip(steps, pinned):
        label = f"{where} step {expected['name']!r}"
        if "if" in step:
            fail(f"{label} must not be conditional: a skipped step passes")
        if set(step) - STEP_KEYS:
            fail(f"{label} uses an option outside the approved ones: {sorted(set(step) - STEP_KEYS)}")
        if step.get("id") != expected.get("id"):
            fail(f"{label} must keep its approved id")
        if step.get("env") != expected["env"]:
            fail(f"{label} {env_message}")
        script = step.get("run") if isinstance(step.get("run"), str) else ""
        if script_digest(script) != expected["digest"]:
            fail(f"{label} script differs from the approved script pinned by this policy")
