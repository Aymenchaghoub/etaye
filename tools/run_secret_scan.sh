#!/usr/bin/env bash
set -euo pipefail

# Verify the upstream release before executing the scanner; no licensed action or API key.
scanner_version=8.30.1
scanner_sha256=551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb
scanner_temp=$(mktemp -d)
trap 'rm -rf "$scanner_temp"' EXIT
scanner_archive="$scanner_temp/gitleaks.tar.gz"
curl --fail --silent --show-error --location \
  "https://github.com/gitleaks/gitleaks/releases/download/v${scanner_version}/gitleaks_${scanner_version}_linux_x64.tar.gz" \
  --output "$scanner_archive"
printf '%s  %s\n' "$scanner_sha256" "$scanner_archive" | sha256sum --check --status
tar -xzf "$scanner_archive" --directory "$scanner_temp" gitleaks
mkdir -p reports
"$scanner_temp/gitleaks" git --log-opts="--all" --redact=100 \
  --report-format json --report-path reports/gitleaks.json --no-banner .

# Guard-rail self-test (story 11.6): the scanner must detect a leaked token with this very configuration. The fixture is synthetic, built
# at run time outside the repository and never committed, so the scan above cannot flag it. Only the dedicated exit code 99 together with a
# non-empty report counts as a detection: a broken flag, an unreadable configuration or a crash also end non-zero and must fail the check.
fixture_dir=$(mktemp -d)
trap 'rm -rf "$scanner_temp" "$fixture_dir"' EXIT
mkdir "$fixture_dir/leak"
printf 'github_token = "ghp_%s"\n' "$(printf 'Ab1Cd2Ef3Gh4%.0s' 1 2 3)" > "$fixture_dir/leak/synthetic-leak.txt"
self_test_status=0
"$scanner_temp/gitleaks" dir --config .gitleaks.toml --no-banner --redact=100 --exit-code 99 \
  --report-format json --report-path "$fixture_dir/report.json" "$fixture_dir/leak" > /dev/null 2>&1 || self_test_status=$?
if [[ "$self_test_status" -ne 99 ]] || ! python3 -c 'import json, sys; sys.exit(0 if json.load(open(sys.argv[1])) else 1)' "$fixture_dir/report.json" 2> /dev/null; then
  echo "FAIL secret detection: the scanner did not flag a synthetic leaked token (exit $self_test_status); the detection guard rail is broken" >&2
  exit 1
fi
echo "PASS secret detection: the scanner flags a synthetic leaked token with the repository configuration"
