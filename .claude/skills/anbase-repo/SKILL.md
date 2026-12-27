---
name: anbase-repo
description: Working procedures for the anbase repo itself - adding an external dependency, scaffolding a new @anbase/* package, how a package's dist/ build works and why, versioning with Changesets, releasing and publish drift, the generated shadcn registry, Postgres-backed tests, and adding a package's skill. Use inside the anbase repo for "scaffold a new anbase package", "add a port or adapter package", "bump an anbase package", "check publish drift", or a build or dist problem. Consumer projects use the anbase-setup skill instead.
---

# anbase-repo

How to do the recurring jobs in this repo, and the traps that cost time.
`AGENTS.md` and `CONTRIBUTING.md` are the short version; this is the detail.

| Need | Skill |
|---|---|
| Package index, what belongs in anbase | `anbase` (in `plugins/anbase-kit/skills/`) |
| Package boundaries and explicit configuration | `anbase-architecture` |
| What must be configurable | `anbase-flexibility` |
| Code, research, security and docs rules | `anbase-standards` |
| Building a feature or a component | `anbase-build-feature`, `anbase-build-component` |

Before starting something new, search the existing issues, open and closed:
`gh issue list --repo anbturki/anbase --state all --search "<keywords>"`.

## 1. Add or bump an external dependency

1. Check it is needed. If it is about ten lines, write it instead. If it is
   more, prefer a widely used, maintained library over new code.
2. Check the package before installing: licence compatible with Apache-2.0,
   no known vulnerabilities (OSV, `bun audit`), not archived or deprecated,
   recent releases, the npm package really comes from the repository it
   names, and no install script you have not read. Put what you found in the
   pull request.
3. Install it with `bun add` in the package's directory. Never type a
   dependency or edit `bun.lock` by hand.
4. Pick the field by what the consumer needs:

   | Field | For |
   |---|---|
   | `dependencies` | a library the package uses internally (`zod`, `class-variance-authority`), and internal `@anbase/*` packages as `workspace:*` |
   | `peerDependencies` | anything that must be one shared instance in the consumer's app: `react`, `react-dom`, `@tanstack/react-query`, `elysia`, and `@anbase/errors` / `@anbase/extend` with a caret range |
   | optional peer (`peerDependenciesMeta`) | a heavy library only one subpath needs |
   | `devDependencies` | test and build tools; a plain package's source import from here is **bundled** (section 3) |

   Keep a peer range as wide as the package supports.

Root `trustedDependencies` is `[]` on purpose: without the field Bun runs the
install scripts of every package on its built-in allow-list. Keep it, and
add an entry only for a package whose install script you have read.

Workflow actions are pinned to a full commit SHA with the release tag as a
comment (`actions/checkout@<sha> # v7.0.1`).

### Packages a CLI module installs into a project

These never appear in a manifest of this repo, so each module exports them:

1. Add the range to `EXTERNAL_PACKAGE_RANGES` in
   `packages/cli/src/modules/external-packages.ts`. One entry serves every
   module that installs the package. The better-auth family
   (`modules/auth/better-auth.ts`) and `@cloudflare/containers`
   (`modules/backend-workers/container-kinds.ts`) keep their own tables,
   because several packages must move together.
2. Export the list beside the code that installs it,
   `export const FORMS_EXTERNAL_PACKAGES = modulePackages(["zod"]);`, and add
   it to `MODULE_THIRD_PARTY` in `packages/cli/src/modules/third-party.ts`.
   Pinned actions and Terraform providers are listed there too.
3. Install from the list: `await externalSpecs(ctx, dir, LIST)`. It skips
   packages the workspace already declares, so a project's own range is
   never moved.

`packages/cli/tests/module-external-packages.test.ts` fails on an install
that does not come from a version table or an exported list.

Raising a range does not reach a project that already declares the package.
For a security fix add a floor too (`Module.floors`: `name`, `minimum`,
`reason`; see `packages/cli/src/modules/auth/floors.ts`), so `doctor`,
`upgrade` and `add` raise every range below it. Append floors, never lower
one, and keep each minimum inside the module's install range.

## 2. Scaffold a new `@anbase/*` package

Check that it belongs first: no product vocabulary, configuration passed in,
and useful to a project in another domain.

```sh
bun run build   # the CLI imports its siblings from their dist
bun run cli generate package <name> --description "<one line>" --dry-run
bun run cli generate package <name> --description "<one line>" --yes
```

It writes `package.json`, `LICENSE`, `tsconfig.json`, `tsconfig.build.json`,
`turbo.json` and an empty `src/index.ts`, then runs `bun install`, `tsc`, the
boundary check and biome. The templates are in
`packages/scaffold/src/generate-package.ts`. Then finish by hand:

1. **React package?** Extend `@anbase/config/tsconfig/react.json` and add
   `"react"` and `"react-dom"` to `types`. That also selects the per-file
   build (section 3).
2. **Extra entry points.** Once `exports` exists it is the whole allowlist:
   a file that is not listed cannot be imported, even though it is in the
   tarball. A JS subpath is one `exports` entry plus `src/<p>.ts`; a CSS or
   JSON file is `"./tokens.css": "./tokens.css"` plus an entry in `files`.
3. **`sideEffects`.** `false` lets bundlers drop unused modules. A package
   with a file that runs or applies on import lists that file instead
   (`["./tokens.css"]` in `@anbase/ui`), or the bundler drops it.
4. **More than one plausible implementation?** Make it a port; mirror
   `packages/email/src/` (`anbase-architecture`).
5. **Tests** use `bun:test` with direct assertions on exact output, not
   snapshots and not "does not throw". A React package declares
   `@testing-library/react` in its own `devDependencies`; happy-dom is
   already preloaded from the root `bunfig.toml`.
6. **Skill and package tables**: section 5.
7. `bun run ci:gate`.

Boundary check traps (`tools/boundary/rules.ts`):

- `PRODUCT_TERMS` are matched against identifier tokens, so a name such as
  `currentWorkspace` or `tenantId` fails. Exemptions exist only for a third
  party's own vocabulary.
- Every import must be declared in that package's own manifest. Resolving
  through the root's hoisted copy is not enough.

Two sessions that run `bun add` in one checkout at the same time race on
`bun.lock`. Run installs one after the other.

## 3. How `dist/` is built

`scripts/build-package.sh <name>` builds one package; `bun run build` builds
all of them through Turborepo in dependency order.

**Every consumer resolves `dist/`, inside this repo too.** There is no
`bun` export condition and no `types` pointing at `src/`, because Next.js does
not transpile raw TypeScript from `node_modules` in a production build. So:

- A package must be built before its dependents can typecheck, test or
  build. `TS2307: Cannot find module '@anbase/...'` in a fresh checkout means
  run `bun run build`.
- After changing a package, rebuild it before testing a dependent.
- `build-package.sh` starts with `rm -rf dist`, so `typecheck` depends on the
  package's own `build` as well as `^build` in `turbo.json`. Without that edge
  a typecheck can run while `dist` is empty.
  `tools/turbo/task-graph.test.ts` holds it.
- `src/` is not shipped, so `declarationMap` stays off: the map would point
  at files the consumer does not have.

### Two build shapes, chosen by `tsconfig.json`

| | Plain (`base.json`) | React (`react.json`) |
|---|---|---|
| Output | one bundled file per JS entry in `exports` | one file per source file |
| Script | `bun build` in `build-package.sh` | `scripts/build-react-file.ts` |
| Why | small, few files | keeps each file's own `"use client"` |

React packages are never bundled into one file. `@anbase/query` has client
hooks beside `get-query-client.ts`, which server components call: one bundle
would either lose the directive or put the server-safe export behind it.

Rules for plain packages:

- `scripts/plain-entry-points.ts` derives entries from `exports`:
  `./dist/levels.js` is built from `src/levels.ts`. Wildcard JS subpaths are
  not supported; list each one.
- With several entries, shared modules go to one chunk, so a class keeps one
  identity across subpaths. Keep a light subpath's source free of heavy
  imports.
- Everything in `dependencies`, `peerDependencies` and
  `optionalDependencies` stays an import. Anything imported from
  `devDependencies` is inlined.
- An inlined `@anbase/*` module is refused by `scripts/check-bundled.ts`
  unless its exact specifier is in `BUNDLED_ANBASE_SPECIFIERS`
  (`scripts/lib/plain-externals.ts`). Two copies of a class break
  `instanceof` (two `AppError`s), so only plain data qualifies.

### Traps

| Trap | Rule |
|---|---|
| Node ESM and TypeScript `nodenext` reject extensionless relative imports | The build rewrites them to `.js`; `bun run check:node-esm` imports every entry under `node` and scans the declarations |
| A static `import ... from "bun"` makes a package fail to load on Node and Workers | Use the global (`Bun.RedisClient`) inside a Bun-only adapter, or `import type` |
| `bun build` adds `// @bun` to an entry with a bun shebang, and Bun then reads the file as Latin-1, so non-ASCII text turns to mojibake | `scripts/strip-bun-pragma.ts` blanks it and `check:node-esm` checks it. Test the built CLI, not only its source |
| `bun build --no-bundle --outdir` failed for every file after the first (seen on Bun 1.3.13) | The per-file loop is deliberate; retest before simplifying it |
| `bun build` emits the development JSX transform unless `NODE_ENV=production` is set before the process starts | `build-package.sh` sets it; setting it inside the script has no effect |
| `include` in a tsconfig resolves relative to the file that declares it | Every package has its own identical `tsconfig.build.json`; do not share one |
| `TS2742` on a `forwardRef` around a third-party `forwardRef` component (Radix) | Annotate the export: `ForwardRefExoticComponent<Props & RefAttributes<HTMLButtonElement>>`. `tsc --noEmit` does not show the error, only the build does |

### Docs in the tarball

The last build step renders `plugins/anbase-kit/skills/anbase-<name>/SKILL.md`
into `dist/docs/` (`index.md`, `llms.txt`, `llms-full.txt`), so an installed
package carries the docs of its own version and the docs MCP server reads
them from there.

- Each package's `turbo.json` lists its own skill as a build input. Without
  it a skill edit does not rebuild the package.
- A package with no skill builds with a warning; `scripts/publish.sh` refuses
  to publish it.
- `docs/mcp-server/src/sections.ts` and `package-docs.ts` own the format and
  import nothing outside that directory, because the build loads them while
  sibling packages may be mid-rebuild.
- A docs fix reaches consumers only in the package's next version, so it
  needs a changeset.

## 4. Versions and releases

Contributors add a changeset. Maintainers release; see `CONTRIBUTING.md`.

```sh
bun run changeset --patch @anbase/logger -m "Log the request id on errors"
```

- Use the flags: with a bump type and `-m` it asks nothing, and it validates
  the package names. Name only the packages you changed; dependents follow
  from the graph.
- Name `@anbase/cli` too when generated projects need the new version of a
  package. `packages/cli/src/versions.ts` holds the lowest versions the CLI
  writes, and it reaches consumers only in a CLI release.
- A new package at 0.1.0 gets `--patch` with an "Initial release" summary.
- Never type a `version`, run `bun pm version`, or edit `bun.lock` or
  `versions.ts`.
- In a batch of changes, everyone adds changesets and `version:packages` runs
  once at the end.

`bun run version:packages` applies the changesets, runs `bun install`,
regenerates `versions.ts` and runs `check:changesets`. It bumps every package
that depends on a changed one through `workspace:*` in `dependencies`,
`peerDependencies` or `optionalDependencies`, but not through
`devDependencies`.

**Hand-set peer ranges are outside that graph.** The `@anbase/errors` and
`@anbase/extend` peers use caret ranges, and
`bumpVersionsWithWorkspaceProtocolOnly` leaves them alone. A minor bump of a
0.x peer falls outside them, and `bun install` or `check:changesets`
(`peer-range`) then fails. For such a bump:

1. In each dependent's directory:
   `bun pm pkg set 'peerDependencies.@anbase/errors=^<new version>'`
   (`bun add --peer` would write `workspace:*`).
2. Give each dependent its own `--patch` in the changeset.
3. `bun run version:packages`.

**If `version:packages` fails part way, the changesets are already consumed.**
Do not run it again as it is. Fix what the message names, then run the
remaining steps: `bun install`, `bun --filter=@anbase/cli run
versions:generate`, `bun run check:changesets`. For `lockfile-version`, run
`bun install` first; regenerate the lockfile only if that leaves it stale, and
review the diff, since it re-resolves every external dependency.

A workspace member outside `packages/` is never published and must be listed
by its literal name in `ignore` in `.changeset/config.json`.

### Publishing rules (maintainers)

`scripts/publish.sh` rebuilds, checks the docs and the packed `@anbase/*`
pins, runs the drift check, then uploads. npm is the default registry. To test
unpublished builds in a real project, run a local Verdaccio and pass
`--registry=http://127.0.0.1:4873`.

- **A published version is immutable.** Never publish different bytes under
  the same number, on any registry: consumers' lockfiles hold the hash, and
  their next frozen install fails. `bun pm pack` output is not reproducible,
  so a bad version cannot be repaired; bump instead.
- **Publish in dependency order**, `devDependencies` included, because packed
  pins are exact. `bun run publish:unpublished --dry-run` prints the order.
- **Publish only from a clean checkout of merged `main`.** `dist/` is built
  from the files on disk, so uncommitted work ships.
- **`bun pm pack` resolves `workspace:*` from `bun.lock`**, not from the live
  manifests. A stale lockfile ships stale pins; `publish.sh` compares them.
- `bun pm pack` refuses `--destination` together with `--filename`; pass the
  full path to `--filename`.

`bun run check:publish-drift` compares each package with the tarball its
registry serves for the same version, and checks that every `@anbase/*`
import exists in the sibling's published build. Drift means the version needs
a bump. Dev-only differences are listed apart and need nothing. Narrow it
with `--package=@anbase/<name>`.

Consumers take a new version with `bun update @anbase/<name>`. A plain
`bun install` keeps the version already in their lockfile.

## 5. Add or change a package's skill

`plugins/anbase-kit/skills/anbase-<name>/SKILL.md` is the only source of a
package's docs: the docs site and the tarball's `dist/docs/` come from it.
Write it once the code is real.

1. Follow the closest existing one: `anbase-email` (port and adapters),
   `anbase-ui` (tokens and utilities), `anbase-components` (component kit).
   Copy usage from the package's tests, never invent it, and meet the docs
   bar in `anbase-standards`.
2. For a new package, add it to the package index in the umbrella `anbase`
   skill and to the package tables in `README.md`.
3. `bun --filter=site run docs:generate`, and commit the result with the skill.
   `bun run check:docs` regenerates in place and fails when anything changed.
   Never edit `docs/site/content/`.
4. `bun run build`: a page can pass `check:docs` and still not compile,
   because MDX rejects things Markdown accepts. Two known ones:
   - a `|` inside inline code in a table row splits the cell, which can leave
     a `<name>` behind as an unclosed JSX tag. Escape it as `\|`;
   - an inline code span that wraps, with a `<...>` at the start of the next
     line.

When several people or agents share one checkout, only one of them runs the
regeneration, at the end: it rewrites files that everyone's skill edits feed.

## The generated shadcn registry

`packages/cli/registry/` holds one JSON file per item plus the catalog, and
ships in `@anbase/cli`. `packages/cli/scripts/generate-shadcn-registry.ts`
writes it from the `anbase component add` items and from the
`export { ... } from "./x"` groups in `packages/components/src/index.ts`.
After changing either:

```sh
bun --filter=@anbase/cli run shadcn-registry:generate
```

`bun run check:shadcn-registry` fails on a stale file. It also writes
`packages/cli/src/registry/shadcn/components-exports.ts`. Keep the barrel free
of `export *`, and keep item targets inside `TARGET_DIRECTORIES`
(`packages/cli/src/registry/shadcn/defaults.ts`).

Items carry no namespaced `registryDependencies` unless `--url` is set.
shadcn resolves a namespace the project has not configured through a public
index that anyone can register in, so listing `@anbase/<id>` without a hosted
registry could install someone else's code.

## Tests that need Postgres

`bun test`, and so `ci:gate`, skips these suites. Run them when you touch
that code, against a throwaway server the suite may create and drop schemas
in:

| Suite | Variable |
|---|---|
| `bun run test:first-steps` (scaffolds a project from npm, follows its README, checks and starts it) | network access to npm |
| `bun run test:auth-pg` (auth adapter options, personal organizations) | `AUTH_TEST_DATABASE_URL` |
| `packages/audit/tests/drizzle-postgres.test.ts` | `AUDIT_TEST_DATABASE_URL` |
| `packages/rate-limit/tests/drizzle-postgres.test.ts` | `RATE_LIMIT_TEST_DATABASE_URL` |
| `packages/mcp/tests/dev-sql.test.ts` (read-only SQL guard) | `MCP_DEV_TEST_DATABASE_URL` |

A server without Docker:

```sh
initdb -D <dir> -U postgres --auth=trust
pg_ctl -D <dir> -o "-p <free port> -h 127.0.0.1 -k ''" start
pg_ctl -D <dir> stop -m fast
```
