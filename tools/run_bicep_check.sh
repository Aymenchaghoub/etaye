#!/usr/bin/env bash
set -euo pipefail

# Build every Bicep template and parameter file offline, with a pinned and verified Bicep release. No Azure
# credential and no network call to Azure: this proves the templates and the per-environment parameter files are
# well-formed, not that a deployment would succeed (the read-only what-if of the runbook proves that).
#
# The prod parameter file must be REFUSED: the templates only allow the `staging` environment until the activation
# story changes them (ADR-016, story 11.1). A prod file that builds would mean the dormant skeleton became
# deployable by accident.
bicep_version=0.49.2
bicep_sha256=0ab9de90c2493f206f8281bae74f9ee2d5ed3605548dab1adf41fef185e1f7c5
bicep_temp=$(mktemp -d)
trap 'rm -rf "$bicep_temp"' EXIT
bicep_bin="$bicep_temp/bicep"
curl --fail --silent --show-error --location \
  "https://github.com/Azure/bicep/releases/download/v${bicep_version}/bicep-linux-x64" \
  --output "$bicep_bin"
printf '%s  %s\n' "$bicep_sha256" "$bicep_bin" | sha256sum --check --status
chmod +x "$bicep_bin"

infra_dir=infra/azure
build_dir="$bicep_temp/out"
mkdir -p "$build_dir"

shopt -s nullglob
templates=("$infra_dir"/*.bicep)
if [ "${#templates[@]}" -eq 0 ]; then
  echo "No Bicep template found under $infra_dir." >&2
  exit 1
fi
for template in "${templates[@]}"; do
  echo "lint+build: $template"
  "$bicep_bin" lint "$template"
  "$bicep_bin" build "$template" --outfile "$build_dir/$(basename "$template" .bicep).json"
done

# A parameter file this script does not know would be neither built nor checked for parity.
for param_file in "$infra_dir"/*.bicepparam; do
  case "$(basename "$param_file")" in
    staging.bicepparam | prod.bicepparam) ;;
    *)
      echo "Unexpected parameter file $param_file: add it to tools/run_bicep_check.sh and the parity test." >&2
      exit 1
      ;;
  esac
done

echo "build-params: $infra_dir/staging.bicepparam (must succeed)"
"$bicep_bin" build-params "$infra_dir/staging.bicepparam" --outfile "$build_dir/staging.parameters.json"

echo "build-params: $infra_dir/prod.bicepparam (must be refused)"
if prod_output=$("$bicep_bin" build-params "$infra_dir/prod.bicepparam" --outfile "$build_dir/prod.parameters.json" 2>&1); then
  echo "The prod parameter file built: the dormant production skeleton became deployable." >&2
  exit 1
fi
if ! grep -q 'BCP033' <<<"$prod_output"; then
  echo "The prod parameter file failed for a reason other than the allowed-value guard:" >&2
  echo "$prod_output" >&2
  exit 1
fi
echo "Bicep check passed."
