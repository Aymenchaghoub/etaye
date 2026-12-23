# Session handoff

Updated 2026-12-22. Run `python3 tools/project_state.py` first: it computes delivered stories, the next one, its blockers and the state of Git. This note only holds what a script cannot know. Rewrite it at the end of a session, do not add to it. Older sessions are in the [archive](continuation-archive.md).

## Now

M3 is in progress. Story 5.2 is merged and live on staging: revision `1aa015b` serves 100 % of the traffic, Flyway V23 is validated on Neon and both delivery locks are released. [Delivery record](continuation-archive.md#story-52-staging-delivery-checkpoint--2026-12-09)

The working method of agents is being rebuilt under [UD-160](planning-artifacts/decisions-assumptions.md#agent-working-system--2026-12-22): registry and state first, then guard rails.

## Open choices

- **D-90**, before the support check of story 5.3: store the text of the cited revision, or make the check read that revision. Aymen decides. [Deferred register](planning-artifacts/deferred-work.md)
- **D-89**: a preparation made only of choices has no source excerpt. Check it separately from D-90.
- Design of S-13 for story 5.3: review pending.

## Next

The [guard rails](agent-setup.md#guard-rails) are written and tested; Git hooks need their one-line activation in each clone. Next, after Aymen's review of the measurements: the evidence skill, the set of trapped citations and the story dossier, tried on story 5.3 in a throwaway copy. Story 5.3 stays unauthorized.
