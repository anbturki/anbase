---
name: anbase-build-feature
description: The procedure for adding or changing a non-UI capability in the anbase repo - a new @anbase/* package or library, a port/adapter, a package API or option, a CLI module, a module answer, a generated template, or scaffold/upgrade behaviour - so it is configurable, swappable and safe for every consuming project. Use for "add a package", "add an adapter", "add an option to @anbase/x", "add a CLI module/answer", "change what the scaffold generates", "fix a module template", or any feature request against a non-UI package or the CLI. Covers evidence-first triage, the port/adapter shape, explicit config and defaults tables, CLI answer rules, render/upgrade compatibility, dist rules, tests, docs and release. Run inside the anbase repo only. The anbase-feature-builder agent follows this skill.
---

# anbase-build-feature

The procedure for non-UI work in anbase. `anbase-flexibility` is the
configurability contract; `anbase-architecture` owns package boundaries and
explicit configuration; `anbase-repo` owns scaffolding, builds and publishing.
This skill strings them into one path. For UI, use `anbase-build-component`.

Run only inside the anbase repo checkout or a worktree of it.

## 0. Load the standards first

Read `anbase-standards` before designing. It holds the rules for evidence,
prior art, code, security, URLs, tests and docs that this procedure assumes.

- **Prior art first:** study how existing software solves the same problem,
  and record what anbase adopts and where it differs, with links.
- **Docs are part of the change:** every change updates the skills and READMEs
  it affects, and the report lists the files touched.

## 1. Triage with evidence

- Re-verify the request against current main, with file:line, before
  designing. Requests go stale: a regression may already be fixed, and a
  "missing" API may exist.
- For anything that touches a third-party library, read its installed source
  or its official docs for the version in `bun.lock`: the exact option name,
  the default, and how it behaves (e.g. `next dev -p` falling back to `$PORT`
  in `next/dist/bin/next`, better-auth's `disabledPaths`). Cite it in the
  pull request.
- Check for an existing seam in the dependency before building one
  (an observer, plugin, hook or config option).

## 2. Shape it

**Packages and libraries**

- More than one plausible implementation means a port: a `<name>-port.ts`
  interface and one file per adapter under `adapters/`. When the choice is
  made from configuration, add `<NAME>_PROVIDERS = [...] as const` and a
  `create<Name>Port(config)` factory that switches exhaustively. The second
  adapter must land as a pure addition.
- The package never reads `process.env`. The caller passes config; the
  package merges it over one `DEFAULT_*` object. Every option a consumer could
  want different is in that config (`anbase-flexibility`).
- A port's operations take hooks, overrides and plugins through the shared
  contract in `@anbase/extend` (the `anbase-extend` skill): `before<Op>`/`after<Op>`/
  `onError` hook points and override points declared with
  `hookPoints<S>()`/`overridePoints<S>()`, an `extend<Name>Port(port,
  extensions)` entry that returns the port unwrapped when nothing is added,
  `<PKG>_EXTENSION_POINTS` exported, `tests/extension-contract.test.ts` on
  `extensionContractCases`, and a `## Extension points` section in the skill.
  Add the package to `ENFORCED_PACKAGES` in `tools/extensions/rules.ts` so
  `bun run check:extensions` holds it there. `@anbase/extend` is a peer
  dependency with a hand-set caret range (`bun pm pkg set
  'peerDependencies.@anbase/extend=^<version>'`) plus a `workspace:*`
  devDependency, like `@anbase/errors`.
- A package that serves more than one runtime never imports a runtime module
  at its root (`import ... from "bun"` made `@anbase/cache` unloadable on
  Node/Workers). Use globals behind the adapter, or split the entry.
- Internal `@anbase/*` deps are `workspace:*`; single-instance frameworks are
  peers; heavy optional integrations are optional peers.

**CLI modules** (`packages/cli/src/modules/<id>/`)

- Every value the module generates is either a module answer or read from a
  shared resolver: `answerSpecs` entry (kind, description stating the
  default), a defaults table next to it, validation with a message naming the
  valid values, and the answer recorded in the manifest.
- Values several modules share (ports, the web and API origins, paths) come
  from one resolver in `modules/` that every module calls. A second copy of a
  port or path in another module is a defect.
- A variable the generated code needs a value for (it refuses to load or
  run without one) is declared on the module object as `taskEnv` (the
  scaffold `Module` field: name, tasks, credential), so `turborepo` declares
  it in `turbo.json`. Never add a module to `turborepo`'s own code:
  `withTaskEnvSources` in `packages/cli/src/discovery.ts` rebuilds it from every loaded module
  that declares `taskEnv`, registered ones included. A variable with a
  working default (an `optional()` or `blankAsUnset` schema) is not declared.
- Only-if-absent writes for files the project owns afterwards; `overwrite:
  true` only for wholly-owned small files. Rewrite a generated script only
  while it still equals a known generated or stock value, and leave a
  customised one alone.
  "Still as generated" means `readsAsGenerated` from `@anbase/scaffold`
  (or the `replaceGenerated`/`deleteGenerated` helpers in
  `modules/generated.ts`), never a comparison with the raw render:
  `ctx.write` lays out every file the project's `upgrade.layout` covers.
- `apply` and `revert` are idempotent, and cross-module wiring uses
  `observes` + `onSiblingApplied`/`onSiblingReverted`, so it works in either
  apply order. A module whose apply or hooks can throw on answers (its own
  or an observed module's) declares `checkRender({ before, after, applying
  })` (read-only `ProjectView`s, sync or async), rendering from
  `after.manifest`, so `add` and `remove` refuse before the siblings write;
  `packages/cli/src/render-check.ts` runs it once per module the run applies or
  removes. Test it by asserting exit 1 with the tree and manifest
  byte-identical.
- Render compatibility: `anbase upgrade` re-applies modules into an empty
  scratch dir through a `render` ctx where `exec`/`bun add` are recorded, not
  run. Read installed packages only through `ctx.exists`/`ctx.read`/
  `ctx.resolve` (they fall back to the project's `node_modules`), never
  through raw `Bun.file` of a cwd-relative path, and never depend on a side
  effect of `exec` for content you then read.
- Generated code follows the same rules as library code: an injected
  logger, never `console.*`; no personal data in logs; no product
  vocabulary; links sent to a person contain no internal mount paths.

## 3. Prove it

- Tests with temp dirs, from the repo root: `bun test --isolate <path>`. For a
  module: the default output is unchanged, each answer changes exactly what it
  should, either apply order works, revert removes only what the module
  added. For upgrade-affecting changes, also render the module and assert the
  file statuses. Break the code once per new assertion and watch it fail.
- When the change affects what a real scaffold produces, run it end to end:
  build, then run the built CLI (`bun packages/cli/dist/index.js init <name>
  --preset <p> --yes`) in a scratch dir and read the generated files. Run the
  artifact, not the source: an encoding bug in the bundled output does not
  show in the source (`anbase-repo` section 3).
- The full gate from the repo root: `bun run ci:gate`.

## 4. Ship it

- Reviewers: run `anbase-flexibility-reviewer` (static values) and
  `anbase-quality-reviewer` (code, TypeScript, security, leakage, library
  usage) over the diff, and fix every MUST-FIX before opening the pull
  request.
- Bump the module's `MODULE_VERSION` when its output changes.
- Add a changeset naming every package whose `dist/` changes:
  `bun run changeset --minor @anbase/<pkg> -m "<summary>"`. Name
  `@anbase/cli` too when generated projects must get the new version
  (`anbase-repo` section 4).
- Docs: the package's skill (and `anbase-cli`'s module table row for a
  module) documents every new option with its default and meets the docs bar
  in `anbase-standards`. Regenerate the site with
  `bun --filter=site run docs:generate`; `bun run check:docs` must then exit 0.
- Link the issue from the pull request, and say where the result differs from
  what was asked. Maintainers release; see `CONTRIBUTING.md`.

## Common mistakes

| Mistake | Why it bites | Instead |
|---|---|---|
| A literal port or path in a template | Two projects collide or diverge; consumers hand-edit generated files | An answer resolved through the shared resolver |
| One aggregate knob only | The one value a project needs different is still static | Aggregate plus per-item override |
| Rendering defaults when the manifest has no answers | `upgrade --adopt` silently changes behaviour | Record answers; warn and refuse adopt when missing |
| Reading an installed package with raw fs in a module | Breaks inside `upgrade`'s render dir | `ctx.exists`/`ctx.read`/`ctx.resolve` |
| Verifying generated text by grepping the dist | Correct bytes can still run wrong (Latin-1 pragma) | Run the built CLI and read its output |
| Typing a version or the bump list by hand | A dependent gets skipped and the drift gate refuses it | A changeset naming the changed packages, then `bun run version:packages` at release |

## Don't hand-roll this

Follow this path for every non-UI anbase change, apply `anbase-flexibility`'s
checklist, and run the `anbase-flexibility-reviewer` agent over the diff
before reporting done.
