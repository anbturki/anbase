#!/usr/bin/env bash
#
# Lets .github/workflows/publish.yml publish packages to npm without a token.
# Run it once per new package, after that package's first manual publish.
#
#   scripts/trust-publisher.sh            every package
#   scripts/trust-publisher.sh resource   one package
#
# npm asks for two-factor approval in the browser; choose to skip it for the
# next five minutes so the rest of the loop runs through.
set -euo pipefail

root_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
names=("$@")
if [ "${#names[@]}" -eq 0 ]; then
  for dir in "${root_dir}"/packages/*/; do
    names+=("$(basename "${dir}")")
  done
fi

# `npm trust` needs npm 11.15, and the repo's devEngines admits only bun.
cd "$(mktemp -d)"
failed=()
for name in "${names[@]}"; do
  echo "@anbase/${name}"
  npx --yes npm@^11.15.0 trust github "@anbase/${name}" \
    --repo anbturki/anbase --file publish.yml --env npm --allow-publish --yes \
    --registry=https://registry.npmjs.org/ \
    --@anbase:registry=https://registry.npmjs.org/ || failed+=("${name}")
done

if [ "${#failed[@]}" -gt 0 ]; then
  echo "not set: ${failed[*]}" >&2
  exit 1
fi
