# Session handoff

Updated 2027-01-01. Run `python3 tools/project_state.py` first: it computes delivered stories, the next one, its blockers and the state of Git. This note only holds what a script cannot know. Rewrite it at the end of a session, do not add to it. Older sessions are in the [archive](continuation-archive.md).

## Design branch

Aymen requested a V2 design handoff on docs/design-v2. Start at [the new plan](design/README.md). The team Figma file contains the consultation path. Story approval history below belongs to the previous design. The V2 variants need review before replacing any approved implementation. No production code, deployment or story gate changed here.

## Now

M3 is in progress. Story 5.3 has its scope (UD-163, UD-164), its approved design (UD-165) and its development authorization (UD-166), for this story only. No application code, test or migration is written yet.

All of it comes from [pull request 233](https://github.com/Aymenchaghoub/etaye/pull/233), with BR-012, the criteria of 5.3, 6.3 and 6.4, D-92 and D-93. Start from the [phase 0 file](implementation-artifacts/story-5-3-phase-0.md) and the [approved page](https://github.com/Aymenchaghoub/etaye/blob/ac74f7bf1b3c72b27c4a9bf7ce7120c850360a63/docs/design/reviews/2026-12-23-story-5-3-phase0-review.html), which stays unchanged.

Staging serves `24d082f` (PR #229) at 100 % of the traffic, delivered by the [automatic run 51415647102](https://github.com/Aymenchaghoub/etaye/actions/runs/51415647102) with no migration. The fallback is revision `ca-etaye-demo--git-1aa015be4592-48415249028-1`, kept at 0 % of the traffic. It still carries the vulnerabilities that PR #229 fixes.

The PostgreSQL demonstration image keeps 118 high or critical findings, 86 of them without a Debian fix. It is never published. The [dated record](operations/deployment-readiness.md#residual-findings-after-the-security-update-of-2026-12-23) holds the list, Aymen's decision and the events that reopen it.

## Engineering standards

The portable `engineering-standards` skill and its BMAD rules come from `chore/engineering-standards-skill` ([description and limits](agent-setup.md#engineering-standards-in-bmad)). Aymen approved the rules, the AGENTS.md line and its priority over `karpathy-guidelines`, then the pull request and its merge on 2026-12-27, to try the skill on story 5.3. Its effect on delivered code is not measured.

Two changes to the BMAD reviewers wait for a measure: removing the minimum number of findings of Blind Hunter (lot Q), then giving it the skill (lot R). The benchmark is outside the repository, in `~/Projets/etaye-local-artifacts/engineering-standards-benchmark-5/`. Aymen authorized the first session of lot Q only, once the weekly quota is under the 60 % limit of its protocol. Its launcher does not set the effort level of the model yet.

The rest of this note is the state of `main`. The newer handoff of story 5.3 is committed on `feat/5.3-inspect-statement-support`. Keep that one when the two meet, and add this section to it.

## Open choices

- Reviewer changes of the engineering standards: decided after lots Q and R, each with its own authorization.
- Final reviewer of story 5.3: not assigned.
- [D-92](planning-artifacts/deferred-work.md): S-13 and the seeded file, a separate story or story 3.5, before the M6 demonstration.
- [D-93](planning-artifacts/deferred-work.md): a different later source that contradicts the cited one, in phase 0 of story 6.3.

## Known limits

- A throwaway rule was measured for the phase 0. It flags 9 of 21 misleading free-prose statements and 8 of 21 correct ones by mistake. It suits computed statements, not the reports of M4 alone. It does not see a true value attached to the wrong measurement.
- The booking journey no longer clicks the hidden list button (PR #231). The cause was reproduced locally, but the report of the CI run that failed was not kept, so that exact run is not proven.
- Dependency updates wait for one later pass with Aymen: pypdf, soupsieve and the two open alerts on semver and pillow ([D-91](planning-artifacts/deferred-work.md)).

## Next

Review the V2 source states for 5.3 with Aymen. Compare against the active feature branch before any client work. Review the design branch separately. Preserve the feature branch handoff at integration.
