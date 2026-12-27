# Testing

## The loop

1. Sketch the observable contract, then list its cases: normal, each boundary (just before, exactly on, just after), each expected failure.
2. Search for tests that already cover them. Extend or reuse one before adding another; name the file and the test you found.
3. Write one test, or take the existing one that is already red for this reason, and run it. It fails for the expected reason. A compilation error or a broken fixture is not that failure.
4. Implement the minimum, run, refactor, run again.

If the tests cannot run in the current environment, say so and mark the result as not verified.

## Choose the level

| What is at stake | Test it with |
| --- | --- |
| A business rule or a transformation | Direct calls, without database or HTTP |
| Queries, constraints, locks, transactions, migrations | The production database engine, on an isolated instance |
| Routing, serialization, authentication, status codes | The real HTTP layer of the application |
| A third party you do not control, time, randomness | A double at that boundary, plus a contract check when one is available |

- SHOULD prefer real dependencies. A double inside your own code usually tests the double.
- MUST NOT replace the production engine with another one to prove persistence. Its locks, constraints and isolation differ.

## Transactions and side effects

List every persisted effect before writing the test: main row, history or audit, messages to publish, idempotency record, counters, files. For each one, the contract says what a failure does to it: rolled back, kept, or untouched because it was there before. An audit of the refusal may have to survive.

Record the initial state, with a second record that must not move. Then prove both directions:

- success: each effect exists once, with its values, and points to the right record;
- failure: cause a real failure at each write that can fail, and MUST prove that the failure point was reached. A switch that never fires leaves a test that proves nothing, or that fails for another reason. Then read the database and compare it with the exact state the contract gives, not only with the error returned;
- after the failure: remove the cause and check the exact result of a new attempt, when the contract allows one.

## Is this test worth something?

Break the behavior on purpose, in thought or for real. If the test stays green, it does not protect that behavior.

| Bad test | Why | Instead |
| --- | --- | --- |
| `when(repo.find(1)).thenReturn(a)` then asserts `repo.find(1)` is `a` | It checks its mock | Assert what the code does with `a` |
| `expected = price * (1 + rate)` in the test of a tax function | It copies the algorithm | Write the literal: 100.00 at 20 % gives 120.00 |
| `assertNotNull(result)` for a computed amount | Any wrong amount passes | Assert the amount |
| A snapshot updated because it was red | The assertion followed the bug | Explain the difference first |

- MUST keep existing assertions as strict as they were, unless the behavior was explicitly changed. Then the test changes with the decision that justifies it.
- MUST NOT skip a test, exclude a file or lower a threshold to pass.
- MUST check that the runner executed the tests you count on. Read the number in its output.
