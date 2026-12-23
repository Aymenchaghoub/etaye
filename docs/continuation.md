# Session handoff

Updated 2026-12-23. Run `python3 tools/project_state.py` first: it computes delivered stories, the next one, its blockers and the state of Git. This note only holds what a script cannot know. Rewrite it at the end of a session, do not add to it. Older sessions are in the [archive](continuation-archive.md).

## Now

M3 is in progress. Story 5.3 has its scope (UD-163, UD-164), its approved design (UD-165) and its development authorization (UD-166), for this story only. No application code, test or migration is written yet.

All of it comes from [pull request 233](https://github.com/Aymenchaghoub/etaye/pull/233), with BR-012, the criteria of 5.3, 6.3 and 6.4, D-92 and D-93. Start from the [phase 0 file](implementation-artifacts/story-5-3-phase-0.md) and the [approved page](design/reviews/2026-12-23-story-5-3-phase0-review.html), which stays unchanged.

Staging serves `24d082f` (PR #229) at 100 % of the traffic, delivered by the [automatic run 51415647102](https://github.com/Aymenchaghoub/etaye/actions/runs/51415647102) with no migration. The fallback is revision `ca-etaye-demo--git-1aa015be4592-48415249028-1`, kept at 0 % of the traffic. It still carries the vulnerabilities that PR #229 fixes.

The PostgreSQL demonstration image keeps 118 high or critical findings, 86 of them without a Debian fix. It is never published. The [dated record](operations/deployment-readiness.md#residual-findings-after-the-security-update-of-2026-12-23) holds the list, Aymen's decision and the events that reopen it.

## Open choices

- Final reviewer of story 5.3: not assigned.
- [D-92](planning-artifacts/deferred-work.md): S-13 and the seeded file, a separate story or story 3.5, before the M6 demonstration.
- [D-93](planning-artifacts/deferred-work.md): a different later source that contradicts the cited one, in phase 0 of story 6.3.

## Known limits

- A throwaway rule was measured for the phase 0. It flags 9 of 21 misleading free-prose statements and 8 of 21 correct ones by mistake. It suits computed statements, not the reports of M4 alone. It does not see a true value attached to the wrong measurement.
- The booking journey no longer clicks the hidden list button (PR #231). The cause was reproduced locally, but the report of the CI run that failed was not kept, so that exact run is not proven.
- Dependency updates wait for one later pass with Aymen: pypdf, soupsieve and the two open alerts on semver and pillow ([D-91](planning-artifacts/deferred-work.md)).

## Next

Once pull request 233 is on `main`, implement story 5.3 on `feat/5.3-inspect-statement-support` with the tests listed in the phase 0 file. First point to prove: a source must be read under the clinical scope, or the chosen answers of a preparation come back empty without an error. Aymen approves the captures of the running application, then the merge, separately.
