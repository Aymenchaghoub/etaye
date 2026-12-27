# Design

## Shape of the code

- SHOULD extract a function when it carries a concept, protects an invariant or hides useful complexity. Length alone is not a reason.
- SHOULD use pure functions for transformations and objects for invariants. An object that only holds functions, or a function that must be called in the right order to keep data valid, is in the wrong form.
- SHOULD prefer immutable values. Keep mutation local to one function, or to the boundary of a tool that requires it.
- SHOULD compose. Accept inheritance when the subtype can really replace its parent everywhere, or when the framework requires it.
- MUST follow the idioms of the language and the project before a pattern imported from elsewhere.

| Situation | Decision |
| --- | --- |
| A 60-line function reads top to bottom and holds one idea | Leave it whole |
| Three lines decide whether an account may be closed | Extract and name them: they are a rule |
| An interface with one implementation, added "for tests" | Leave it out, unless it isolates a boundary that tests cannot use for real |
| A service that only forwards calls to a repository | Check what it carries: a transaction, an access check, a decorator, a published contract. If nothing, leave it out |

## Duplication

Apply the divergence question to the knowledge, not to the text.

| Case | Would divergence be a bug? | Decision |
| --- | --- | --- |
| A quote and its invoice both compute the tax | Yes, the customer would see two totals | One function from the second occurrence |
| A first name and a product label are both limited to 50 characters | No, each limit can change alone | Two constants, even with five of them |
| Two importers skip blank lines the same way | Unclear | Keep both, look again at the third |

Unify the rule where it is decided. When the occurrences sit on both sides of an independent boundary, such as two services deployed apart or a screen that previews what the server decides, sharing code can break the architecture. Then name the side that decides, and hold the other to the same contract with shared examples that both test suites run.

Reuse a suitable existing component at once; the third-occurrence rule does not delay that. Before merging two conditions, compare them on every boundary value and state. If one input gives different answers, they are different rules until a requirement says otherwise.

## Names, comments and documents

- MUST use the domain vocabulary in names, tests and messages, with one word per concept.
- CONSIDER aggregates and other tactical DDD patterns only where a domain has invariants that span several objects. A form that saves a record does not.
- SHOULD comment the reason, a constraint or an interface contract. Do not paraphrase the code.
- SHOULD record a durable decision with its trade-offs where the project keeps them. Do not generate a document that has no identified reader.

## Architecture and boundaries

- SHOULD fit the architecture to the complexity at hand. A simple read does not need the layers of a complex write.
- MUST keep each non-trivial business rule testable without a database or HTTP. Check the real boundaries separately.
- MUST return or raise an expected business failure in the form the language and project use for typed outcomes. A caller can tell "refused" from "broken".
- MUST keep the original cause when wrapping an error, and handle it at the boundary that can act on it. An intermediate layer that can only log and continue lets it pass.
- When a transaction is involved, MUST state which effects commit together and what is left after a failure.

## Data access and performance

- MUST deal with N+1 queries, unbounded reads and missing indexes while designing: name the query, the volume expected, its bound, and the index that serves it or the reason a scan is acceptable.
- MUST NOT shorten a result silently. When the request says nothing about a limit and the volume needs one, raise it: the limit is part of the contract.
- MUST measure before a micro-optimization, and report the measure.

## Dependencies

- MUST look at the language, the framework and the installed dependencies before adding one.
- When one is still needed, state what it replaces and what it costs: size, maintenance, license, security exposure.

## Logs

- SHOULD log the events that help a diagnosis, once, at the layer that handles them.
- MUST NOT log secrets, personal data or sensitive content. An identifier the project accepts is usually enough.
