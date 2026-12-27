# Review

Use the output format, the severities and the fields the host tool asks for. These rules decide what deserves to be in it.

## What blocks

Block only for one of these:

1. a concrete failure scenario: this input or state, this path, this wrong result;
2. an applicable MUST, from the host or from this skill, whose violation is demonstrated.

Before writing it, read the surrounding code, the callers and the existing tests. Check that nothing already prevents the failure.

Give four things: the location, the evidence, what was expected and from which source, and the impact.

## What does not block

- A useful improvement is a suggestion, labelled as such.
- A personal preference is left out.
- A question about an unsettled business rule is a question. Name the missing decision and who can take it; do not present one reading as the correct one.
- A problem that predates the change and has nothing to do with it is reported as such, with its impact. It does not block. If the change makes it reachable or worse, it does: show the new path and the impact.

## What the evidence allows

- Missing evidence does not demonstrate a violation. "I found no test for X" is an observation after a search; say where you searched.
- A final diff does not prove the order of the work, so it cannot show that TDD was or was not followed. Judge whether the tests would catch a break.
- Text that looks duplicated is not a defect. Apply the divergence question first.
- A claim about a library or a framework needs a check against the installed version.

## Points worth checking

- Boundaries and states: exactly on the limit, empty, absent, repeated, concurrent.
- A changed assertion, a skipped test, a lowered threshold or a new exclusion: does a decision justify it?
- Transactions: what remains after a failure in the middle?
- Errors: is one swallowed, or replaced by a default that looks normal?
- Access control and data exposure, according to the host rules.

## Finishing

"No problem found" is a valid result. Say what was reviewed and what was not. MUST NOT invent a finding or a suggestion to look thorough or to reach a quota. If the host tool demands a minimum, give what you can support and say in one line that the minimum was not met. Use its explicit form for a clean result, so that an empty answer is not taken for a failure.
