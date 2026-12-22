#!/usr/bin/env python3
"""Decide which verification jobs a change needs, failing closed.

Every path of a change is classified once, here, instead of in hand-kept lists inside each workflow:

* a path that a verification consumes names the scopes it affects;
* a path known not to be consumed by any verification is ignored (documentation, planning, agent tooling);
* every other path is unknown and triggers every scope, so a new input can only cause extra verification,
  never a skipped one.

A required check must still start on every pull request, so the workflows always run their job and use this
decision to skip only the heavy steps.
"""
import argparse
import json
import os
import re
import subprocess
import sys
from pathlib import Path, PurePosixPath

# `delivery` is not a verification: it names the changes that must reach staging (story 11.3). A path that builds or
# publishes an image, or changes how a release is staged, carries it explicitly; an unknown path carries it too, since
# an extra release is harmless and a missed one is not.
SCOPES = ("api", "web", "package", "pnpm", "sonar-api", "sonar-web", "sonar-tooling", "delivery")
ALL = frozenset(SCOPES)
# Everything a verification consumes: the classifier and its tests change the decisions, not the images.
VERIFICATION = ALL - {"delivery"}
NONE = frozenset()

_WEB_TOKEN_INPUTS = (
    "design/tokens/adr-014.json",
    "design/received/2026-11-03/design-system/tokens.json",
    "design/received/2026-11-03/export/etaye-design-system/tokens/tokens.css",
    "design/received/2026-11-03/export/etaye-design-system/fonts/**",
    "design/received/2026-11-03/licenses/*-OFL.txt",
    "design/received/2026-11-03/licenses/Lucide-LICENSE.txt",
    "design/received/2026-11-03/icons.css",
    "design/offline-reference/site/logos/**",
    "docs/contracts/openapi.yaml",
    "docs/references/hey-api-license.md",
    "tools/fixtures/etaye-tokens.golden.css",
)

# Ordered, first match wins. The pattern syntax is Git-like: `*` stays inside a path segment, `**` crosses
# segments. Keep a more specific rule before the broader one it refines.
RULES = (
    # The classifier and its tests drive every decision.
    ("tools/ci_scope.py", VERIFICATION),
    ("tools/test_ci_scope.py", VERIFICATION),
    # Workflow files verify themselves.
    (".github/workflows/api.yml", frozenset({"api"})),
    (".github/workflows/web.yml", frozenset({"web"})),
    (".github/workflows/package.yml", frozenset({"package"})),
    (".github/workflows/release.yml", frozenset({"package", "delivery"})),
    (".github/workflows/deliver-staging.yml", frozenset({"package", "delivery"})),
    (".github/workflows/dependency-review.yml", frozenset({"pnpm"})),
    (".github/workflows/sonarqube.yml", frozenset({"sonar-api", "sonar-web", "sonar-tooling"})),
    # SonarQube project configuration files outside the application runtime.
    ("apps/web/sonar-project.properties", frozenset({"sonar-web"})),
    ("tools/pyproject.toml", frozenset({"sonar-tooling"})),
    ("tools/sonar-requirements.in", frozenset({"sonar-tooling"})),
    ("tools/sonar-requirements.txt", frozenset({"sonar-tooling"})),
    ("tools/requirements.in", frozenset({"sonar-tooling"})),
    ("tools/requirements.txt", frozenset({"sonar-tooling"})),
    # Evidence validators run by the verification jobs.
    ("tools/install_corepack.sh", frozenset({"web", "package", "pnpm", "sonar-web", "delivery"})),
    ("tools/build_demo_package.sh", frozenset({"package", "delivery"})),
    ("tools/test_build_demo_package.py", frozenset({"package", "sonar-tooling"})),
    ("tools/run_package_smoke.sh", frozenset({"package", "delivery"})),
    ("tools/run_cloud_proxy_checks.sh", frozenset({"package", "delivery"})),
    ("tools/configure_cloud_edge.sh", frozenset({"package", "delivery"})),
    ("tools/run_image_scan.sh", frozenset({"package", "delivery"})),
    ("tools/install_trivy.sh", frozenset({"package", "delivery"})),
    ("tools/archive_upstream_base.sh", frozenset({"package", "delivery"})),
    ("tools/prepare_release_candidate.sh", frozenset({"package", "delivery"})),
    ("tools/release_artifacts.py", frozenset({"package", "sonar-tooling", "delivery"})),
    ("tools/assert_test_reports.py", frozenset({"api", "web", "package", "sonar-tooling", "delivery"})),
    ("tools/test_assert_test_reports.py", frozenset({"api", "web", "package", "sonar-tooling"})),
    ("tools/check_quality_debt.py", frozenset({"api", "web", "sonar-tooling"})),
    ("tools/test_check_quality_debt.py", frozenset({"api", "web", "sonar-tooling"})),
    ("tools/assert_coverage_reports.py", frozenset({"api", "web", "sonar-api", "sonar-web", "sonar-tooling"})),
    ("tools/test_assert_coverage_reports.py", frozenset({"api", "web", "sonar-api", "sonar-web", "sonar-tooling"})),
    ("tools/assert_changed_line_coverage.py", frozenset({"api", "web", "sonar-api", "sonar-web", "sonar-tooling"})),
    ("tools/test_assert_changed_line_coverage.py", frozenset({"api", "web", "sonar-api", "sonar-web", "sonar-tooling"})),
    ("tools/assert_isolation_matrix.py", frozenset({"api", "sonar-tooling"})),
    ("tools/test_assert_isolation_matrix.py", frozenset({"api", "sonar-tooling"})),
    ("tools/generate_web_tokens.py", frozenset({"web", "package", "sonar-tooling", "delivery"})),
    ("tools/test_generate_web_tokens.py", frozenset({"web", "package", "sonar-tooling"})),
    # How a release is published and staged: a change to it must be exercised by a real delivery.
    ("tools/promote_release.py", frozenset({"sonar-tooling", "delivery"})),
    ("tools/stage_azure_demo.sh", frozenset({"delivery"})),
    ("tools/verify_published_demo.sh", frozenset({"delivery"})),
    ("tools/verify_demo_migration_receipt.sh", frozenset({"delivery"})),
    ("tools/deliver_staging.sh", frozenset({"delivery"})),
    ("tools/migrate_lib.sh", frozenset({"delivery"})),
    ("tools/smoke_staging.sh", frozenset({"delivery"})),
    ("tools/smoke_authenticated.py", frozenset({"sonar-tooling", "delivery"})),
    ("tools/staging_ingress.py", frozenset({"sonar-tooling", "delivery"})),
    # The manual database verification and Option 2 workflow are not part of the push delivery chain: verified by policy tests.
    (".github/workflows/verify-staging-database.yml", frozenset({"sonar-tooling"})),
    (".github/workflows/stage-staging-non-additive.yml", frozenset({"sonar-tooling"})),
    ("tools/verify_staging_database.sh", frozenset({"sonar-tooling"})),
    ("tools/stage_non_additive.sh", frozenset({"sonar-tooling"})),
    ("tools/staging_delivery_lock.sh", frozenset({"sonar-tooling"})),
    ("tools/check_expand_only.py", frozenset({"sonar-tooling", "delivery"})),
    ("tools/db_connection.py", frozenset({"sonar-tooling", "delivery"})),
    ("tools/redact_diagnostic.py", frozenset({"sonar-tooling", "delivery"})),
    # The local rehearsals of the staging migrations are run by hand, not by the chain.
    ("tools/rehearse_staging_migration.sh", VERIFICATION),
    ("tools/rehearse_non_additive_option2.sh", VERIFICATION),
    # Remaining first-party Python tooling and design correction scripts analyzed by SonarQube Tooling.
    ("tools/**/*.py", frozenset({"sonar-tooling"})),
    ("design/corrections/**/*.py", frozenset({"sonar-tooling"})),
    # The manifest is read by the API matrix test and by a Web unit suite.
    ("apps/api/src/test/resources/isolation/matrix-cases.json", frozenset({"api", "web", "sonar-api", "sonar-web"})),
    # Applications. The delivery package builds both from source.
    # Tests are skipped when the delivery package builds the API (-Dmaven.test.skip=true).
    ("apps/api/src/test/**", frozenset({"api", "sonar-api"})),
    ("apps/api/**", frozenset({"api", "package", "sonar-api", "delivery"})),
    ("apps/web/package.json", frozenset({"web", "package", "pnpm", "sonar-web", "delivery"})),
    ("apps/web/**", frozenset({"web", "package", "sonar-web", "delivery"})),
    ("apps/*/package.json", frozenset({"web", "package", "pnpm", "sonar-web", "delivery"})),
    ("packages/*/package.json", frozenset({"web", "package", "pnpm", "sonar-web", "delivery"})),
    # Workspace manifests and TypeScript base configuration.
    ("package.json", frozenset({"web", "package", "pnpm", "sonar-web", "delivery"})),
    ("pnpm-workspace.yaml", frozenset({"web", "package", "pnpm", "sonar-web", "delivery"})),
    ("pnpm-lock.yaml", frozenset({"web", "package", "pnpm", "sonar-web", "delivery"})),
    ("tsconfig.json", frozenset({"web", "package", "sonar-web", "delivery"})),
    ("tsconfig.base.json", frozenset({"web", "package", "sonar-web", "delivery"})),
    # Design and contract inputs that the Web build and its tests read.
    *((path, frozenset({"web", "package", "sonar-web", "delivery"})) for path in _WEB_TOKEN_INPUTS),
    # Delivery package.
    # Cloud ingress changes cross the Web and API boundary and use all three release quality gates.
    ("infra/azure/cloud*.conf", frozenset({"package", "sonar-api", "sonar-web", "sonar-tooling", "delivery"})),
    # The local development stack (Compose and its Postgres) is not part of any image that reaches staging.
    ("infra/local/**", frozenset({"package"})),
    # The secret-name manifest is read by documentation checks only; no image or deployment reads it.
    ("infra/azure/secrets-manifest.json", NONE),
    ("infra/**", frozenset({"package", "delivery"})),
    (".dockerignore", frozenset({"package", "delivery"})),
    # Line-ending and diff attributes change how every other file is checked out.
    (".gitattributes", ALL),
    # Known not to be consumed by any API, Web, package, pnpm or SonarQube verification.
    (".github/**", NONE),
    ("docs/**", NONE),
    ("design/**", NONE),
    ("tools/**", NONE),
    ("_bmad/**", NONE),
    (".claude/**", NONE),
    (".githooks/**", NONE),
    ("skills-lock.json", NONE),
    (".agents/**", NONE),
    (".codex/**", NONE),
    ("reports/**", NONE),
    (".coderabbit.yaml", NONE),
    (".pr_agent.toml", NONE),
    (".gitleaks.toml", NONE),
    (".gitignore", NONE),
    ("*.md", NONE),
    ("LICENSE*", NONE),
)


def compile_glob(pattern):
    parts = []
    index = 0
    while index < len(pattern):
        if pattern.startswith("**/", index):
            parts.append("(?:.*/)?")  # as in Git, `**/` also matches zero directories
            index += 3
        elif pattern.startswith("**", index):
            parts.append(".*")
            index += 2
        elif pattern[index] == "*":
            parts.append("[^/]*")
            index += 1
        elif pattern[index] == "?":
            parts.append("[^/]")
            index += 1
        else:
            parts.append(re.escape(pattern[index]))
            index += 1
    return re.compile("".join(parts))


_COMPILED = tuple((compile_glob(pattern), pattern, scopes) for pattern, scopes in RULES)


def classify_path(path):
    """Return (scopes, rule). A path no rule names is unknown and affects every scope."""
    normalized = PurePosixPath(path).as_posix()
    for regex, pattern, scopes in _COMPILED:
        if regex.fullmatch(normalized):
            return scopes, pattern
    return ALL, None


def decide(paths):
    """Map each scope to (relevant, triggering paths with their rule). An empty change is not trusted."""
    if not paths:
        return {scope: (True, [("(no changed path was listed)", None)]) for scope in SCOPES}
    decision = {scope: (False, []) for scope in SCOPES}
    for path in paths:
        scopes, rule = classify_path(path)
        for scope in scopes:
            decision[scope][1].append((path, rule))
    return {scope: (bool(triggers), triggers) for scope, (_, triggers) in decision.items()}


def changed_paths(base, head, runner=subprocess.run):
    """Names of added, modified and deleted files; a rename counts as a deletion plus an addition."""
    result = runner(
        ["git", "diff", "--name-only", "--no-renames", "-z", "--end-of-options", base, head],
        capture_output=True, check=False, timeout=10,
    )
    if result.returncode != 0:
        raise RuntimeError(f"git diff {base} {head} exited with {result.returncode}")
    return [name.decode("utf-8", "surrogateescape") for name in result.stdout.split(b"\0") if name]


def event_base(event, explicit, event_path):
    """The revision a change is compared with. A pull request merge commit and a squash commit on main both have the
    base tip as first parent, but a push may carry several commits: its payload names the revision before it. When that
    revision is unavailable (missing in the payload or not found locally), everything is verified."""
    if explicit:
        return explicit
    if event == "push" and event_path:
        try:
            before = json.loads(Path(event_path).read_text(encoding="utf-8")).get("before")
        except (OSError, ValueError, AttributeError):
            return None
        return before if isinstance(before, str) and re.fullmatch(r"[0-9a-f]{40}", before) else None
    return "HEAD^1"


def run(scope, event, base, head, runner=subprocess.run):
    """Return (relevant, reason) for one scope."""
    if scope not in SCOPES:
        raise ValueError(f"unknown scope {scope!r}; expected one of {', '.join(SCOPES)}")
    if event not in ("pull_request", "push"):
        return True, f"{event or 'unknown event'}: a manual or scheduled run verifies everything"
    if base is None:
        return True, "push base revision unavailable; verifying everything"
    try:
        paths = changed_paths(base, head, runner)
    except (RuntimeError, OSError, subprocess.TimeoutExpired) as exc:
        return True, f"change list unavailable ({exc}); verifying everything"
    relevant, triggers = decide(paths)[scope]
    if not relevant:
        return False, f"{len(paths)} changed path(s), none consumed by the {scope} verification"
    # Git paths may contain control characters. Keep runner diagnostics on one line.
    shown = ", ".join(repr(path) if rule else f"{path!r} (unclassified)" for path, rule in triggers[:5])
    more = f" and {len(triggers) - 5} more" if len(triggers) > 5 else ""
    return True, f"{shown}{more}"


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scope", required=True, choices=SCOPES)
    parser.add_argument("--event", default="")
    parser.add_argument("--base", default=None, help="default: HEAD^1, or the `before` revision of a push event")
    parser.add_argument("--head", default="HEAD")
    parser.add_argument("--github-output", type=Path, help="append relevant=<bool> to the caller-supplied runner output file")
    args = parser.parse_args(argv)
    base = event_base(args.event, args.base, os.environ.get("GITHUB_EVENT_PATH"))
    relevant, reason = run(args.scope, args.event, base, args.head)
    print(f"{args.scope} verification needed: {str(relevant).lower()} ({reason})")
    if args.github_output:
        if ".." in args.github_output.parts:
            raise ValueError("github-output path must not contain '..' segments")
        output_path = args.github_output.resolve()
        if args.github_output.is_symlink():
            raise ValueError("github-output path must not be a symlink")
        with output_path.open("a", encoding="utf-8") as output:
            output.write(f"relevant={str(relevant).lower()}\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
