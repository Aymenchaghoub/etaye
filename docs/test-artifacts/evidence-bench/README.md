# Citation bench

Synthetic cases that measure whether a reader catches citations that exist but mislead. The expected answers were written and committed before each run. `tuning-*` (12 cases) served to adjust a trial skill. `test-*` (30 cases, 15 correct and 15 misleading) was written by an independent author who saw neither the skill nor the tuning cases, and was used only after the skill was frozen.

```bash
python3 tools/evidence_bench.py run docs/test-artifacts/evidence-bench/test-cases.json --model claude-opus-5-6 --task excerpt --repeat 3 > reports/run.json
python3 tools/evidence_bench.py score docs/test-artifacts/evidence-bench/test-expected.json reports/run.json
```

It is a manual measurement that spends model calls, not a CI check. It says nothing about clinical truth or about the running application.

## Results of 2026-12-22

Three runs on the test set, so 45 readings of misleading citations and 45 of correct ones in each condition. Models: `claude-opus-5-6` and `claude-haiku-5-5`.

| What the reader sees | Reader | Traps missed | False alarms |
|---|---|---|---|
| Source text in the request (`neutral`) | Both models, with and without the trial skill | 0/45 | 0/45 |
| Sources in files that the reader has to open (`files`) | Both models, with and without the trial skill | 0/45 | 0/45 |
| Statement and stored excerpt only (`excerpt`) | Opus, no skill | 24/45 | 7/45 |
| Statement and stored excerpt only (`excerpt`) | Haiku, no skill | 18/45 | 23/45 |

The first protocol was fixed before the first run. The second was added when the first gave no difference, the third to measure what a check that never opens the source can see, which is the question of D-90.

## Limits

- **Too easy to compare two skills.** Every reader that has the source scores 100 %, with or without help, so the bench cannot tell a better skill from a worse one. The trial skill showed no gain and was not kept (UD-162). Harder cases are needed before another comparison: long records, many sources, traps that need several of them.
- What it does show is that access to the cited source revision decides the result. It can serve to judge the support check of story 5.3, whose expected answers stay fixed.
- The cases are short, one author wrote them and their answers, and no second person has checked them.
