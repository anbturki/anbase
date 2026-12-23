#!/usr/bin/env bash
#
# Builds one @anbase/* package's dist/ - compiled JS plus real generated
# .d.ts, exactly what a package published to a registry ships. Every
# consumer, inside this workspace and outside it alike, resolves "main"/"types"/"exports" straight to dist/ - there is no
# live-source resolution condition. A package's own dependents therefore
# need it built before they can typecheck, test, or build themselves; see
# the root turbo.json, which encodes that as `dependsOn: ["^build"]`.
#
#   scripts/build-package.sh packages/crypto
#   scripts/build-package.sh crypto
#
# Two package shapes, detected from tsconfig.json's own "extends":
#
# - Plain (extends .../base.json): one bundled dist/<entry>.js per JS target
#   in package.json's "exports" (scripts/plain-entry-points.ts), so a
#   subpath such as "./levels" -> ./dist/levels.js is built from
#   src/levels.ts. Most packages export only "." and get dist/index.js.
#   Packages in dependencies/peerDependencies/optionalDependencies stay
#   imports (scripts/plain-externals.ts); an imported devDependency is
#   bundled, and scripts/check-bundled.ts refuses any inlined @anbase/*
#   module outside its allowlist.
# - React (extends .../react.json): dist/ mirrors src/ 1:1, one output file
#   per source file, via scripts/build-react-file.ts (a small Bun.build() JS
#   API script, not the `bun build` CLI - see that file's own header for why
#   the CLI can't do this correctly). These packages carry per-file
#   "use client" directives (e.g. packages/query/src/use-api-query.ts is a
#   client hook, but packages/query/src/get-query-client.ts deliberately
#   branches on `typeof window` to stay callable from Server Components too -
#   see its own comment). Bundling the whole entry into one file would either
#   strip the directive or force every export - including the server-safe
#   ones - behind an unwanted "use client" banner. Transpiling file-by-file
#   preserves each file's own directive exactly as authored.
#
#   `bun build --no-bundle --outdir <dir>` is broken for anything but a
#   single input file as of bun 1.3.13 - reproduced directly: every file
#   past the first fails with `ENOENT: failed to write file '""'`. Per-file
#   invocation (the loop below) is the confirmed-working equivalent.
#
# `bun build` only emits JS - it has no declaration-emit flag (checked
# `bun build --help` directly). Declarations come from a second pass with
# `tsc`, driven by each package's own generated tsconfig.build.json (a
# shared/base config can't supply "include": TypeScript resolves
# "include"/"exclude"/"files" relative to the config file that declares
# them, not the extending file, confirmed directly - a base config's
# "include" can't be pointed at every package's own src/).
#
# Last, scripts/build-package-docs.ts writes dist/docs/ (index.md, llms.txt,
# llms-full.txt) from the package's skill, so the tarball carries the docs
# for its own version; the docs MCP reads them from a project's node_modules.
set -euo pipefail

root_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [ "$#" -eq 0 ]; then
  echo "usage: $(basename "$0") <package-dir-or-name>" >&2
  exit 1
fi

package_arg="$1"
if [ -f "${package_arg}/package.json" ]; then
  package_dir="${package_arg}"
elif [ -f "${root_dir}/packages/${package_arg}/package.json" ]; then
  package_dir="${root_dir}/packages/${package_arg}"
else
  echo "not a package: ${package_arg}" >&2
  exit 1
fi
package_dir="$(cd "${package_dir}" && pwd)"
cd "${package_dir}"

rm -rf dist
mkdir -p dist

if grep -q 'react\.json' tsconfig.json; then
  while IFS= read -r -d '' file; do
    rel="${file#src/}"
    out="dist/${rel%.*}.js"
    NODE_ENV=production bun run "${root_dir}/scripts/build-react-file.ts" "${file}" "${out}"
  done < <(find src -type f \( -name '*.ts' -o -name '*.tsx' \) -print0)
else
  entry_list="$(bun run "${root_dir}/scripts/plain-entry-points.ts" .)"
  entries=()
  while IFS= read -r entry; do
    entries+=("${entry}")
  done <<<"${entry_list}"
  # Runtime dependencies stay imports; a devDependency the source imports is
  # bundled, so dist never imports a package its consumer does not install.
  external_list="$(bun run "${root_dir}/scripts/plain-externals.ts" .)"
  external_flags=()
  while IFS= read -r flag; do
    if [ -n "${flag}" ]; then
      external_flags+=("${flag}")
    fi
  done <<<"${external_list}"
  # With more than one entry, shared modules go to one chunk instead of a
  # copy per entry, so a class or constant keeps one identity across
  # subpaths. A single entry keeps its dynamic imports inline, as before.
  split_flags=()
  if [ "${#entries[@]}" -gt 1 ]; then
    split_flags=(--splitting "--chunk-naming=chunk-[hash].[ext]")
  fi
  # The module graph, kept out of dist, is what check-bundled.ts reads to
  # refuse an @anbase/* module inlined by mistake.
  metafile="$(mktemp -t anbase-metafile.XXXXXX)"
  trap 'rm -f "${metafile}"' EXIT
  bun build "${entries[@]}" --outdir dist --target node --format esm ${external_flags[@]+"${external_flags[@]}"} ${split_flags[@]+"${split_flags[@]}"} --metafile="${metafile}" --sourcemap=linked
  bun run "${root_dir}/scripts/check-bundled.ts" "${metafile}" .
  while IFS= read -r -d '' script; do
    bun run "${root_dir}/scripts/strip-bun-pragma.ts" "${script}"
  done < <(find dist -type f -name '*.js' -print0)
fi

bunx tsc --project tsconfig.build.json
bun run "${root_dir}/scripts/rewrite-dts-specifiers.ts" dist
bun run "${root_dir}/scripts/build-package-docs.ts" .
