#!/usr/bin/env bash
#
# Builds and publishes one @anbase/* package. Targets the public npm registry
# unless --registry or ANBASE_REGISTRY_URL names another one.
#
#   scripts/publish.sh packages/auth
#   scripts/publish.sh auth --registry=http://127.0.0.1:4873
#   scripts/publish.sh auth --pack-to=release/01-auth.tgz   checks and packs, uploads nothing
#
# npm signs in with the login in ~/.npmrc (`npm login`).
set -euo pipefail

root_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
registry_url="${ANBASE_REGISTRY_URL:-https://registry.npmjs.org}"

if [ "$#" -eq 0 ]; then
  echo "usage: $(basename "$0") <package-dir-or-name> [--registry=<url>] [--pack-to=<file>]" >&2
  exit 1
fi

package_arg="$1"
pack_to=""
shift

for arg in "$@"; do
  case "${arg}" in
    --registry=*) registry_url="${arg#--registry=}" ;;
    --pack-to=*) pack_to="${arg#--pack-to=}" ;;
    *)
      echo "unknown argument: ${arg}" >&2
      exit 1
      ;;
  esac
done

if [ -f "${package_arg}/package.json" ]; then
  package_dir="${package_arg}"
elif [ -f "${root_dir}/packages/${package_arg}/package.json" ]; then
  package_dir="${root_dir}/packages/${package_arg}"
else
  echo "not a package: ${package_arg}" >&2
  exit 1
fi
package_dir="$(cd "${package_dir}" && pwd)"

if ! curl -fsS -m 15 -o /dev/null "${registry_url%/}/-/ping"; then
  echo "no registry at ${registry_url}" >&2
  exit 1
fi

pin_check_dir=""
pack_dir=""
trap 'rm -rf "${pin_check_dir}" "${pack_dir}"' EXIT

# A stale or missing build ships cleanly and only fails in the consumer.
"${root_dir}/scripts/build-package.sh" "${package_dir}"
entry="$(cd "${package_dir}" && bun pm pkg get main | tr -d '"')"
if [ "${entry}" != "undefined" ] && [ ! -f "${package_dir}/${entry}" ]; then
  echo "${package_dir}: ${entry} is missing after build - inspect scripts/build-package.sh" >&2
  exit 1
fi
bun run "${root_dir}/scripts/build-package-docs.ts" --check "${package_dir}"

# `bun pm pack` resolves workspace:* specifiers from the versions bun.lock
# caches, not from the live package.json files, so a stale lockfile ships a
# stale pin. The packed manifest is the only source that shows what publishes.
check_workspace_pins() {
  pin_check_dir="$(mktemp -d)"
  (cd "${package_dir}" && bun pm pack --quiet --ignore-scripts --filename "${pin_check_dir}/check.tgz" >/dev/null)
  tar -xzf "${pin_check_dir}/check.tgz" -C "${pin_check_dir}" package/package.json
  bun -e '
    const fs = require("fs");
    const path = require("path");
    const [, packedPkgJson, rootDir] = process.argv;
    const pkg = JSON.parse(fs.readFileSync(packedPkgJson, "utf8"));
    const sections = ["dependencies", "devDependencies", "peerDependencies"];
    const mismatches = [];
    for (const section of sections) {
      const deps = pkg[section] || {};
      for (const [name, version] of Object.entries(deps)) {
        if (!name.startsWith("@anbase/")) continue;
        const siblingPath = path.join(rootDir, "packages", name.slice("@anbase/".length), "package.json");
        if (!fs.existsSync(siblingPath)) continue;
        const sibling = JSON.parse(fs.readFileSync(siblingPath, "utf8"));
        // A peerDependency on a sibling package is deliberately a semver
        // range (e.g. "^0.3.0"), never an exact workspace:*-resolved pin -
        // the whole point is accepting whatever compatible version the
        // consumer already has. Exact-match would fail on every future
        // patch bump of the sibling, unlike dependencies/devDependencies,
        // which genuinely are workspace:*-resolved exact pins.
        const satisfied =
          section === "peerDependencies"
            ? Bun.semver.satisfies(sibling.version, version)
            : version === sibling.version;
        if (!satisfied) {
          mismatches.push(`${section}.${name}: packed=${version} live=${sibling.version}`);
        }
      }
    }
    if (mismatches.length > 0) {
      console.error(mismatches.join("\n"));
      process.exit(1);
    }
  ' "${pin_check_dir}/package/package.json" "${root_dir}"
  local status=$?
  rm -rf "${pin_check_dir}"
  pin_check_dir=""
  return "${status}"
}

if ! check_workspace_pins; then
  # CI publishes the merged commit as it is: rewriting bun.lock here would ship
  # bytes no commit holds, so the fix goes in a pull request instead.
  if [ "${CI:-}" = "true" ]; then
    echo "${package_dir}: packed manifest has stale @anbase/* dependency pins and CI does not rewrite bun.lock. Run bun install (or rm bun.lock && bun install) locally, commit bun.lock, and merge it; this run published nothing for this package" >&2
    exit 1
  fi
  echo "${package_dir}: packed manifest has stale @anbase/* dependency pins - regenerating root lockfile" >&2
  rm -f "${root_dir}/bun.lock"
  (cd "${root_dir}" && bun install)
  if ! check_workspace_pins; then
    echo "${package_dir}: @anbase/* dependency pins are still stale after a full lockfile regen - a dependency's package.json version and its published registry version have likely drifted apart; publish that dependency first" >&2
    exit 1
  fi
  echo "${package_dir}: root bun.lock was regenerated - review and commit it alongside this publish" >&2
fi

# A published version is immutable: contents that differ need a version bump.
package_name="$(cd "${package_dir}" && bun pm pkg get name | tr -d '"')"
if ! bun "${root_dir}/tools/publish-drift/check-publish-drift.ts" \
  "--registry=${registry_url}" "--package=${package_name}"; then
  echo "${package_dir}: ${package_name} did not pass the pre-publish drift check - see the reason above. If it reports drift at this version, bump before publishing; if it could not reach the registry, nothing was compared" >&2
  exit 1
fi

if [ -n "${pack_to}" ]; then
  mkdir -p "$(dirname "${pack_to}")"
  pack_file="$(cd "$(dirname "${pack_to}")" && pwd)/$(basename "${pack_to}")"
  (cd "${package_dir}" && bun pm pack --quiet --ignore-scripts --filename "${pack_file}" >/dev/null)
  exit 0
fi

# bun packs because it resolves workspace:*; npm uploads because it lets the
# command line override an @anbase registry set in user-level config. It
# runs outside the repo, whose devEngines admits only bun.
pack_dir="$(mktemp -d)"
(cd "${package_dir}" && bun pm pack --quiet --ignore-scripts --filename "${pack_dir}/package.tgz" >/dev/null)
(cd "${pack_dir}" && npm publish ./package.tgz --ignore-scripts --access public \
  "--registry=${registry_url}" "--@anbase:registry=${registry_url}")
