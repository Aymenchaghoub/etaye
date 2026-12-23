# Session handoff

Updated 2026-12-23. Run `python3 tools/project_state.py` first: it computes delivered stories, the next one, its blockers and the state of Git. This note only holds what a script cannot know. Rewrite it at the end of a session, do not add to it. Older sessions are in the [archive](continuation-archive.md).

## Now

M3 is in progress. Story 5.2 is the last delivered story. PR #229 (security update), #230 (story sources and citation bench) and #231 (booking journey test) are merged. The work on the agents' tooling is finished.

Staging serves `24d082f` (PR #229) at 100 % of the traffic, delivered by the [automatic run 51415647102](https://github.com/Aymenchaghoub/etaye/actions/runs/51415647102) with no migration. The live digests equal the published ones, the authenticated checks and the two cross-practice refusals passed, and the temporary runner rule and candidate label are removed. After a scale to zero, the first readiness request answered 200 in 34 s.

The fallback is revision `ca-etaye-demo--git-1aa015be4592-48415249028-1`, kept at 0 % of the traffic. It still carries the vulnerabilities that PR #229 fixes.

The PostgreSQL demonstration image keeps 118 high or critical findings, 86 of them without a Debian fix. It is never published. The [dated record](operations/deployment-readiness.md#residual-findings-after-the-security-update-of-2026-12-23) holds the list, Aymen's decision and the events that reopen it.

## Open choices

- **D-90**, before the support check of story 5.3: store the text of the cited revision, or make the check read that revision. Aymen decides. [Deferred register](planning-artifacts/deferred-work.md)
- **D-89**: a preparation made only of choices has no source excerpt. Check it separately from D-90.
- Design of S-13 for story 5.3: review pending.

## Known limits

- The booking journey no longer clicks the hidden list button (PR #231). The cause was reproduced locally, but the report of the CI run that failed was not kept, so that exact run is not proven. For a user, a click made while the agenda loads could be lost. This was not observed and the product code is unchanged.
- Dependency updates wait for one later pass with Aymen: pypdf, soupsieve and the two open alerts on semver and pillow ([D-91](planning-artifacts/deferred-work.md)).

## Next

The next step is the phase 0 of story 5.3, when Aymen asks for it. That request will hold the questions on the display of the result and on the technical texts. Story 5.3 is not authorized: its code also needs the review of S-13, the D-90 decision and Aymen's written authorization.
