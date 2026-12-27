# Agent setup and troubleshooting

Updated 2026-12-07. This guide describes actual installed project tooling, not a working application. Shared policy is AGENTS.md; CLAUDE.md imports it using `@AGENTS.md`. [Official Claude imports](https://code.claude.com/docs/en/memory) and [skills](https://code.claude.com/docs/en/skills), [official Codex skills](https://developers.openai.com/codex/skills/) support this arrangement. No application build/test command has been verified. Documentation/tooling CI was subsequently authorized; its checks are listed below.

## Pinned installation

Official stable BMAD **7.2.1**, Core Tools and Method, installed through the official npm installer on 2026-12-07 (npm latest and the GitHub latest release were both 7.2.1). The skills come from `bmad-code-org/BMAD-METHOD` at the commit recorded in `skills-lock.json`. Do not use the preview current main or the user's personal preview plugins. State: `npx bmad-method status` and `setup.py --status`; installer-managed files remain generated; durable project changes belong in `_bmad/custom/`, and the development gate lives in `docs/planning-artifacts/development-gate.toml`. The previous installation (6.12.4, core and BMM, installed 2026-11-02) is recoverable from the Git history at `0d335cc`; the tag `backup/bmad-6.12.4` and the off-repository copy were deleted on 2026-12-08.

Verified installation invocation (2026-12-07):

```bash
npx --yes bmad-method@7.2.1 install --directory "$PWD" --modules method --tools claude-code --yes --no-telemetry
```

Then `setup.py` ran with the answers `design_system = docs/design/design-system.md` and `repo_topology = monorepo`, `migrate_v6.py --clean` removed the v6 leftovers (a self-ignored `.v6-v7-migration-backup-<date>/` folder at the project root held the previous `_bmad/` until it was deleted on 2026-12-08), and `setup.py --remove-retired` removed the ten skills BMAD 7 retired. The 6.12.4 installation used `npx --yes bmad-method@6.12.4 install` with the `bmm` module and the answers listed in the Git history of this file.

Rerunning an installer can regenerate files; inspect Git state first and preserve custom/personal layers. The original two generated skill trees were byte-compared, one moved outside the repository as a temporary preservation copy, then `.agents/skills` linked to `../.claude/skills`. There is one authoritative project skill copy.

Unslop was installed using the skill-installer helper from `heydamir/unslop`, path `skills/unslop`, pinned commit `a6f121eee5f29c2f74976b75456feae8b66afb3a`, destination `.claude/skills`. Its repository-root license was fetched at that commit and retained locally. Author Damir Sokolovsky, CC BY4.0; see THIRD_PARTY_NOTICES.md. SKILL.md plus signs.md/tokens.md were read. No UI redesign performed.

## Karpathy Guidelines addition — 2026-11-17

Aymen requested a project-local installation for Claude Code and Codex from `multica-ai/andrej-karpathy-skills`. The skill-installer helper installed `skills/karpathy-guidelines` at commit `2c606141936f1eeef17fa3043a72095b4765b9c2` into `.claude/skills`. The existing `.agents/skills` symlink exposes the same copy to Codex. [Provenance](../.claude/skills/karpathy-guidelines/UPSTREAM.md) records source and license declarations; `SKILL.md` is unchanged and its Git blob matches upstream exactly.

Filesystem discovery paths were verified for both tools. Native discovery was not rerun for this addition; the earlier 30-skill observations below are dated evidence. The skill will be available on the next turn; open a fresh session if a running client retains its previous inventory. Project policy and the development authorization gate still apply.

## Design context in BMAD workflows

Aymen works with BMAD and Figma is often unreadable (Starter quota), so the workflows load the design rules and the expected rendering themselves. Team overrides in `_bmad/custom/` (committed, written with the `bmad-customize` procedure) append `persistent_facts` to:

- the workflows `bmad-build`, `bmad-build-auto`, `bmad-code-review`, `bmad-review`, `bmad-qa-generate-e2e-tests` and `bmad-walkthrough`: the whole [design-system reference](design/design-system.md), a short rule summary and the development gate;
- the agents `bmad-agent-dev`, `bmad-agent-ux-designer` (which also protects the existing DESIGN.md from regeneration) and `bmad-agent-po` (which also keeps the planning documents as the single source while the ticket tree is deferred, D-87): the rule summary, the gate and an instruction to read the reference before any visual work, so the file is not loaded twice when an agent runs one of the workflows above. BMAD 7 retired `bmad-ux`, `bmad-create-epics-and-stories` and `bmad-sprint-planning`; their overrides were removed on 2026-12-07.

Other BMAD skills carry no design facts; read the reference when their work touches visuals. The gate sentence points to `[etaye] development_authorized` in `docs/planning-artifacts/development-gate.toml`, currently `false`; changing it is Aymen's decision. The table moved there on 2026-12-07 out of `_bmad/custom/config.toml`, because BMAD 7 rejects unknown top-level tables in that file (`resolve_config.py --check`). The same file is the story registry: each authorized story has a `[[story]]` entry that names its row in the decision register, and the gate sentence says such a story is the only exception. `tools/story_registry.py` checks the entries, the mandates and the wording of the rows. Verified on 2026-11-18 with `resolve_customization.py` for the eleven skills of the v6 install and on 2026-12-07 with `resolve_customization.py --check` for the nine overrides of the v7 install; `tools/test_bmad_design_context.py` checks the files. To cover another skill, use `bmad-customize` and copy the same entries; the test discovers every `_bmad/custom/bmad-*.toml`.

## Engineering standards in BMAD

[engineering-standards](../.claude/skills/engineering-standards/SKILL.md) is Étaye's own skill (added 2026-12-27) for design, test and review decisions on code. The folder is portable: it names nothing from this repository, so it can be copied alone into `.claude/skills/` (Claude Code) or `.agents/skills/` (Codex) of another project. Paths, commands, thresholds, domain rules and BMAD instructions stay here. AGENTS.md points to it in one line, which covers work done without a BMAD skill.

`_bmad/custom/rules.toml` connects it, following the `bmad-customize` procedure:

| Skill | What it receives | Reaches its subagents |
| --- | --- | --- |
| `bmad-build`, `bmad-build-auto` | the whole `SKILL.md`, and the instruction to list it in the plan's `context:` | the implementer and the quick reviewer, which read `context:`, if the plan lists it |
| `bmad-code-review` | the whole `SKILL.md`, used by the session that triages the findings | the quick reviewer, through AGENTS.md and the plan's `context:` |
| `bmad-qa-generate-e2e-tests` | the whole `SKILL.md` | starts none |
| `bmad-agent-dev`, `bmad-agent-architect` | a sentence that starts with "Only when", so a skill they invoke does not load the file twice | through the skill they invoke |
| `bmad-review` | a `review_guidance` entry limited to code; that field, unlike `persistent_facts`, is given to every lens | every lens, which must ignore it for documents |

Limits: the four `thorough` lenses of `bmad-build` and `bmad-code-review` receive a fixed prompt without these standards; the session applies them when it triages. Their `blind-hunter` lens, and the adversarial lens of `bmad-review`, demand a minimum number of findings, while the standards accept "no problem found". Review each finding on its evidence. Reject unsupported claims. Keep suggestions only when they identify a concrete improvement. If the evidence supports fewer findings than requested, report the shortfall. This table comes from reading the installed steps and rendering them; no delivery workflow was run to confirm it. `karpathy-guidelines` stays unchanged and asks to stop when something is unclear, while the standards suspend only the decision concerned and continue the rest. AGENTS.md settles this point, and the one on single-use abstractions, in favor of the standards; `tools/test_agents_skill_priority.py` checks the sentence and that the two texts still disagree.

Measured on 2026-12-27 on the first version of the skill, before an external review corrected its wording, with `claude-opus-5-6`, read-only, two isolated sessions per case with and without the skill, 28 in all: no gain in detection. Both sides found the seeded boundary defect, refused to merge `canCancel` with `isUpcoming`, raised no false objection on the correct diff and found the existing rollback test. The skill loaded for a code review and not for a text rewrite. Two trials per case cannot show a small effect in either direction. The grading was not fully blind: five answers named the skill, and the grader had written it.

`tools/test_bmad_engineering_standards.py` checks the folder and the merged configuration, including skills that must receive nothing.

## Deep-recon runs

`bmad-deep-recon` reads a repository through Git at one commit (`git ls-tree` and `git grep` at that commit), never the working tree, so untracked files such as `.neon`, `infra/demo/.env`, `reports/` and `.venv-docs/` are invisible to it; only committed content can be read. Its exclusions are paths written into each run's `brief.md`, and the defaults are the output folder, `_bmad/`, the research folder and the folders of plans. The `bmad-deep-recon` override adds the paths below to every run, and the plan gate shows the brief before any research starts, so check it there:

- demo and synthetic data: `apps/api/src/main/resources/db/demo/`, `docs/design/synthetic-data.json`, `docs/design/synthetic-data.md`, `docs/design/document-content-samples.md`, `design/received/`;
- live environment values: `docs/operations/`, `docs/test-artifacts/`;
- credential-shaped names, none tracked today: `.env*`, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `*dump*`, `*.log`, `*.bak`, and, since UD-158, certificates, keystores, SSH and key-ring files and archives or compressed dumps: `*.crt`, `*.cer`, `*.jks`, `*.keystore`, `id_rsa*`, `id_ed25519*`, `*.gpg`, `*.kdbx`, `*.zip`, `*.tar.gz`, `*.sql.gz`;
- cost, not secrecy: `.claude/`, `docs/design/`, `design/`, `docs/architecture-views/`.

The `tools/` test fixtures stay searchable because their credentials are invented. `core.tooling.ignore` does not apply: it filters tool identifiers, not paths. A run needs a bounded ask; "document the whole project" is refused. `tools/test_bmad_design_context.py` lets `bmad-deep-recon` carry this list alone (`LEAN_OVERRIDES`), without the design reference and the gate.

## Standalone build outputs

With the ticket tree deferred (D-87), a `bmad-build` run without a ticket writes its plan to `plan-<slug>.md` in `core.output_folder` and, when the user splits a goal, appends the deferred goal to a `deferred-work.md` in that folder (observed by rendering the skill on 2026-12-07 with each folder). `core.output_folder` is therefore `{project-root}/docs/implementation-artifacts`, where Étaye keeps its implementation records, instead of the `docs` root. The `bmad-build` and `bmad-build-auto` overrides tell the agent to record deferred goals in the deferred-work register instead; the effect of that instruction on a real run is To verify. Other skills that write under the output folder, such as `bmad-deep-recon`, write there too.

## Effective configuration

`_bmad/custom/config.toml` pins the project name (Étaye) and the output folder; `_bmad/config.toml` holds the setup answers (`design_system`, `repo_topology`). BMAD 7 no longer reads `user_name`, `communication_language`, `document_output_language` or the planning, implementation and knowledge folders, and the v6 cleanup removed them: the French conversation and English documents rules live in AGENTS.md, and the folders are the ones it names. Personal customization belongs in ignored `*.user.toml`/settings.local.json, never in shared rules.

Resolve before every workflow:

```bash
uv run --no-cache _bmad/scripts/resolve_config.py --project-root "$PWD" --key core
uv run --no-cache _bmad/scripts/resolve_config.py --project-root "$PWD" --key modules.method
uv run --no-cache _bmad/scripts/resolve_customization.py --skill .claude/skills/bmad-build --project-root "$PWD" --key workflow
uv run --no-cache _bmad/scripts/resolve_config.py --project-root "$PWD" --check
```

The third command is an example for the actual local workflow selected; use its exact directory. Resolution merges generated team/personal config then custom team/personal overrides. Read returned values, expand `{project-root}` once, never double-prefix. `etaye.test_artifacts` (in the development gate file) is project metadata, not a claim that the optional TEA module is installed; test strategy is authored under docs/test-artifacts. TEA is not installed.

## Verified discovery and versions — 2026-11-02

Historical inventory of the 6.12.4 install; the BMAD 7.2.1 inventory follows this section.

Installed local CLI versions observed: Codex0.166.0, Claude Code2.1.316, uv0.12.24, Node22.23.2, Python3.14.8. These are tooling observations, not the chosen future application runtime. BMAD official prerequisites are Node20.12+/Python3.10+ plus uv.

- Filesystem comparison: `.agents/skills` and `.claude/skills` resolve to the same directory;29 BMAD skills plus Unslop.
- **Codex native discovery verified:** local app-server initialized, `skills/list` called with project cwd and forceReload; returned all30 project skills, enabled, zero discovery errors. No model inference request used.
- **Claude native discovery verified:** SDK initialization in this project returned all29 named BMAD commands and Unslop. Initialization only, no user/model request. Global command inventory was not copied into the repository.
- Import syntax/path and local shared-source link checked. A fresh interactive session must load current instructions; no claim that a previous session automatically reread changed policy. Use the tool's current context/memory inspection to confirm loaded files when resuming.

In the 6.12.4 install the available local planning names included bmad-product-brief, bmad-prd, bmad-ux, bmad-architecture, bmad-create-epics-and-stories, bmad-review, bmad-project-context and bmad-sprint-planning. Read their exact SKILL.md/references; discovery names are not permission to execute bmad-build or bmad-build-auto. Those installed delivery skills remain unused in this phase.

## Verified discovery and versions — 2026-12-07 (BMAD 7.2.1)

Filesystem observation: `.claude/skills` holds 28 skill folders, the 24 BMAD skills of Core Tools and Method, their two module records (`bmod-core-tools`, `bmod-method`), `karpathy-guidelines` and `unslop`; `.agents/skills` still resolves to the same directory. `setup.py --status` reports the installation current with no problem, no duplicate and no pending question, and `resolve_config.py --check` and `resolve_customization.py --check` pass. Native discovery by Claude Code and Codex was not rerun for v7. The ten v6 skills retired in 7.2.1 (`bmad-help`, `bmad-ux`, `bmad-architecture`, `bmad-create-epics-and-stories`, `bmad-sprint-planning`, `bmad-correct-course`, `bmad-spec`, `bmad-prfaq`, `bmad-product-brief`, `bmad-prd`) were removed; `bmad`, Sofia (`bmad-agent-po`), Winston, Sally, John and Mary replace them, and the ticket tree stays deferred (D-87). `tools/lint_spine.py` replaces the spine linter of the retired architecture skill.

## Checks and external export

```bash
python3 tools/validate_docs.py
uvx openapi-spec-validator docs/contracts/openapi.yaml
uv run --no-cache tools/lint_spine.py --workspace docs/planning-artifacts/architecture
python3 tools/export_claude_chat_kit.py --output /path/outside/repository/Etaye-Figma-Claude
```

These documentary commands were run; results are recorded in review-report.md. `uvx` resolves a validation tool in its isolated cache, not app dependencies. The chat kit is a derived distribution outside Git, as requested; source documents remain authoritative. See [Resume kit export](#resume-kit-export) for the current versioned-folder contents; do not use an older parent-level inventory. Do not put tokens into exports.

## Windows checkout integrity

Resolved later on 2026-11-18: Aymen created the exact relative link using Python `os.symlink('../.claude/skills', '.agents/skills', target_is_directory=True)` in an administrator PowerShell. Its target and resolved source were verified, and the documentary validator passed on Windows. PowerShell 5.1 resolves the earlier New-Item relative target against the current working directory; use the Python form to preserve the Git link bytes. The failed repair below is historical.

Original Figma SVG exports are byte-exact provenance inputs. `.gitattributes` marks `docs/design/figma/assets/*.svg` as `-text`; do not change manifest hashes to accept checkout conversion. On 2026-11-18, all eight restored working files matched both their Git blobs and the manifest SHA-256 values. The local checkout uses `core.autocrlf=input`.

Git must materialize `.agents/skills` as the existing symbolic link to `../.claude/skills`, rather than an ordinary text file. Set `git config --local core.symlinks true` when Windows grants symbolic-link creation. This session received WinError 1314 even outside the sandbox; the exact repair was requested from Aymen in an administrator PowerShell. The validator retains its real resolved-link check.

Portable kit manifests use POSIX member names on every operating system. Destination guards resolve both sides before comparison, including Windows 8.3 TEMP aliases. HTML audits explicitly decode UTF-8 so invalid input fails before any browser starts. These are design-tooling checks, without application execution.

GitHub CLI was found at `C:/Program Files/GitHub CLI/gh.exe`. Authentication, repository ADMIN permission and a dry-run push succeeded outside the restricted sandbox on 2026-11-18. The connector's earlier 403 does not describe CLI permissions; no replacement credential was needed. Machine-specific `.codex/config.toml`, extracted `winfig/` workspace and the backup under `.cache/figma-closure-backup/` stay local.

## Access troubleshooting

GitHub CLI authenticated as Aymenchaghoub and repository created private, without changing global identity. Local commits use the GitHub noreply address. Aymen subsequently explicitly authorized public visibility and initial free repository security/CI setup. If an operation fails, distinguish auth from network and inspect current connection before requesting a new credential.

Figma MCP login succeeded but Starter/View read quota was exhausted. Authorized local REST token then verified file/comments/versions/export access. Token stays outside repo; no token value in logs. `tools/inspect_figma.py --token-file /secure/local/file` is read-only; inspect target file/version and permissions before refreshing evidence. Full variable collections require an unsupported Starter REST capability; node properties/alias IDs were captured. Codex now owns continuation here. Aymen reauthenticated the connector on 2026-11-03, but the Starter/View quota is still exhausted; he selected the local editable-layer import and will run its first batch later on Windows. See design/figma-local-import/README.md for native verification limits. Do not ask for paid AI or deployment credentials to write designs.

If skills are missing, launch in repository root, verify symlink/actual SKILL.md names/frontmatter, resolve configuration and reload native discovery. Select project path when personal plugins have the same name. Do not repair by mixing versions. If uv is absent, install via official uv instructions before running workflow scripts. A usage-limit interruption is not evidence of completed review; resume from saved files and label limits.

## Authorized documentation CI and code scanning

Aymen explicitly requested the initial CI and first PR after planning. `.github/workflows/documentation.yml` validates this package, runs Ruff on tools/ and design/corrections and runs a checksum-pinned Gitleaks CLI against committed history. Actions are pinned to full commit SHAs, the ordinary job has contents:read and no repository secrets; CodeQL alone has security-events:write. Dependencies are hash-locked in tools/requirements.txt, derived from tools/requirements.in. Dependabot watches Python tooling and action pins.

`.github/workflows/codeql.yml` runs full-stack CodeQL static analysis with the `security-and-quality` ruleset across three distinct matrices:
- **Java 25 (API):** Analyzes `apps/api` with Java security and quality queries (240 rules), built via Temurin 25 (`./mvnw -B -ntp clean test-compile -DskipTests`) under `.github/codeql-api-config.yml`.
- **TypeScript / React (Web):** Analyzes `apps/web` with JavaScript/TypeScript security and quality queries (201 rules) under `.github/codeql-web-config.yml`, excluding build output (`dist/`) and node modules.
- **Python (Tooling):** Analyzes `tools/` and `design/corrections` with Python security and quality queries (172 rules) under `.github/codeql-config.yml`.

This multi-language CodeQL configuration provides native GitHub Code Scanning without external token dependencies, anticipating SonarQube Cloud quality analysis deferred to Increment 4 (D-29, UD-49).

Verified local equivalents (CI execution has its own actual run evidence): create `.venv-docs` with `uv venv --python 3.14 .venv-docs`, then `uv pip sync --python .venv-docs/bin/python --require-hashes tools/requirements.txt`. Run `.venv-docs/bin/ruff check --select E9,F tools design/corrections`, `.venv-docs/bin/python tools/validate_docs.py --report reports/document-validation.json`, `.venv-docs/bin/python -m openapi_spec_validator docs/contracts/openapi.yaml`, the installed lint_spine.py with output under reports/, `tools/check_doc_workflow.py`, `git diff --check` and `bash tools/run_secret_scan.sh` after commits exist. Gitleaks scan failure must block the PR; redact report contents and do not silently suppress findings.

## Resume kit export

Canonical recovery instructions: [session recovery](design/session-recovery.md); copy-ready [short prompt](design/continuation-prompt.md). The exporter only bundles named documentation sources; it does not recover or include the latest corrected Claude mockups. Do not confuse its ZIP with a current design-source backup.

Verified command for local regeneration:

```bash
python3 tools/export_claude_chat_kit.py --output ~/Desktop/Etaye-Claude-Reprise
```

The output is now a **new versioned child folder** on every run; use the returned path, rather than older files at the parent level. Existing user files, older kits and newer external trackers are untouched and never automatically included. Writing/verification uses a hidden .etaye-resume-incomplete-* staging folder, renamed to a deliverable etaye-resume-* folder only after verification. On failure the exporter removes only its new staging folder; if cleanup is prevented, the remaining folder stays visibly marked incomplete and must not be sent. The kit contains attachments 00–08, START-HERE.txt, PROMPT-TO-PASTE.txt, manifest.json, the ZIP and SHA256SUMS. Attach that ZIP in the existing chat and paste the prompt; attach 00–08 separately only if ZIP reading is unavailable.

The manifest records UTC generation time, source HEAD commit, dirty-worktree flag, input-file hashes and every payload file's byte count/hash. A dirty flag means files may differ from that commit; use source hashes to identify the actual inputs, and export from a clean committed revision for delivery. The ZIP contains exactly the payload plus the identical manifest. SHA256SUMS hashes the external manifest and ZIP; those three integrity files are excluded from payload hashes to avoid circular self-hashing. The exporter reopens/checks every delivered payload and ZIP entry, rejects known credential patterns and refuses repository-internal destinations (including resolved symlinks). Only allowlisted text sources are read; no local token or arbitrary folder is ingested. Pattern scans do not prove detection of every possible secret; the existing history scan remains a separate check.

Run preservation/tamper/destination/credential-pattern regression checks with `python3 -m unittest discover -s tools -p 'test_*.py'`. These test the documentation exporter, not the application. No generated kit, ZIP or duplicate specification belongs in Git.

## Guard rails

These mistakes are refused by the same rules, in [`tools/guard.py`](../tools/guard.py) and [`.githooks/`](../.githooks):

| Refused | On this machine | In the pull request |
| --- | --- | --- |
| A commit, merge, cherry-pick or reset that puts local work on `main` | Git hook `reference-transaction`, also with `--no-verify`; Claude Code refuses to edit code while on `main` | GitHub ruleset |
| Production code of a story that has no entry in the [story registry](planning-artifacts/development-gate.toml) | Git hook `pre-commit` and Claude Code hook | `Planning package checks` |
| Production code on a `feat/` branch whose story is already merged: its entry on the base branch has `pr` and `merged` | Git hook `pre-commit` and Claude Code hook, against `origin/main` | `Planning package checks` |
| Application code in the pull request that grants its own authorization, by a story entry or a mandate | not checked | `Planning package checks`: the authorization is merged first, alone |
| A change to a migration that `origin/main` already holds | Git hook `pre-commit` and Claude Code hook | `Planning package checks` |

The story comes from the branch, and from the title of a pull request. `feat/` must name one. Another branch than `fix/` cannot add a production file without naming an open one. Every other production change without an open story, on `fix/` or any other branch, only gets a warning, in the three places. A merged story is not open: correct it on `fix/<slug>`.

Claude Code reads its hooks from `.claude/settings.json`. Git hooks need one command, once per clone. Every worktree of the clone then refuses local work on `main`; the other rules apply in the worktrees whose branch holds `tools/guard.py`:

```bash
git config core.hooksPath "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/.githooks"
```

To remove them: `git config --unset core.hooksPath`. Git ignores a hook directory that has disappeared, without an error: `python3 tools/project_state.py` warns in that case, for example when the principal checkout is on an old commit.

What the rules do not see:

- A file written through a shell command, until it is committed. `--no-verify` then skips `pre-commit`, so the pull request check decides.
- Whether a change really belongs to the story its branch names, or only corrects delivered behavior. A new feature on a `fix/` branch, or in the existing files of another branch, is only a warning.
- A story whose merge is not recorded yet: it stays open until `pr` and `merged` are on the base branch. A story delivered in several pull requests is recorded with the last one.
- The title of the pull request, on this machine. There `origin/main` is also only as recent as the last fetch.
- Code outside `apps/api/src/main` and `apps/web/src`, such as `infra/`, `tools/`, workflows and dependency files.
- Whether Aymen granted a new authorization. A pull request that only records one passes with a warning, so the review of that line stays human.
