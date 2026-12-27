---
name: engineering-standards
description: 'Decision rules for design, tests and review of code changes. Use when implementing a feature, fixing a bug, refactoring, writing or changing automated tests, or reviewing a code diff, branch or pull request. Mots-clés : implémenter, développer, corriger un bug, refactoriser, écrire des tests, revue de code, relire un diff. Not for writing, rewriting or translating prose, product scoping, requirements work, or editorial review of documents.'
---

# Engineering standards

Use these rules to decide, not to narrate. The host repository keeps its workflow, commands, thresholds, domain rules, approvals and output formats.

## Levels and precedence

- **MUST**: an obligation someone can check. **SHOULD**: the default; an exception needs a stated reason. **CONSIDER**: an option that depends on context.
- Explicit user decisions and applicable requirements set the scope. Host rules come next, then this skill. When a host rule is stricter, apply it.
- MUST report a real contradiction between authoritative sources: quote both with their location, suspend only the decision it affects and continue the rest. Do not pick a side silently.
- MUST follow local conventions, except one that reproduces a security flaw or risks corrupting data. Report that one.
- A style preference never blocks anything.

## Open a reference when you need it

Paths are relative to this file. Read each reference that applies to the decision at hand, once. One task can need several; skip the others.

| Work | Read |
| --- | --- |
| Adding or changing a module, function, type, dependency, query, error path or log | [references/design.md](references/design.md) |
| Writing, changing or planning tests | [references/testing.md](references/testing.md) |
| Fixing a bug, refactoring, or touching code without reliable tests | [references/existing-code.md](references/existing-code.md) |
| Reviewing a diff, branch or pull request | [references/review.md](references/review.md) |

## Before writing code

1. MUST tie each business decision to an applicable requirement, a validated decision or behavior that is explicitly preserved. If none settles it, ask; do not invent the rule or hide it in a default.
2. MUST sketch the observable contract: inputs, results, expected failures, persisted effects. A contract is a description; it does not call for a technical interface.
3. MUST search for an existing component, helper or test that already does the job, and check an API against the installed version before calling it.
4. MUST establish the cause of a defect before changing production behavior for it. A test that reproduces it comes before that, and often shows the cause.

## Decisions that apply everywhere

- **Abstraction.** Every abstraction must pay for itself. Before adding a layer, name what would concretely be lost without it. If the answer is nothing, MUST leave it out of the change. A useless layer that already exists outside the scope is reported, not removed.
- **Duplication.** Ask: would it be a bug if these two diverged? Yes: MUST unify the authoritative rule at the second occurrence; [references/design.md](references/design.md) covers parts that are deployed separately. No: MUST keep the rules independent, even at the fifth. Unsure: keep them apart and look again at the third. Similar text is not evidence of shared knowledge.
- **Behavior.** MUST preserve public contracts and observable behavior unless a change was explicitly decided.
- **Failures.** MUST make every expected business failure explicit, typed and tested. MUST NOT swallow an error or add a fallback that hides an outage.
- **Tests.** MUST have, for each changed behavior, a test that fails when that behavior breaks, and see it fail for the expected reason before implementing. An existing red test that isolates the point counts. A test that characterizes existing behavior is the exception: it starts green. MUST meet every local threshold; no universal percentage replaces that.
- **Scope.** MUST limit refactoring to code the task already changes or that must move to make the task easier. Keep it separate from the behavior change. Report other debt with its impact.

## Never

- Weaken an assertion, or disable a check, to get a green result.
- Write a test that only checks its own mocks.
- Compute an expected result by copying the algorithm under test.
- Announce a success without evidence. Zero tests executed proves nothing.

## When reporting

MUST keep four things apart: checks that were run (with the command and its result), observations, deductions, and what was not verified. Use the format the host asks for.
