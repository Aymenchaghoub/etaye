---
name: etaye-phase-0
description: Prepare the phase 0 of an Étaye story before any code. Collects its current sources by section, checks them against the code, and gives Aymen only the decisions that are really open. Use for "phase 0", "prépare la story", "context packet" or before asking for a story authorization.
---

# Étaye phase 0

The result is a decision request, not an authorization: write no application code, test or migration, and never add a `[[story]]` or `[[mandate]]` entry.

1. Run `python3 tools/project_state.py`, then `uvx --quiet --with pyyaml python tools/story_sources.py <id>`. Read the generated file whole, then its index and the lines the plan lists as left out: open each one that touches the story. The reading rule in AGENTS.md decides what else must be read.
2. Check the sources against the code: which operations are served, which columns and tables exist, what the dependency really delivered. Group these searches in a few commands. A document can describe a state that has changed. Cite `path:line`.
3. For each acceptance criterion, write what proves it and whether that proof is possible now. A criterion that needs an undelivered story is a decision to raise, not a detail.
4. List what blocks: design families without approval, deferred items this story triggers, contradictions between sources, rules the story index forgets. When the code shows that a deferred item is wider or narrower than its entry, say so.
5. Write `docs/implementation-artifacts/story-<id with a dash, such as 5-3>-phase-0.md` in English, 150 lines at most: goal, revision read, rules that apply, state of the code, criteria and proof, open decisions, risks, what was not verified, and for a visible change the approved shell and background reference. Reference the sources instead of copying them. Besides this file, change only the handoff note, and commit nothing. Check the links with `python3 tools/validate_docs.py --report reports/document-validation.json`: without that option it rewrites a tracked report.
6. Give Aymen, in French, the open decisions only, numbered: the question, the options, a recommendation and what it changes. Leave out what a source already settles. Make a local HTML page only for a visual or structural choice.

Stop there. Scope answers, design approval and development authorization are three separate agreements.
