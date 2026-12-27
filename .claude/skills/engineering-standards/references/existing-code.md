# Changing existing code

## Code without reliable tests

1. MUST characterize the current behavior before changing it: write tests that record what it does today, including results that look odd.
2. Mark an odd result as observed, not as desired. Someone may depend on it.
3. Change one thing, then run the characterization tests again.

## Fixing a bug

- MUST have a test that isolates the defect, states the expected result and is red before the fix. Reuse an existing one when it does that; otherwise write it. If it cannot run here, say what stays unverified.
- MUST keep the legitimate behavior around it: a separate characterization test covers it and stays green. Do not freeze the defect in that test.
- MUST fix the cause. Follow the wrong value back to where it becomes wrong. A guard at the place where it is noticed hides it for the other callers.
- When the expected result is not written anywhere, it is a business decision: ask for it.

Counter-example: a total is wrong when a list is empty, and the display is patched to show 0. The export still uses the wrong total.

## Refactoring

- The scope rule of SKILL.md applies. "While I am here" is not a reason.
- MUST keep observable behavior identical, with the same tests green before and after.
- When commits are allowed, MUST put the refactoring in its own commit. When they are not, keep the two changes separate and give the planned split.
- MUST NOT add cosmetic cleanup of adjacent code to a change.

## Public contracts

An API field, an event, a stored format, an error code, a default value and an ordering are contracts as soon as someone can observe them. MUST preserve them unless a change was explicitly decided; then say who is affected and how they migrate.

## Debt outside the scope

Report it in one or two lines: location, concrete impact, and what would trigger the fix. Do not fix it. Use the register of the host project when there is one.

## Commits, when they are allowed

SHOULD prepare atomic commits: one intention each, coherent, and verifiable alone. The build and tests pass at each one.
