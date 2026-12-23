---
name: anbase-scaffold
description: Use `@anbase/scaffold`, the SDK behind the `anbase` CLI, when authoring or testing a scaffolding module - the Module contract (id/requires/conflicts/apply/revert), the capability-scoped Ctx (exec, bunAdd, patchPkg, addEnv, addComposeService, addImport, file ops), the topo-sorted runner with crash-resume manifest persistence, and the .anbase/manifest.json format. Trigger phrases - "write an anbase module", "Module apply/revert", "scaffold module SDK", "Ctx facade", "anbase manifest", "module requires/conflicts", "wrapLayoutWithProvider", "mountInChain", "mount a routes plugin on the routes barrel", "mergeEnv/commentEnvKeys". The Module/Ctx/runner machinery should be imported from this package, never hand-rolled or re-typed in a module.
---

# @anbase/scaffold

The SDK the `anbase` CLI (`@anbase/cli`, see `anbase-cli`) is built on: a
`Module` plugin contract, a capability-scoped `Ctx` facade every module works
through, a topological runner with per-module manifest persistence, and
byte-stable file/package.json/env/compose/TS-source editing helpers. Zero
business logic.

See the `anbase` skill for how to install it and how to propose changes.

## What it exports

From `src/index.ts`:

- `Module<A>` / `Answers` / `MODULE_CATEGORIES` / `ModuleCategory` - the
  plugin contract: `{ id, name, description, category, version, requires?,
  conflicts?, observes?, defaultEnabled?, prompt?(ctx), apply(ctx, answers),
  revert?(ctx, answers, removal?), onSiblingApplied?(ctx, sibling),
  onSiblingReverted?(ctx, sibling), upgrade?, changes?, floors?, taskEnv?(answers, project),
  retainsDropped?(path, answers), dropsUnrendered?, refresh?(project, answers) }`
  (`taskEnv` gets a read-only `ProjectView`; a `Ctx` is one). A
  module without `revert()` cannot be removed by `anbase remove`. Its third
  argument (`ModuleRevertContext`) carries the removal's `seeded` choice
  (`keep` or `delete`) and `keeps(path)`, true for each seeded file still on
  disk after the removal (every one with `keep`; with `delete`, the ones the
  project adopted), so a module never tells the user to delete a file the
  removal deletes anyway. `upgrade`
  (`ModuleUpgrade`) is optional; see "Work a render cannot do" below.
  `retainsDropped` keeps an owned file the render stops producing, which
  `anbase upgrade` otherwise deletes while unedited (see "Dropped files").
  `refresh` keeps content the module manages inside project files current
  (see "Content a module keeps current").
- `TaskEnvVar` / `ENV_TASKS` / `EnvTask` - what `taskEnv` returns: `{ name,
  tasks, credential }` per variable the module's generated code needs a
  value for, `tasks` from `ENV_TASKS` (`build`, `dev`, `typecheck`, `test`),
  `credential: true` for a secret or a URL carrying a password. The CLI's
  `turborepo` module declares them in `turbo.json` (`passThroughEnv` for a
  credential, else `env`) while both modules are applied, in either order.
  Throw from it on an invalid answer. Each entry needs a variable name
  (letters, digits, `_`), at least one task and a boolean `credential`; the
  CLI refuses anything else with the module's id in the message.
- `SiblingEvent` - `{ id, version, answers, previousAnswers? }`, what a
  sibling hook receives. `previousAnswers` is set only for an observer
  reacting to a sibling that was re-applied (`add --force`): the answers it
  had before, so the hook can retire what the new ones no longer need (the
  `turborepo` module drops `DATABASE_MIGRATION_URL` when `db.appRole` is
  cleared). It is undefined on a first apply and in the other direction.
- `createCtx(opts)` / `loadOrCreateCtx(opts)` / `Ctx` / `CtxOptions` - the
  only API surface a module touches. Every path argument is relative and is
  joined onto the project `cwd`, so modules cannot escape the target dir.
  Groups: `exec`/`bunAdd`/`bunAddDev`/`bunRemove`; `patchPkg`/`addScript(s)`/
  `addDep`/`addDevDep`; `addEnv`/`removeEnv`; `addComposeService`/
  `removeComposeService`/`patchComposeService`/`unpatchComposeService`;
  `addImport`; `write`/`read`/`exists`/`ensureDir`/
  `deleteFile`/`deleteDir`; `resolve`; `saveManifest`. `packagesRoot` is
  where installed packages and the workspaces' manifests are read from:
  `cwd`, or, in a render or dry run, the real project it was made for. `loadOrCreateCtx`
  persists the manifest immediately; `createCtx` waits for `saveManifest()`.
  Every write or delete (`write`, `seed`, `addImport`, `deleteFile`,
  `deleteDir`, the env/compose/package helpers) throws
  `PathOutsideProjectError` for an absolute path, one that normalizes
  outside the project (`isProjectPath`, `assertProjectPath`), or one that a
  symlink inside the project leads out of (`assertInsideProject(root,
  path)`, which resolves the deepest existing part of the path); the refused
  write records nothing. `applyUpgrade` checks every path of its plan the
  same way before writing any, and the `.anbase/base` helpers refuse a path
  outside the project. `CtxOptions.exec` replaces how a `disk` ctx runs
  commands (default: spawn them). `bunAdd`/`bunAddDev` leave out the spec
  of any package in `ctx.manifest.pinned` that the workspace's
  `package.json` already declares (logged as `<name> is pinned; keeping
  <workspace>/package.json's range`), so a module's install never moves a
  pinned range; a pinned package the workspace lacks is still installed.
  Set `manifest.pinned` before `run` for a pin to hold during that run.
  `CtxOptions.target` (`CTX_TARGETS`, keyed as `CTX_TARGET.disk`/`.render`:
  `disk` default, `render`; compare with `ctx.target === CTX_TARGET.render`) replaces the
  old `dryRun` flag, which gated only `exec` while every write still hit
  disk. A `render` ctx is meant for a scratch dir the caller owns: writes
  land there, `exec` (so `bun add` and upstream generators) is pushed onto
  `ctx.recorded` instead of run, and package.json helpers create a missing
  workspace manifest. Since nothing is installed there, `CtxOptions.dependencyDir`
  (the project being rendered) makes `read`/`exists`/`resolve` of a path under
  `node_modules/` fall back to that project's install, so a module that reads
  an installed package's template or version (e.g. `cloudflare-workers`'
  OpenNext templates) renders. `cliVersion` is stamped into the manifest on save;
  `log` injects a `Logger`. `CtxOptions.files` (a `FileOptionsByPath`,
  what the CLI reads from `anbase.config.ts` `upgrade.files`) and
  `CtxOptions.fileDefaults` (`upgrade.layout`/`upgrade.newKeys`) lay out
  every write to a file whose entry sets a `layout`: `write`, `seed`, and
  the file after each package.json, env and compose helper and after
  `bunAdd`/`bunAddDev`/`bunRemove` (bun keeps the indentation but writes
  LF), through the format's `KeyEditor.layout`. With no entry, or `format: "text"`, the
  bytes are what the module wrote; content that does not parse as the
  format is written as it is, with a `warn` (`<path> does not parse as
  json, so its configured layout was not applied.`; a layout the format
  refuses, such as a tab for YAML, logs `<path>: its configured layout
  could not be applied to a yaml file (edit-failed; ...)`). `ctx.fileOptions(path)`
  returns the entry for a module that wants it (`{}` when none).
  `ctx.laidOut(path, text)` returns `text` as `write` would put it on disk
  at `path` (unchanged when no layout applies, or when the layout cannot
  be applied; it never logs). A module that rewrites or deletes a file only
  while it still reads what the module generated asks
  `readsAsGenerated(ctx, path, current, [generated, ...])`, never compares
  with the raw render: under a project-wide `upgrade.layout` (say `eol:
  "\r\n"`) the file on disk is the laid-out text. It lays out both sides
  in the current layout, so a file written before a layout was set, or in
  an earlier one, still counts as unedited, and an edited value never
  does. Pass the
  same map to a render (`renderProject({ files })`, `planUpgrade({
  patchFiles })`) so the render matches what the module wrote.
- `ctx.ledger` / `FileLedger` / `FILE_TOUCH_OPS` (keyed: `FILE_TOUCH_OP`) / `applyTouches` - every
  Ctx file op is recorded as a touch. The runner folds each module's
  touches into `manifest.files` after it applies: a whole-file `write` is
  `owned`; a `write` after a `read` of the same path keeps the file's
  existing kind or is `patched` when the file came from elsewhere; every
  helper edit (`patchPkg`, `bunAdd`, `addEnv`, compose, `addImport`) is
  `patched`, and `patched` is sticky; `ctx.seed` is `seeded`, stickier
  still (a kind only moves `owned` -> `patched` -> `seeded`, see
  `strictestKind`). Files an `exec` creates are not recorded at all.
- `ctx.seed(path, content)` - the API for a project-owned extension point:
  writes `content` only when `path` is absent (on `disk` and in a render)
  and records the file as `seeded`, the project's from then on. An existing
  file the manifest does not record yet is kept as it is and recorded
  `seeded` with `adopted: true` (ledger op `adopt`): it was the project's
  before anbase named the path, so anbase never deletes it. It throws
  `SeedConflictError` (`.path`, `.kind`) when the manifest already records
  the path as `owned` or `patched`. A module adds an extension point with
  one call and no runner change:

  ```ts
  async apply(ctx) {
    const barrel = `import { appRoutes } from "./app";\nexport const routes = [appRoutes];\n`;
    if (!(await ctx.exists("src/routes/index.ts"))) {
      await ctx.write("src/routes/index.ts", barrel);
    }
    await ctx.seed("src/routes/app.ts", "export const appRoutes = {};\n");
  },
  ```

  The owned barrel imports the seeded file, so template fixes keep reaching
  the barrel while the project's code lives in a file anbase never
  re-renders, merges or stores a base for.
- `run(ctx, modules, opts?)` / `RunOptions` / `FormatterCommand` - validates
  requires/conflicts, topo-sorts, prompts for every module first, then
  applies each and saves the manifest after every module (crash-resume).
  `skipApplied` skips manifest-recorded modules; `forceIds` re-applies
  specific ids using their recorded answers. `formatter` is an injected
  post-apply pass (`{ command, args, onlyIfExists? }`) - omit it and no
  formatting runs; the CLI injects a biome default. `resolveModule` supplies
  definitions for manifest modules not in this run, which sibling hooks need.
  `onCommit` (optional) is called after each apply and each sibling hook
  with a `RunCommit`: `modules` (the module that acted, then the sibling a
  hook reacted to), the file `touches` it made and the `commands` a
  `render` ctx recorded meanwhile (empty on `disk`).
  A run is atomic for the module the caller asked for, never for its
  `requires` chain: a prerequisite pulled in transitively can apply and
  persist to the manifest before the module the caller actually named then
  fails. `ModuleApplyError.appliedThisRun` names every module this run
  already committed before the one that failed, so a caller can report that
  the tree moved rather than implying nothing did. On a `disk` ctx the
  managed run ends (after the formatter) by writing each touched `owned` file to
  `.anbase/base/<path>` (`BASE_DIR`, `readBase`/`writeBase`) - unless the
  user had edited that file before this run changed it, in which case the
  old base is kept so the user's edit never becomes the ancestor. A touched
  `patched` file keeps the base `upgrade --apply` stored (a later `add` of
  another module no longer deletes it); a `seeded` file has none. A run that
  fails partway still stores the bases of what the modules recorded before
  the failure wrote (without the formatter pass), so `init --force` or an
  `add` that resumes, and skips those modules, leaves no file without a
  base for `anbase upgrade` to report as `drift`.
- `revert(ctx, module, opts?)` / `RevertOptions` - unwires observers via
  `onSiblingReverted` first (while the module is still on disk), then runs
  `module.revert` with the answers read back from the manifest and forgets
  the entry, dropping deleted files from `manifest.files` and their bases.
  `RevertOptions.seededPaths` (`SeededPaths`: `deletable`, `kept`) names
  the module's seeded files; it defaults to `recordedSeededPaths(manifest,
  id)`, which a create-once manifest has none of, so pass
  `ownershipPolicyOf(manifest).seededPaths(...)` there.
  `RevertOptions.seeded` (`SEEDED_REMOVALS`, `SEEDED_REMOVAL`: `keep`, the
  `DEFAULT_SEEDED_REMOVAL`, or `delete`) decides the module's seeded files:
  `keep` puts back any the revert deleted (a `deleteDir` of the module's
  tree) as untracked project files, `delete` removes the ones anbase created
  and still puts back the `kept` ones (adopted files: `isAdopted(manifest,
  path)`; every seeded file in a create-once project). Either way
  they leave the manifest. `seededFilesOf(manifest, moduleId)` lists them;
  `filesOfKind(manifest, kind)` lists any kind (`FILE_KIND.seeded`, ...).
  When `module.revert` throws, the seeded files it deleted are put back and
  the manifest is left untouched, so the entry survives for a retry.
- `topoSort` / `checkRequires` / `checkConflicts` / `checkObserves` /
  `findDependents` - the pure graph helpers, plus the error classes
  `CycleError`, `MissingDependencyError`, `ConflictError`,
  `ModuleApplyError`, `ModuleRevertError`, `ModuleNotRemovableError`,
  `ModuleHookError`, `ModuleObservesMissingError`. (`ModuleDependentsExistError`
  is gone: nothing threw it. Check dependents with `findDependents` before
  calling `revert`.)
- `MANIFEST_PATH` (`.anbase/manifest.json`), `MANIFEST_VERSION`,
  `readManifest` / `writeManifest` / `newManifest` / `recordModule` /
  `forgetModule` / `manifestFile`, `ManifestShapeError` /
  `ManifestVersionError` - the manifest: project identity plus one
  `{ version, appliedAt, answers? }` entry per applied module.
  `recordModule` always records the answers a module was applied with, `{}`
  included (the runner passes `{}` when none were given); a missing
  `answers` marks a manifest written before answers were recorded. Version 2
  adds `cliVersion` and `files: Record<path, { module, kind }>` with
  `FILE_KINDS` (`owned`: written whole and merged on upgrade; `patched`:
  module edits over foreign content, compared key by key; `seeded`: written
  once, then the project's), via `recordFile` / `forgetFile`. A v1
  manifest reads as v2 with `files: {}`. `MANIFEST_VERSION` (4) is the
  highest version this package reads; the version written follows the
  manifest's ownership mode (`MANIFEST_SHAPES`, below).
- `manifest.resources` (`Record<name, ResourceEntry>`, optional) - what a
  generator wrote, by name: `{ generator, version, generatedAt, answers }`
  (`ResourceEntry`, `parseResourceEntry`, `RESOURCE_RECORD_NAME`: a letter,
  then letters and digits). `anbase generate resource` records one per
  resource. A non-empty section writes the manifest at
  `RESOURCES_MANIFEST_VERSION` (4), one above the version 3 that `ejected`
  and create-once manifests use and every earlier CLI reads, so an older
  CLI refuses it (`ManifestVersionError`) instead of parsing it and
  dropping the records on its next write. `MANIFEST_VERSION` is now 4. A
  malformed entry or name is a `ManifestShapeError`.
- Ownership modes: `OWNERSHIP_MODES` (`create-once`, `managed`; keyed
  `OWNERSHIP_MODE`), recorded as `manifest.ownership`.
  `OWNERSHIP_DEFAULTS.recorded` (`managed`) is what an absent field means,
  so every manifest written before the field keeps working unchanged;
  `OWNERSHIP_DEFAULTS.created` (`create-once`) is what `anbase init` writes
  (`CtxOptions.ownership` / `newManifest({ ownership })`; an existing
  manifest keeps its own mode). `ownershipOf(manifest)` resolves it.

  | Mode | Written as | Per-file record | `.anbase/base` | `anbase upgrade` |
  |---|---|---|---|---|
  | `managed` | version 2, `files`, no `ownership` field (byte for byte as before) | `owned`/`patched`/`seeded` | kept in step | renders and merges templates |
  | `create-once` | version 3, `"ownership": "create-once"`, no `files` | none | never written | records versions, raises ranges, lists `changes` |

  Every mode-dependent behaviour is one `OwnershipPolicy` (port) selected
  by `ownershipPolicyOf(manifest)` / `ownershipPolicy(mode)`, one adapter
  per mode: `record(manifest, moduleId, touches)` (managed: `applyTouches`;
  create-once: nothing), `syncBases(ctx, touches)` (managed: the base
  snapshot below; create-once: nothing) and `seededPaths(lookup)` (a
  module's seeded files for a removal: managed reads the record;
  create-once renders the manifest with `renderProject` and keeps every
  seeded path, since it cannot tell a file it seeded from one the project
  had there). The runner selects the policy once per `run`/`revert`. An
  older CLI (manifest version 2) refuses a create-once manifest with
  `ManifestVersionError`.
- `planCreateOnceConversion(cwd, manifest)` / `convertToCreateOnce(cwd,
  manifest)` / `CreateOnceConversion` - the one-time move of a managed
  project: the plan counts the recorded files by kind and the stored bases
  and lists owned or patched files still holding an upgrade's inline
  conflict markers (`hasConflictMarkers(text)`, the `<<<<<<< local` /
  `>>>>>>> anbase` lines the git merger writes); `done` once there is
  nothing left. The conversion deletes `.anbase/base`, then writes the
  manifest create-once with no `files`; modules, versions, answers, scope
  and pins stay, and no project file is touched. It is safe to run again
  after a partial run.
- `Module.changes` / `ModuleChange` / `MODULE_CHANGE_KINDS` (`note`) /
  `UpgradeNote` (`{ kind: "note", version, summary, steps? }`) - template
  changes a create-once project takes by hand. `pendingChanges(modules,
  manifest, only?)` returns `PendingChange`s (`{ module, recorded, change
  }`) whose `version` is above the recorded module version and at most the
  module's own, by module then version; a recorded version that is not a
  version counts as older than every change, and a malformed change throws
  `ModuleChangeShapeError` naming the module. `reportChange(change)` gives
  `{ summary, nextSteps }`; `applyChange(change, ctx)` runs on `anbase
  upgrade --apply` and does nothing for a note. Delivery is a port
  (`ModuleChangeHandler`, one adapter per kind), so a codemod kind lands as
  a new `MODULE_CHANGE_KINDS` entry and one adapter, with no change to the
  callers:

  ```ts
  export default {
    id: "extra",
    version: "0.3.0",
    changes: [
      {
        kind: "note",
        version: "0.3.0",
        summary: "The client moved to src/lib/extra-client.ts",
        steps: ["Move src/extra.ts to src/lib/extra-client.ts and update its imports"],
      },
    ],
    // ...
  };
  ```
- `ctx.warn({ code, message, hint? })` / `ctx.warnings` / `ModuleWarning` /
  `ModuleWarningSink` / `WARNING_CODE_PATTERN` / `InvalidWarningCodeError` /
  `SCAFFOLD_WARNING_CODES` (keyed: `SCAFFOLD_WARNING_CODE`) /
  `distinctWarnings` / `includesWarning` / `assertWarningCode` - a warning a
  module wants the person or agent running it to see, that does not stop
  the run (a file left untouched, a step to take by hand). `warn` logs
  `message` through `ctx.log.warn`, exactly as a plain warning always
  printed, and records the warning in `ctx.warnings`, which the CLI returns
  as `data.warnings` in `anbase add --json` and `anbase upgrade --json`. A
  repeat of a code and message is recorded and logged once.
  `CtxOptions.onWarning` receives each warning as it is recorded. `code` is
  the module's own stable word, matching `WARNING_CODE_PATTERN`
  (`^[A-Z][A-Z0-9_]*$`, e.g. `EXTRA_STEP`); start it with the module id
  in capitals so it never collides with anbase's codes. Any other code
  throws `InvalidWarningCodeError` (`.warningCode`; the CLI reports it as
  `MODULE_INVALID`, also when the runner wrapped it).
  `hint` is the next action, for a caller reading the structured result; it
  is not printed. The scaffold records two codes of its own:
  `LAYOUT_NOT_APPLIED` (a configured `layout` could not be applied to a
  write) and `FORMAT_FAILED` (the post-apply formatter failed), each with
  its hint in `SCAFFOLD_WARNING_HINTS`. Each `RunCommit` carries the
  `warnings` first recorded during that apply or hook, and each
  `UpgradeHook` those its `upgrade.plan` recorded, so a caller can tell
  which module warned. `onWarning` is also an option of
  `dryRunModules`, `renderProject` (with `log`), `createProjectView`,
  `planUpgrade` (called for each warning `UpgradePlan.warnings` reports:
  the checks' and the render's of the modules the plan covers, never the
  recorded-answers ancestor's; `planUpgrade` logs none itself) and
  `applyUpgrade`. `withoutWarnings(log)` is `log` with `warn` dropped,
  for a caller that prints the recorded warnings itself. A
  `ProjectView` has `warn` and `warnings` too, so an `upgrade.plan` check
  warns the same way. Use `warn` instead of `ctx.log.warn` for anything a
  caller should act on; `ctx.log.warn` still prints, but no result lists it.

  ```ts
  apply: async (ctx) => {
    if (!(await ctx.exists("src/routes/index.ts"))) {
      ctx.warn({
        code: "EXTRA_ROUTES_UNMOUNTED",
        message: "extra: src/routes/index.ts is missing; mount extraRoutes by hand.",
        hint: "Add .use(extraRoutes) to the app's routes.",
      });
    }
  },
  ```
- `dryRunModules({ cwd, manifest, modules, run?, files?, fileDefaults?,
  skippedDirs? })` / `DryRun` - runs modules against a temporary copy of the
  project (minus `DRY_RUN_SKIPPED_DIRS`: `node_modules`, `.git`, `.next`,
  `.open-next`, `.turbo`, `.wrangler`, `.terraform`, `volumes`; installed
  packages are read from the project) through a `render` ctx, so nothing in
  the project is written and no command runs. It returns `files`
  (`{ path, change, modules, seeded }`, `change` one of `DRY_RUN_CHANGES`:
  `create`, `update`, `delete`, unchanged files left out), `installs`
  (every `bun add`, as `PendingInstall`s), `commands` (every other command,
  with its workspace), the `manifest` the run would write and the
  `warnings` its modules recorded. A
  `package.json` edit a `bun add` makes shows under `installs`, not
  `files`, and files a skipped command would generate (a drizzle-kit
  migration, create-next-app's app) are not listed.
- `renderProject({ manifest, modules, format?, projectDir?, files?, fileDefaults? })` / `Render` /
  `RenderMissingModuleError` - applies every manifest module with its
  recorded answers into a fresh temp dir through a `render` ctx, then runs
  `format(dir)`. `render.commits` is every `RunCommit` of that run, in
  order; `modulesByPath(commits)` maps each written path to the modules
  whose apply or sibling hook wrote it. Call `dispose()` when done.
- `TemplateMerger` / `createMerger(kind)` / `MERGER_KINDS` (`git`) /
  `createGitMerger` / `MergeError` - the merge port. `merge({ local, base,
  other })` returns `{ content, conflicts }`; `diff(local, other, path)` a
  unified diff. The git adapter runs `git merge-file -p -L local -L base -L
  anbase` (exit 0 clean, 1-127 the conflict count, above 127 an error) and
  `git diff --no-index`.
- `planUpgrade(opts)` / `applyUpgrade(opts)` / `UPGRADE_STATUSES` (keyed:
  `UPGRADE_STATUS`) /
  `UpgradePlan` / `UpgradeFile` - the engine behind `anbase upgrade`:
  `planUpgrade` renders, classifies each `owned` file (`unchanged`,
  `fast-forward`, `merged`, `conflict`, `new`, `drift`) and writes nothing
  to the project; `applyUpgrade` writes the planned files and bases and
  folds the render's file kinds into the manifest. `PlanUpgradeOptions`
  also takes `answers` (per-module, merged over each applied module's
  recorded answers for the render with `mergeRecordedAnswers`, below),
  `patchFiles` (a `FileOptionsByPath`: per path, a `PatchFileOptions`
  overriding the format, layout and new-key placement its name implies;
  see "The patch port"; the render ctx gets it as `files`, so the render
  lays files out the way the project's module writes did), `scope` (render with this scope instead
  of the manifest's; throws `InvalidScopeError` when invalid) and
  `scopeRewrite` (a `ScopeRewrite` for how old-scope text is rewritten
  before comparing, default `rescope`). With a new scope, a local file that
  differs from the render only by the old scope is a `fast-forward`. The
  plan carries `scope`, the merged `answers` and `staleScope` (patched files
  still mentioning the old scope); `applyUpgrade` records scope and answers
  in the manifest, and passes its own `patchFiles` to the ctx the modules'
  `upgrade.apply` steps write through. `PlanUpgradeOptions.cliVersion` is the running CLI's
  version: a `reconstructed` ancestor (below) needs the manifest to record
  this same version, since a render also reads CLI-wide inputs (pinned
  package versions, ports, shared helpers); without it the plan falls back
  to `recorded-answers`.
  - Owned files merge line by line (`git merge-file`). When that conflicts
    and the file is a key format (by name, or `patchFiles`), the upgrade
    retries it key by key against its stored base, with the same editors
    and `mergeKeyTexts` as patched files: different keys changed next to each other (the project's
    `vars` and anbase's new `services` at the end of one `env.<e>` block)
    come out `merged`, the project's comments kept. New keys go where the
    render has them (`placedEdits`, below), unless `patchFiles` sets
    `newKeys: "end"`. The
    retry is used only when the template's change is pure key values: its
    own key changes, replayed on the stored base, must give the render back
    byte for byte. A comment the template added or removed, a key order it
    changed, or a value it reformatted fails that check, and the line
    conflict stands, so the retry never drops a template change and
    advances the base. It also stands when either side does not parse, a
    key conflicts, or an edit cannot be made exactly.
  - `mergeRecordedAnswers(manifest, passed, { unrecorded? })`: each module
    in `passed` the manifest records, with the passed answers merged over
    its recorded ones key by key (a passed key replaces only that key).
    Modules the manifest does not record are left out; `unrecorded(id)`
    stands in for a module recorded without answers (an older manifest),
    none by default. `planUpgrade` and the CLI's `add --force` both use it.
  - Module filter: `only` limits owned and seeded files. With `wiring`
    (default `true`) it also covers every applied module that `observes` a
    named one, and any file a covered module's apply or sibling hook wrote
    in the render, whoever owns it (`upgradeScope(input)` /
    `UpgradeScope`: `modules`, `covers(path, owner)`). `wiring: false`
    covers the named modules' own files only.
  - Versions: `plan.versions` is each covered module's version in this
    render (`coveredVersions`): every applied module without `only`, the
    covered ones with it. `applyUpgrade` records them in the manifest, so a
    later upgrade with the same CLI can reconstruct an ancestor.
  - Module hooks: `plan.hooks` (`UpgradeHook`: `module`, `steps`, `apply`)
    holds every applied module's `upgrade` step in `requires` order, never
    filtered by `only`. `planUpgrade` runs each `upgrade.plan` first, before
    rendering, and throws `UpgradeRefusedError` (`.moduleId`, `.cause`)
    when one refuses. `applyUpgrade` runs them last (`runUpgradeHooks`, on
    a `disk` ctx with `ApplyUpgradeOptions.exec`/`log`; each warning they
    record goes to `ApplyUpgradeOptions.onWarning`), after the manifest
    and installs, recording the files they write like an apply does; a
    failure throws `UpgradeHookError` (`.moduleId`, `.cause`) with
    everything before it written. A module that throws while the plan
    renders (its apply or a sibling hook refusing an answer) is a refusal
    too: `UpgradeRefusedError` with that module's id and the original
    error as `.cause`, before anything is written.
  - Dropped files: `plan.dropped` (`DroppedFile`: `path`, `module`,
    `status`) lists the `owned` files the manifest records that the
    upgrade's render does not produce, for modules this run loaded and the
    manifest records. One the render with only the recorded answers still
    produces (an answer change dropped it) may be deleted. One no render
    produces may be deleted only when its module declares
    `Module.dropsUnrendered` (every owned file it writes comes out of its
    render, so a template change dropped it); otherwise it is listed only
    while edited, missing or without a base, and never deleted, since a
    module may write files only on a `disk` ctx (a migration after `exec`).
    `dropsUnrendered` applies only while the running module's `version` is
    at least the one the manifest records for it (`Bun.semver.order`); an
    older module lists such a file as `edited`.
    `DROPPED_STATUSES` (keyed `DROPPED_STATUS`): `delete` (a regular file
    equal to its stored base, scope rewrite applied, with `content` as the
    plan read it: re-read before deleting, then deleted with its base, its
    manifest entry and any directory left empty up to the project root),
    `edited` (differs, no stored base, not a regular file per `lstat` so
    never read or deleted through, or dropped by a newer module version:
    left on disk and in the manifest, listed on every upgrade), `missing`
    (already gone: base and entry dropped), `kept` (`--keep <path>` names
    it, which then counts as settled in `unmatchedResolutions`: left on
    disk, base and entry dropped) and `renamed` (`sameAs` names the rendered
    path it is the same file as: equal `dev:ino` with any rendered path that
    exists, or the same path after case and Unicode (NFC) folding when
    neither exists: only the entry is dropped, and the old base unless it is
    the new path's too). `plan.droppedOutsideFilter` holds the ones `only`
    leaves out; nothing acts on them. `plan.keepNoops` lists `--keep` paths
    naming an owned file anbase would not delete anyway, accepted rather
    than unmatched. `applyUpgrade` settles dropped files before writing any
    other file, and a file it cannot delete (or that changed since the plan)
    stays tracked: the rest of the apply runs, then it throws
    `DroppedDeleteError` (`.failures`: `path`, `reason`; `.after`: an error
    the rest of the apply threw, also named in the message).
    `Module.retainsDropped?(path, answers)` returning true keeps a path out
    of the list altogether, for a file whose deletion has effects outside
    the tree; the CLI's `terraform` module retains every file, since a root
    the answers stop generating may still hold live resources in its state.
  - Patched files: `plan.patched` holds one `PatchedFile` per patched file,
    never filtered by `only`: `format`, `status` (`PATCH_STATUSES`, keyed
    `PATCH_STATUS`: `unchanged`/`patch`/`conflict`), `changes` (`KeyChange`:
    `path`, `op` from `KEY_CHANGE_OPS` (keyed `KEY_CHANGE_OP`)
    `add`/`update`/`remove`/`conflict`, `next`, `local`; a change over a key
    the render dropped (a `remove`, or a conflict over one) carries
    `removal: true` and no `next`, see `isRemoval`),
    `write` (what `--apply` writes; for a key-format conflict, the safe and
    taken changes only), `diff` (a text file's unified diff), `base` (stored
    as the next ancestor on apply: the render, except that a key kept with
    no true ancestor stores the local value), `resolution` (the whole-file
    `--keep`/`--take` a text or deleted file used), `blocked` (a conflict
    nothing settled) and `ancestor` (compared against a `stored` or
    `reconstructed` base, not a guess). `plan.unrendered`
    (`UnrenderedPatch`: `path`, `module`, `ancestor`) is every other
    `patched` manifest entry: files the render does not produce (an
    upstream generator's output the render never runs), never compared or
    written, listed so a report accounts for every patched entry.
  - Resolutions: `PlanUpgradeOptions.keep` / `.take` take `<path>` or
    `<path>:<key>` strings (`parseResolutionTarget`; the first `:` starts
    the key, written as `formatKeyPath` prints it). `RESOLUTIONS` is
    `keep`/`take`. A whole-file target settles every conflict in the file;
    a key-level `take` settles that key's conflict; a key-level `keep`
    settles any change to that key (it also declines an `add` or `update`).
    Each settled `KeyChange` carries its `resolution`. Naming one target
    with both throws `ResolutionTargetError` (`groupResolutions`), and
    `plan.unmatchedResolutions` lists targets that settled nothing.
  - Seeded files: `plan.seeded` (`SeededFile`: `path`, `module`, `status`
    from `SEEDED_STATUSES`/`SEEDED_STATUS`, `adopted`) is limited by `only`
    like owned files. `present` is never compared or written (at a path the
    manifest did not record, `adopted` is true and apply records it so),
    `new` (the render seeds a file the project never had) is written once
    on apply, `missing` (recorded, then deleted by the project) stays
    deleted.
  - `plan.installs` (`PendingInstall`: `workspace`, `dev`, `specs`) are the
    `bun add` calls the render recorded whose packages that workspace's
    `package.json` lacks.
  - `plan.bumps` (`PendingBump`: `workspace`, `name`, `declared`,
    `minimum`, `range`, `modules`, `pinned`, `reason?`) are declared ranges
    below the minimum a rendered `bun add` uses, for packages in
    `PlanUpgradeOptions.bumpScopes` (e.g. `["@acme"]`; none by default),
    merged with the floor bumps of every recorded module (`reason` set; see
    "Package floors" below), checked in `PlanUpgradeOptions.floorWorkspaces`
    (default: the root and every workspace the render installs into). A
    floor bump is a bump, not an install, so a package the workspace
    already declares is raised, never dropped. A floor it cannot compare
    adds a `FLOOR_UNCHECKED` warning to `plan.warnings`. Never filtered by
    `only`.
  - Pins: `PlanUpgradeOptions.pinned` (default: the manifest's `pinned`,
    a list of package names the project keeps at its own range) marks
    those bumps `pinned: true`; `plan.pinned` is the list `applyUpgrade`
    records (the field is dropped when empty). `readManifest` refuses a
    `pinned` entry that is not a valid npm package name
    (`isPackageName`, exported); which scopes may be pinned is the
    caller's rule, since scaffold knows no scope (the CLI allows its bump
    scopes only).
  - `blockedPatches(plan)` is every patched file with `blocked` set.
    `applyUpgrade` throws `UpgradeBlockedError` (`.paths`) while it is
    non-empty, before writing anything. Otherwise it writes patched files and
    their bases, runs `formatWritten` (`WrittenFormatter`, `(cwd, paths)`)
    over the patched files it rewrote, writes owned files and the manifest,
    (recording `plan.answers`, `plan.versions` and the scope), then runs
    the bumps (unless `ApplyUpgradeOptions.bump` is `false`; re-checked
    first with `refreshBumps`, one `bun add` per workspace) and the installs
    through `exec` (`UpgradeExec`, default spawns `INSTALL_COMMAND` with
    `installArgs(install)`). With bumps on, it then re-reads the
    workspaces and throws `FloorUnmetError` (`.unmet`, the bumps still
    pending; `.dropped`, files it also failed to delete in the same run, so
    the floor's failure is never hidden behind `DroppedDeleteError`) when a
    module's floor is still unmet, before the upgrade hooks run; the files
    and manifest are already written.
- Range bumps (`src/range-bumps.ts`): `rangeFloor(range)` returns
  `{ operator, version }` for a single range whose operator is in
  `RANGE_OPERATORS` (`""` exact, `^`, `~`, `>=`, `=`), `null` for anything
  else (`workspace:*`, `catalog:`, `latest`, a union, a URL).
  `pendingBumps({ commits, renderDir, cwd, scopes })` reads the render's
  `bun add` specs per workspace, keeps the highest minimum per in-scope
  package, and returns a bump for each one the workspace declares (in any
  dependency group) with a lower floor, keeping the declared operator
  (`0.12.1` -> `0.13.0`, `~0.12.1` -> `~0.13.0`). It never lowers a range,
  and skips a package the workspace lacks (an install) or declares without
  a floor. `pinned` (optional) marks the named packages' bumps `pinned`.
  `planRangeBumps({ cwd, manifest, modules, scopes, pinned? })` (pins
  default to `manifest.pinned`) renders the manifest's modules and returns
  the same list; floors are not in it (`checkFloors`, which needs no
  render, so a failed render never hides one) (the CLI's `add` passes the
  already-applied part of a `requires` closure, `doctor` the whole
  manifest). `refreshBumps(cwd, bumps)` (a floor bump re-reads every
  dependency group) recomputes them against the
  workspaces as they are now, dropping one something already raised, and
  `bumpInstalls(bumps)` groups the unpinned ones into one `PendingInstall` per
  workspace (Bun rewrites an entry in the group that already lists it).
- Package floors (`src/package-floors.ts`): `Module.floors` /
  `PackageFloor` (`{ name, minimum, reason }`: an exact package name, a
  version such as `1.7.7`, and why, e.g. an advisory id) - the lowest
  version of a package a module requires a project to declare, whatever
  range it installs. Unlike a scope bump it is not read from the render, so
  it holds for a package the module installs at exactly the version the
  workspace already resolves, and for one the module skips because the
  workspace declares it.
  - `declaredFloors(modules)` returns every `ModuleFloor` (`{ module, floor
    }`); `moduleFloors(modules, manifest)` only those of recorded modules.
    Both throw `ModuleFloorShapeError` (`.moduleId`; the CLI reports
    `MODULE_INVALID`) on a bad name, a minimum that is not a version, or an
    empty reason.
  - `checkFloors({ cwd, workspaces, floors })` returns a `FloorCheck`:
    `bumps`, one per listed workspace whose installing groups
    (`FLOOR_GROUPS`: `dependencies`, `devDependencies`,
    `optionalDependencies`; never `peerDependencies`) declare a floored
    package with a plain lowest version below the highest floor for it (the
    lowest readable group counts; an unreadable one never hides it), keeping
    that group's operator, `reason` set and `pinned: false` (a pin never
    holds a range below a floor). A package in more than one installing
    group gets `byHand` (the groups): `bumpInstalls` never runs it, since
    `bun add` rewrites one group only and can lower another, so `--apply`
    reports it unmet. Also `unreadable` (`UnreadableWorkspace`: a
    `package.json` that would not parse, so nothing was checked there) and
    `unchecked`
    (`UncheckedFloor`: `workspace`, `name`, `declared`, `minimum`,
    `modules`, `reason`), each group whose range has no plain lowest version
    (`catalog:`, a union, `1.7.x`, an `npm:` alias), which
    `uncheckedFloorWarning(floor)` turns into a `FLOOR_UNCHECKED`
    `ModuleWarning`; `floorCheckWarnings(check)` gives every warning of a
    check, unreadable workspaces included. Equal floors join their modules and reasons (`; `). A
    workspace whose `package.json` leads out of the project
    (`assertInsideProject`) is skipped; a package the workspace does not
    declare is never installed.
  - `mergeBumps(...lists)` keeps one bump per workspace and package: a
    floor's bump merged with an import bump stays a floor bump (its `reason`,
    both modules, the higher minimum), and gives way to the floor alone when
    the import bump is pinned; two of a kind keep the higher minimum.
    `isFloorBump(bump)` is `reason !== undefined`; `unmetFloors(cwd, bumps)`
    re-reads the workspaces and returns the floor bumps still pending
    (below, or now unreadable), which `FloorUnmetError` carries.
  - `SCAFFOLD_WARNING_CODES` gains `FLOOR_UNCHECKED` and
    `FLOOR_WORKSPACES_UNLISTED` (for a caller that could not list the
    workspaces and fell back to the root), each with its hint.

  ```ts
  export default {
    id: "extra",
    floors: [{ name: "some-lib", minimum: "2.4.1", reason: "security: CVE-2026-0001" }],
    // ...
  };
  ```
- The patch port (`src/patch/`): `PatchAdapter` (`format`, `plan(sides)`
  returning a `PatchOutcome`), chosen by `selectPatchAdapter(path,
  options?)` over `PATCH_FORMATS` (keyed `PATCH_FORMAT`: every
  `KEY_FORMATS` entry plus `text`; `patchFormatOf(path, options?)` is
  `options.format`, else `keyFormatOf(path)`, anything else is `text`).
  `PatchFileOptions` is `{ format?, layout?, newKeys? }` (project-wide
  `FileDefaults`, `{ layout?, newKeys? }` from `FILE_DEFAULT_FIELDS`, sit
  under every file's own entry): `format` reads the file as
  another `PATCH_FORMATS` entry (`jsonc` for a `tsconfig.json` with
  comments, which by name is strict `json` and falls back to text; `text`
  to never edit its keys), `layout` is the `KeyLayout` of the whole file
  whenever anbase writes it (each field left out is read from the file),
  and `newKeys` (`NEW_KEY_PLACEMENTS`, keyed `NEW_KEY_PLACEMENT`: `render`,
  the `DEFAULT_NEW_KEY_PLACEMENT`, or `end`) is where the upgrade's key
  merge puts a key the template added. `FileOptionsByPath` maps paths to
  them, and `fileOptionsFor(files, path, defaults?)` reads one: an own entry
  only, over `defaults` field by field (and inside `layout`), with a
  default tab indent dropped for a YAML file. `ProjectFileOptions` (`{
  patchFiles?, fileDefaults? }`) is what `PlanUpgradeOptions` and
  `ApplyUpgradeOptions` extend.
  `PATCH_FILE_OPTION_FIELDS` and `KEY_LAYOUT_FIELDS` list their fields for
  a caller validating them from config. `planUpgrade` takes
  them per path as `PlanUpgradeOptions.patchFiles`; the CLI reads them from
  `anbase.config.ts` (`upgrade.files`, see `anbase-cli`). Every key format goes through one adapter that calls the
  structured-edit layer below (`mergeKeyTexts`, then `editor.apply` with
  `placedEdits` over the applied changes, or `editOf` for each with
  `newKeys: "end"`), so a new key format needs no patch code. A key format whose text does not parse, or whose edit the editor
  refuses (`KeyEditError`), falls back to the text adapter: a file is never
  written half-edited by the key editor, and a text merge is checked only
  to still parse as the format. The base's text is passed as `origin`, so a
  removed key takes only the comment lines anbase wrote above it. A key the render dropped is removed only against a true
  ancestor (`isAncestor`) that has it, while the local value still equals
  it; otherwise it is a conflict `--keep`/`--take` settle. The base
  a file is compared against is a `PatchBase` from `PATCH_BASE_SOURCES` (keyed `PATCH_BASE_SOURCE`):
  `stored` (the render the last `--apply` saved, a true ancestor),
  `reconstructed` (no stored render, but the manifest records this CLI's
  version and every module is at its recorded version with recorded
  answers, so today's render with those
  answers is exactly what the project got: also a true ancestor, see
  `isAncestor`) or `recorded-answers` (today's render with the manifest's
  answers when a module moved since, which only proves a local value equal
  to it was never edited). Only the current CLI's templates can be
  rendered, so an older module version is never replayed.
  `PatchSides.resolutions` (`FileResolutions`, `NO_RESOLUTIONS`) carries the
  file's `--keep`/`--take` choices into the adapter. `formatKeyPath(path)`
  prints a key path (`exports["./sent-links"]`, `scripts.dev`).
- Structured edits (`src/edit/`), usable on their own by a codemod or a
  migration: nothing here reads the manifest, a base or the upgrade runner.
  - Formats: `KEY_FORMATS` (keyed `KEY_FORMAT`): `json`, `jsonc`, `env`,
    `yaml`. `keyFormatOf(path)` maps `.json`, `.jsonc`, `.env*`,
    `.yaml`/`.yml` (null for anything else).
  - Editors: `selectKeyEditor(format, { serialize?, layout? })` returns a
    `KeyEditor` (`format`, `parse(text)` to a `KeyTree` or null,
    `apply(text, edits, options?)`, `layout(text, layout)`: the whole
    document in that layout, every key and value kept and comments kept
    (YAML re-serializes, so comment spacing can change, hex escapes change
    case and folded values can join); verified like an edit; `keys(text,
    parent)`: the object's keys in text order, which `placedEdits` places
    by; `trailingComments?(text)`: the comment ending each key's line, by
    `JSON.stringify` of its path, `jsonc` only). `isYamlIndent(indent)`
    (spaces only) and `TAB_INDENT` are the shared indentation rules the
    YAML adapter, `fileOptionsFor` and the CLI's config parser use. `keyEditorFor(path, { format?,
    serialize?, layout? })` picks the format from the name unless `format`
    is given (read a commented `tsconfig.json` with `format: "jsonc"`; by
    name it is strict `json` and does not parse), and writes a
    `package.json` in `serializePkg` order unless `serialize` is given.
  - Edits: `KeyEdit`s (`KEY_EDIT_KINDS`: `set`/`remove`), built with
    `setEdit(path, value, position?)` / `removeEdit(path)`; a path
    (`KeyPath`, segments `KeySegment`) is object keys from the root, and an
    env path is exactly one key.
  - Index paths: a number segment steps into an array item, so one item's
    field changes and every other item, with the comments and layout around
    it, stays (`json`, `jsonc`, `yaml`; `env` refuses it as `invalid-path`):

    ```ts
    const editor = selectKeyEditor("jsonc");
    applyKeyEdits(editor, text, [
      setEdit(["send_email", 1, "remote"], false), // one field of item 1
      removeEdit(["send_email", 0]), // the items after it move up one index
      setEdit(["send_email", 1], { name: "MAILER" }), // set at the length appends
    ]);
    ```

    | Edit | Effect |
    |---|---|
    | `setEdit([..., i, key], v)` | sets a field inside item `i`, like any object key |
    | `setEdit([..., i], v)`, `i` below the length | replaces item `i` whole (comments inside it go) |
    | `setEdit([..., i], v)`, `i` equal to the length | appends an item; after a line ending in a comment it goes on a line of its own |
    | `removeEdit([..., i])` | removes the item with its own lines and the comment lines above it; later edits address the shifted indices; an array left empty is written `[]` |
    | an index past the length, negative or fractional, into an object, or into an array the text lacks | refused with `invalid-path`: an array is never made up |

    Edits apply in order, so remove from the highest index down, then
    update, then append. `formatKeyPath` prints an index as `[0]`
    (`send_email[0].name`).
  - Insert position: `KeyPosition` is `{ after: "<sibling>" }` or
    `{ before: "<sibling>" }`, a key of the same object. It places a key the
    object lacks; a key that exists keeps its place, and a sibling the
    object lacks (or no position) puts the new key at the end. `jsonc`
    inserts through jsonc-parser's `getInsertionIndex`, so the comment
    above the sibling stays with the sibling (`before` the first key goes
    above that key's comment); `yaml` splices the new pair into its map
    (a missing parent is still appended); `env` puts the key's block right
    after the sibling's last line, or before the sibling and the comment
    lines above it; `json` rebuilds the object in the new order, except
    that a `serialize` (`package.json`'s key order) decides the order.
  - Helpers: `readKey(editor, text, path)`; `setKey(editor, text, path,
    value, { position?, ...options })` creates missing parents, places a
    new key at `position`, and returns the text unchanged when the value
    is already there; `removeKey(editor, text,
    path, { expected?, ...options })` returns it unchanged when the key is
    absent or no longer equals `expected` (compared as JSON, key order
    ignored); `applyKeyEdits(editor, text, edits, options?)`.
  - Every edit is verified. An editor from `selectKeyEditor`/`keyEditorFor`
    re-parses its own output and compares it with the input's keys with
    the edits made. It throws `KeyEditError` (`.format`, `.failure` from
    `KEY_EDIT_FAILURES`: `unparseable`, `invalid-path`, `edit-failed`,
    `unparseable-result`, `unexpected-result`; `.cause` when a library
    threw) instead of returning text that does not hold exactly those keys:
    removing a YAML anchor an alias still uses, an edit that would also
    change a key aliased to the edited one (the comparison copy shares no
    object), setting a key through a scalar, a JSONC file with a duplicated
    key (in YAML also two keys naming the same one, `200:` and `"200":`)
    or a cyclic YAML document (none of these parse at all). A YAML key that
    is not a string (`200:`, `true:`) is named by its text in a path and
    edited in place. A path segment
    in `UNSAFE_KEYS` (`__proto__`, `constructor`, `prototype`) is refused
    as `invalid-path`, by every editor and by `mergeKeys`/`mergeKeyTexts`
    (for a key the render or base has); inherited names such as
    `toString` read as absent. The text passed in is never changed.
    `anbase upgrade` treats a `KeyEditError` like an unparseable file and
    compares that file as text; a text merge of a file whose render parses
    that would itself not parse is a blocked conflict (`--take` writes the
    render, `--keep` leaves the file), never written.
  - `EditOptions`: `template` (a new env key copies the comment lines above
    it there), `origin` (the document a removed key came from: only the
    comment lines it has directly above that key go with it; without one,
    the comment lines directly above go, stopping at a commented-out entry
    such as `# KEY=value` or `// "key": 1` and at a rule-style section
    header such as `# ==== Database ====`), `layout`.
  - `layout` (`KeyLayout`): `indent` (spaces or a tab; `json`, `jsonc`,
    and `yaml` with spaces only), `eol` (`EOLS` / `EOL.lf` / `EOL.crlf`;
    the whole written file: `json`, `jsonc`, `env`, `yaml`), `lineWidth`
    (`yaml` folding; `0`, never fold, by default). Each field left out is
    read from the document: the root object's first key for `json`/`jsonc`
    indentation (a header comment is skipped), the first nested map's
    first key for `yaml`, the file's line ending everywhere; with nothing
    to read, `DEFAULT_KEY_LAYOUT` applies (2 spaces, LF). A `layout` given
    to `selectKeyEditor` applies to every edit; an edit's own wins field
    by field. A `json` `serialize` (such as `package.json`'s) decides the
    key order and its text is then re-laid out only where `layout` sets a
    field. A `jsonc` `indent` other than the file's re-indents the whole
    document first (each line's leading run of the file's unit, the inner
    lines of a multi-line `/* */` comment included), so the new keys and
    every other line agree. `detectJsonIndent(text)` is the indent unit a `json`/`jsonc`
    edit reads from the file (`DEFAULT_KEY_LAYOUT.indent` when none), for a
    caller that writes a whole file in the same layout.
  - Per format: `jsonc` (jsonc-parser) edits only the text of the changed
    key; a key on its own line is removed as whole lines (its comment lines
    per the rules above, its comma, its trailing `//` comment), a key
    sharing a line is removed with its comma, and commas are found by token
    so a comment before a comma or a comma-first layout works; an object
    left with nothing but line breaks is written `{}` (one still holding a
    comment stays as it is). `yaml` keeps
    comments and reads integers exactly (a YAML integer beyond 2^53 is a
    `bigint` in the tree; `formatKeyValue` prints any value for people).
    `env` edits the last line setting a key, appends a new one
    the way `mergeEnv` does, and removes every line setting it.
  - Three-way merge: `mergeKeys({ local, next, base, normalize? })` over
    `KeyTree`s, or `mergeKeyTexts(editor, ...)` over texts (null when
    `local` or `next` does not parse). `base` is `{ value, ancestor }` or
    null, and only an `ancestor` base makes a missing local key a deletion
    and a key `next` dropped a `remove`. It returns `KeyMergeChange`s
    (`KeyValueChange` with `next`, or `KeyRemovalChange` with `removal:
    true`) and writes nothing; `editOf(change)` is the edit taking `next`'s
    side.
  - Placing merged keys: `placedEdits(changes, local, keysOf)` turns a
    merge's changes into edits applied in order, each new key with a
    `KeyPosition` from the render's key order (`keysOf(parent)`, a `KeysOf`,
    usually `(parent) => editor.keys(next, parent)`): after the nearest
    earlier sibling that `local` has (or an earlier edit adds), else before
    the nearest later one, else none.
  - Trailing comments: a `jsonc` new key whose predecessor (or the opening
    `{`, for a first key) is followed by a `//` or `/* */` comment starting
    on its line (a block comment may run over several lines) goes on its
    own line after that comment, not between the value and the comment
    where jsonc-parser would put it. In comma-first style (`"a": 1 // c`
    then `, "b": 2`) it goes on its own `, "key": value` line. A key whose
    parent objects are missing is added, wrapped in them, to the deepest
    object that exists, the same way. A predecessor sharing the `{` line
    takes the next key's indentation. Every `jsonc` edit
    then checks each such comment still ends its own key's line: a
    positioned insert that moved one is retried at the end of its object,
    and one that still moves it throws `KeyEditError` (`edit-failed`); the
    verifying wrapper refuses (`unexpected-result`) any editor output that
    moved one. `env` inserts a positioned block with the blank
    lines `template` has around the key, where the file lacks them.
  - Known limits: without a `position` a new key is appended at the end of
    its object (`json`, `jsonc`, `yaml`, `env`), and it gets no comment in
    `jsonc`/`yaml`; `yaml`
    writes the whole document back through the yaml library, so quoting
    and flow style of untouched values can change; `json` re-serializes
    through JavaScript numbers, so an integer beyond 2^53 is rounded and
    `1.0` is written `1` (`jsonc` keeps untouched values' text); removing a
    YAML map's last key leaves `{}` and can leave that key's comment; a
    multi-line `/* */` comment above a removed JSONC key stays.
  - A new format is one adapter under `src/edit/adapters/`, a `KEY_FORMATS`
    entry, its case in `selectKeyEditor` and its extension.

  ```ts
  import { type KeyEditor, keyEditorFor, removeKey, setKey } from "@anbase/scaffold";

  async function edit(path: string, change: (text: string, editor: KeyEditor) => string) {
    const editor = keyEditorFor(path);
    if (!editor) throw new Error(`${path} is not a key format`);
    await Bun.write(path, change(await Bun.file(path).text(), editor));
  }

  // Comments in wrangler.jsonc stay; only the value's text changes.
  await edit("apps/backend/wrangler.jsonc", (text, editor) =>
    setKey(editor, text, ["env", "staging", "vars", "LOG_LEVEL"], "info"),
  );
  // A new key right after its sibling instead of at the end.
  await edit("apps/backend/wrangler.jsonc", (text, editor) =>
    setKey(editor, text, ["compatibility_date"], "2026-08-01", {
      position: { after: "main" },
    }),
  );
  // Removed only while it still holds the value anbase wrote.
  await edit("apps/client/package.json", (text, editor) =>
    removeKey(editor, text, ["packageManager"], { expected: "bun@1.2.0" }),
  );
  ```
- Upgrade install helpers (`src/upgrade-installs.ts`): `INSTALL_COMMAND`
  (`bun`), `installArgs(install)` (`add`, `DEV_FLAG` (`-d`) for dev, then the specs),
  `specName(spec)` (`@scope/name@range` to `@scope/name`), `specRange(spec)`
  (to `range`, `undefined` for a bare name). The uninstall side of the same
  shape: `uninstallArgs(packages)` (`remove`, then the packages, run with
  `INSTALL_COMMAND`; `ctx.bunRemove` uses it), `isBunRemove(command)` and
  `removedPackages(command)` to read a recorded one back, so a caller never
  matches `"bun"`/`"remove"` itself.
- `isValidScope(scope)` / `InvalidScopeError` (`.scope`) / `rescope(text,
  from, to)` / `mentionsScope(text, scope)` / `ScopeRewrite` - npm scope
  handling (`src/scope.ts`). Valid is `^@[a-z0-9-~][a-z0-9-._~]*$`. A scope
  token in text is `<scope>/` not preceded by `[A-Za-z0-9._~@-]`, so `@t`
  matches `@t/db` but not `@at/db` or `x@t/db`, and a bare `@t` is never
  rewritten; `rescope` replaces every token, a no-op when `from === to`.
- `patchPkg` / `readPkg` / `writePkg` / `serializePkg` / `addScript` /
  `addScripts` / `addDep` / `addDevDep` / `PackageJson` - package.json
  editing with a canonical key order and sorted script/dep records, so
  repeated writes are byte-identical. `serializePkg(pkg)` returns that text
  without writing it.
- `mergeEnv` / `commentEnvKeys` / `envEntry` / `EnvVar` / `EnvEntry` -
  `.env.example` editing: merge skips keys already present; removal comments
  lines out rather than deleting them so user values survive. `envEntry(line)`
  parses one `KEY=value` line, `null` for a blank line or comment.
- `addService` / `removeService` / `hasService` / `patchService` /
  `unpatchService` / `ComposeService` - compose.yaml editing that forces
  block style deep (the yaml lib otherwise emits flow style for created
  nodes). `patchService` merges keys into a service another module owns,
  one level deep per nested map, so two modules can each contribute to the
  same `environment` block; `unpatchService` takes the same patch object and
  removes only what it introduced.
- `addImport` / `wrapLayoutWithProvider` - TS source edits: magicast-backed
  import insertion (dedupes, skips no-op writes) and the string-based
  provider wrapper for `{children}` layouts (repeated calls nest
  outer-to-inner in apply order).
- `mountInChain` / `unmountFromChain` / `ChainMount` - add or remove one
  `.use(identifier)` call on an exported builder chain (`export const routes
  = new Elysia()...`) and the named import behind it. See "Mounting on a
  routes barrel" below.
- `RESERVED_WORDS` - the JavaScript reserved words (plus `arguments`,
  `eval`, `undefined`) a generated binding may not use.
- `write` / `read` / `exists` / `ensureDir` / `deleteFile` / `deleteDir` /
  `copyTemplate` / `interpolate` / `FileConflictError` - file helpers;
  `write` throws on an existing file unless `{ overwrite: true }`; deletes
  are idempotent by construction.
- `exec` / `ExecError` - `Bun.spawn` wrapper; `ctx.exec` records instead of
  running on a `render` ctx. Options: `cwd`, `env`, `silent` (capture
  stdout and stderr instead of inheriting them), `stdin` (text piped to
  the command; none by default) and `output` (`EXEC_OUTPUTS`: `inherit`,
  the default, or `stderr`, which sends the command's stdout to the
  caller's stderr, so a process printing one JSON document on stdout keeps
  it clean while a `bun install` still streams; ignored with `silent`), e.g. `ctx.exec("bunx", ["@biomejs/biome",
  "format", "--stdin-file-path=src/a.ts"], { silent: true, stdin: source })`
  returns the formatted source as `stdout`. `signal` (an `AbortSignal`)
  kills the command when it aborts.
- `withExecSignal(signal, work)` / `currentExecSignal()` - every command
  `exec` starts inside `work` (modules included, through `ctx.exec`) gets
  `signal` unless it passes its own, so a caller running commands
  in-process can stop a hung `bun install` without threading a signal
  through every module: `await withExecSignal(controller.signal, () =>
  run(ctx, modules))`. A command that can be stopped runs in its own
  process group, and an abort sends SIGTERM to the whole group, then
  SIGKILL after `EXEC_KILL_GRACE_MS` (2000), so a grandchild holding the
  output pipe cannot keep the call waiting. The scaffold's own `git merge-file`
  runs follow the same signal.
- `prompts` / `PromptsApi` - every question and message a person sees,
  through a port with two adapters (`PROMPT_MODES`: `interactive` asks
  through `@clack/prompts`; `non-interactive` never reads stdin).
  `configurePrompts(mode, io?)` selects the adapter for every later call
  (the CLI does it once per run). Until it is called, the first question
  picks the adapter from the process: `interactive` only when stdin and
  stdout are both terminals, `non-interactive` otherwise, so an SDK caller
  in a script, a CI job or an agent shell gets `InputRequiredError` instead
  of a prompt waiting on stdin. `CI` is not read (a package never reads the
  environment): call `configurePrompts(PROMPT_MODE.nonInteractive)` to stay
  unattended at a terminal. `createCtx({ ..., prompts })` gives one ctx its
  own `PromptsApi` (default: the shared `prompts`);
  `createPrompts(mode, io?)` returns one without touching the shared
  `prompts`, and `io` (`PromptIo`: `input`, `output`, `signal`) is passed to
  clack, for tests. `intro`, `outro` and `note` print the same in both
  modes. Each question (`text`, `confirm`, `select`, `multiselect`) also
  takes `Unattended<T>` fields for the non-interactive adapter:

  | Field | Type | Default | Effect |
  |---|---|---|---|
  | `unattended` | the question's answer type | none | returned when no one can be asked; `text`'s `defaultValue` and `confirm`'s `initialValue` are not used for this |
  | `flag` | string | none | the flag or argument that answers it (`--preset`, `<app-name>`), named in the error |
  | `usage` | string | none | a fixed command line that answers it, carried in the error; never build it from argv |
  | `cwd` | string | none | the directory `usage` runs in (the run's own, absolute); carried in the error as the next step's `cwd` |

  A question with no `unattended` answer throws `InputRequiredError`
  (`prompt`, `flag`, `choices`, `usage`, `cwd`; `select` and `multiselect` fill
  `choices` from their option values), which the CLI reports as
  `INPUT_REQUIRED`, exit 2. A cancelled interactive prompt prints
  `Cancelled.` (`CANCELLED_MESSAGE`) and throws `PromptCancelledError`
  (exit 130 in the CLI). Let both propagate from a module's `prompt`:

  ```ts
  const region = await ctx.prompts.select({
    message: "Region",
    options: [{ value: "eu" }, { value: "us" }],
    unattended: "eu",
    flag: "--answer extra.region=<eu|us>",
  });
  ```
- `createLogger` / `Logger` - the CLI-facing logger (not
  `@anbase/logger`; this one prints human lines, not JSON). Options:
  `verbose` (prints `debug`), `quiet` (warnings and errors only) and
  `colors` (a `Colors` from `createColors`; default the shared `colors`
  below, so `configureColors` reaches every logger built without one).
- `createColors(enabled?)` / `colorSupport(source?)` / `Colors` /
  `COLOR_FORMATS` - terminal colours on Node's built-in
  `util.styleText` (no dependency). `createColors` returns one formatter
  per `COLOR_FORMATS` name (`bold`, `dim`, `black`, `red`, `green`,
  `yellow`, `magenta`, `cyan`, `white`, `gray`, `bgRed`, `bgCyan`), each
  taking a string or number; with `enabled` false they return the text
  unchanged. `enabled` defaults to `colorSupport()`, which reads `process`
  (or the `{ env, argv, platform, stdout }` you pass):

  | Condition | Colour |
  |---|---|
  | `NO_COLOR` non-empty, or `--no-color` in argv | off, whatever else is set |
  | `FORCE_COLOR` non-empty (`0` included), or `--color` in argv | on |
  | `CI` non-empty | on |
  | Windows | on |
  | stdout is a TTY and `TERM` is not `dumb` | on |
  | otherwise (piped, no variable set) | off |

  ```ts
  import { createColors, createLogger } from "@anbase/scaffold";

  const colors = createColors();            // decided from process
  console.log(colors.green("done"));
  const plain = createLogger({ colors: createColors(false) }); // never colours
  ```

  This is the rule picocolors 1.1.1 used, kept so output is unchanged:
  `util.styleText`'s own check would leave colour off under `CI` alone and
  for `FORCE_COLOR=0`. The decision is made when `createColors` runs, so
  create one per process, not per line.

  `colorSupport(source, { isCi })` takes the CI test as a function
  (`CiClassifier`, `(env) => boolean`); the default, `isCiVariableSet`,
  counts any non-empty `CI`, `CI=false` included, as picocolors did. Pass
  your own to match another rule, such as ci-info's, which skips
  `CI=false`:

  ```ts
  const ci = (env) => env.CI !== undefined && env.CI !== "" && env.CI !== "false";
  const colors = createColors(colorSupport(process, { isCi: ci }));
  ```

- `colors` / `configureColors(enabled)` / `withColors(enabled, work)` /
  `COLOR_FLAGS` - one shared set of formatters for a whole process, the
  colour counterpart of `configurePrompts`. Until `configureColors` runs,
  `colors` decides with `colorSupport()` on first use; after it, every
  call follows the choice. `withColors` sets the choice for one async
  `work` and puts the earlier one back afterwards, even when `work`
  throws (for a server that runs several command lines in one process,
  one at a time). `COLOR_FLAGS` (`{ color: "color", noColor: "no-color" }`)
  is the switch names `colorSupport` reads from `argv`, with `--` in front;
  declare your CLI's switches from it so the spellings cannot drift.

  A CLI with a real argument parser resolves colour once from the
  *parsed* line, not from raw `process.argv` (which misses `--color=true`
  and wrongly counts a `--color` after `--`), and passes the switches it
  found as `argv`:

  ```ts
  import { COLOR_FLAGS, colorSupport, colors, configureColors } from "@anbase/scaffold";

  const argv: string[] = [];
  if (parsed.color) argv.push(`--${COLOR_FLAGS.color}`);
  if (parsed.noColor) argv.push(`--${COLOR_FLAGS.noColor}`);
  configureColors(
    colorSupport({ env: process.env, argv, platform: process.platform, stdout: process.stdout }),
  );
  console.log(colors.bold("ready"));
  ```

  Gotcha: a module-level constant built with `colors` (`const NOTE =
  colors.dim("...")`) is computed before `configureColors` runs; style at
  the call site instead.

  The `anbase` CLI accepts `--color` and `--no-color` (and their `=true`
  forms) on every command, resolves them from its parsed command line in
  `main()`, and keeps the default rule, so with `CI=false` it still
  colours piped output while treating the run as interactive for prompts.

## Usage

Driving the runner with a module, from `tests/runner.test.ts`:

```ts
const ctx = await createCtx({
  cwd: dir,
  scope: "@t",
  appName: "t",
  preset: "empty",
});
await run(ctx, [
  makeModule("a"),
  makeModule("b", { requires: ["a"] }),
]);
// apply order is a then b; ctx.manifest.modules now records both
```

Ctx file and env operations, from `tests/ctx.test.ts`:

```ts
await ctx.write("nested/file.txt", "hello\n");
await ctx.addEnv({ API_URL: { value: "http://localhost:8080" } });
await ctx.removeEnv(["API_URL"]);
// .env.example now contains "# API_URL=http://localhost:8080"
```

## Mounting on a routes barrel

Use `mountInChain` when a module adds a routes plugin to a barrel that
other modules, and the project, also edit: it is safe to run once per
module, or once per generated resource, against the same file. Use a
seeded file instead when the project should own the mount outright.

```ts
import { mountInChain, unmountFromChain } from "@anbase/scaffold";

const mount = { identifier: "noteRoutes", from: "./notes" };
const result = mountInChain(source, mount);
if (result.ok) {
  if (result.changed) await ctx.write(barrel, result.source, { overwrite: true });
} else {
  ctx.warn({
    code: "EXTRA_MOUNT_BY_HAND",
    message: `${barrel} no longer matches the generated shape (${result.reason}); mount noteRoutes by hand.`,
  });
}
```

On `import { Elysia } from "elysia";\n\nexport const routes = new
Elysia().use(appRoutes);` it writes `import { noteRoutes } from
"./notes";` first and `new Elysia().use(noteRoutes).use(appRoutes)`.

- It parses the file with `@babel/parser` (TypeScript and JSX) and finds
  the `const` exported as `exportName` whose value is a call chain starting
  at `new <rootConstructor>(...)`; constructor options and a chain laid out
  over several lines are fine. Offsets are taken on the file exactly as
  read, so CRLF line endings, tab indentation and a byte order mark (kept
  first, with a new import after it) edit correctly.
- Each half is added only when missing: an import of `identifier` from
  `from`, and a `.method(identifier)` call in the chain. A comment, an
  object key or a member name (`x.noteRoutes`) naming the binding does not
  count. Running it again returns `changed: false`.
- A binding the file already imports by that name and uses anywhere else,
  such as a grouped mount `.group("/v1", (app) => app.use(noteRoutes))`,
  counts as mounted: nothing is added (`changed: false`), so the routes are
  never served twice.
- Edits are text splices at the parsed offsets, so the rest of the file
  stays byte for byte, and the defaults write exactly what the earlier
  regex mounts did. The result is parsed again before it is returned; text
  that no longer parses, or no longer holds the edit, is refused as
  `unparseable` instead.
- An existing named import of the same module gets the new specifier
  (`import { a, noteRoutes } from "./notes";`).
- `unmountFromChain` removes every `.method(identifier)` call (with the
  line break before it, as biome lays a long chain out), then the import
  (or just the specifier) once nothing else in the file names the binding.
  `import billing, { billingRoutes } from "./billing"` becomes `import
  billing from "./billing"`.

| Field | Type | Default | Effect |
|---|---|---|---|
| `identifier` | string | required | the binding passed to the call |
| `from` | string | required | the module specifier it is imported from |
| `exportName` | string | `routes` | the exported `const` holding the chain |
| `rootConstructor` | string | `Elysia` | the class the chain starts from with `new` |
| `method` | string | `use` | the method called with the binding |
| `position` | `CHAIN_POSITIONS`: `after-root`, `end` | `after-root` | right after `new Root(...)`, or after the last call |
| `importPosition` | `IMPORT_POSITIONS`: `start`, `after-imports` | `start` | a new import declaration first in the file, or after the last import |

A refusal leaves the source alone and returns `{ ok: false, reason }`, one
of `CHAIN_EDIT_REFUSALS`:

| `reason` | When |
|---|---|
| `unparseable` | the file does not parse |
| `export-missing` | no `export const <exportName> = ...` (`export { app as routes }` included) |
| `not-a-chain` | the value is not a chain rooted at `new <rootConstructor>()` (a function call, a computed `[key]()` call) |
| `identifier-taken` | the file already binds `identifier` some other way: imported from another module, type-only, or declared in the file; or it imports the same export from `from` under another name (`import { noteRoutes as notes }`), where adding a second import would mount it twice |
| `invalid-mount` | `identifier`, `exportName`, `rootConstructor` or `method` is not a plain JavaScript identifier, `identifier`, `exportName` or `rootConstructor` is a reserved word (`RESERVED_WORDS`: `class`, `default`, `eval`, ...; a method such as `delete` is fine), or `from` holds a quote, backslash or line break: they are written into source text, so a value built from user input cannot inject code |

The CLI's built-in modules (`auth`, `stripe`, `polar`, `mcp`, `auth`'s MCP
resource routes) mount through it and warn `MANUAL_STEP` on any refusal,
naming the reason: `apps/backend/src/routes/index.ts no longer matches the
generated shape (not-a-chain); mount authRoutes by hand.`

`RESERVED_WORDS` (a `ReadonlySet<string>`) is exported too: every
JavaScript reserved word in module code, plus `arguments`, `eval` and
`undefined`. Check a name with it before a module writes it as a binding.

Gotchas:

- A new import is written as `import { x } from "<from>";` with double
  quotes and a `\n` line ending, whatever the file uses; run the project's
  formatter after (the CLI's biome pass does).
- A file importing the binding and using it only in an unrelated
  expression (`export const all = [noteRoutes]`) also counts as mounted:
  add the `.use()` by hand if that use is not a mount.

## Reacting to a sibling module

A module that needs to contribute something *only when another module is also
installed* declares `observes` and implements the hooks. Do not make it a
`requires` (that forces the sibling to be installed) and do not have one
module reach into another's files unconditionally.

```ts
const dbModule: Module = {
  id: "db",
  observes: ["compose"],
  async apply(ctx) { /* the db package itself, containers or not */ },
  async onSiblingApplied(ctx) {
    await ctx.addComposeService("postgres", POSTGRES_SERVICE);
    await ctx.patchComposeService("backend", BACKEND_DB_WIRING);
  },
  async onSiblingReverted(ctx) {
    await ctx.removeComposeService("postgres");
    await ctx.unpatchComposeService("backend", BACKEND_DB_WIRING);
  },
  async revert(ctx) {
    await ctx.deleteDir("packages/db");
    await ctx.removeComposeService("postgres");
    await ctx.unpatchComposeService("backend", BACKEND_DB_WIRING);
  },
};
```

Order does not matter. `onSiblingApplied` fires when the observed module lands
on a project that already has the observer, and when the observer lands on a
project that already has the observed module - including across separate CLI
runs, which is the `anbase add` path.

Two responsibilities are easy to confuse and both are needed:

- **`onSiblingReverted`** - the *sibling* is being removed, this module stays.
- **`revert`** - *this module* is being removed, so it also cleans up whatever
  its own hook contributed to the sibling.

`observes` is required whenever either hook is defined; a hook that could
never fire is refused up front with `ModuleObservesMissingError` rather than
silently doing nothing.

## Work a render cannot do

`anbase upgrade` renders modules into a scratch directory where `exec` is
recorded, not run, so anything a command generates (a migration from the
project's own drizzle-kit, say) never reaches the plan. A module that needs
such a step declares `upgrade`; other modules leave it out. Prior art:
Copier's `validator` (refuse bad answers before anything is written) and
`_tasks` (run after an update, in the destination) - anbase's check reads
the project's files too, not only the answers.

```ts
const genModule: Module = {
  id: "gen",
  // ...
  async apply(ctx, answers) { /* files; the generated step skips in a render */ },
  upgrade: {
    // Reads the real project; `project.manifest` holds the answers the upgrade
    // would record. Throw to refuse: nothing is written or recorded.
    async plan(project, answers) {
      const applied = Number(await project.read("state.txt"));
      if (level(answers) < applied) throw new Error("level cannot go down");
      return level(answers) === applied ? [] : [`moves to level ${level(answers)}`];
    },
    // Runs on the project after --apply wrote every file, recorded the
    // manifest and ran the installs. Runs on every --apply: keep it idempotent.
    async apply(ctx, answers) {
      await ctx.exec("gen", [String(level(answers))]);
      await ctx.write("state.txt", String(level(answers)), { overwrite: true });
    },
  },
};
```

- `plan(project, answers)` gets a `ProjectView` (`cwd`, `scope`, `appName`,
  `preset`, `log`, `warn`, `warnings`, `manifest`, `resolve`, `read`,
  `exists`, `fileOptions`, `laidOut`). A warning it records with
  `project.warn` lands in `UpgradePlan.warnings`, next to the render's.
  It has no write method. `createProjectView({ cwd, manifest,
  log?, files?, fileDefaults? })` builds one over a copy of `manifest`, laid
  out with the project's file options (the CLI's precheck uses it). Its `manifest` is a copy carrying the upgrade's answers,
  typed `DeepReadonly<Manifest>`: edits to it are discarded, never saved.
  Nothing stops a module from writing the filesystem itself (`Bun.write`,
  `node:fs`); a `plan` must not, since it also runs on the dry run. It runs on the dry run and
  on `--apply`; the lines it returns are printed under `After --apply, on
  this project:`.
- `apply(ctx, answers)` gets a `disk` ctx on the project; files it writes
  are recorded in the manifest under the module like an apply's.
- Both also get a third argument, `recorded`: the module's answers as the
  manifest held them before this upgrade (`{}` when it recorded none), typed
  `DeepReadonly<Answers>`. `apply` runs after the new answers are recorded,
  so this is the only way it can tell what an answer change stopped
  generating, e.g. uninstalling a package only when the old answers
  installed it (the CLI's Workers modules do this for `@anbase/durable` and
  `@anbase/reverse-proxy`). `planUpgradeHooks(project, modules, recorded?)`
  takes that manifest; `planUpgrade` passes the one it was given. Optional
  for direct callers, so existing hooks keep compiling.
- Hooks run in `requires` order, so a module can react to what a module it
  requires just wrote (`audit` revokes grants right after `db` writes
  them). A module's `plan` that depends on a required module's pending step
  accounts for it itself.
- Keep the step callable from `apply` too, and skip it there when
  `ctx.target === "render"`, so `anbase add <module> --force` still does it.

## Content a module keeps current

Some content belongs to a module but lives in a file the project owns: a
marked block in `AGENTS.md`, an import line in `CLAUDE.md`. It follows the
project (the packages installed, the modules applied), not a module
version, so neither a template render nor a pending change can carry it.
A module declares `refresh(project, answers)`: read-only, it returns each
file's whole text as it should be (or `null` to delete the file), and the
scaffold writes only the files that differ.

```ts
// One line per applied module in NOTES.md, current after every run.
const listing: Module = {
  id: "listing",
  // ...
  async refresh(project) {
    const ids = Object.keys(project.manifest.modules).sort();
    return new Map([["NOTES.md", `${ids.join("\n")}\n`]]);
  },
};
```

| When | What runs |
|---|---|
| End of every `run()` (`anbase init`, `add`, a dry run, an upgrade render), after every module and hook | `refreshModules(ctx, lookup)` for each applied module that has `refresh` |
| End of `revert()` (`anbase remove`), for the modules that stay | the same |
| `anbase upgrade --apply`, in both ownership modes | the same, on the project |
| `anbase doctor`, `anbase upgrade` dry run | `staleRefreshes(view, lookup)`: `{ module, path }` per file that would change, written nowhere |

- What a refresh writes is never recorded as owned, patched or seeded, so
  an upgrade never merges, adopts or deletes it; it still shows in a run's
  file list (`RunCommit.touches`).
- A refresh that throws, or a refreshed file that cannot be read, written
  or deleted (a link out of the project), is a `REFRESH_FAILED` warning
  naming the module (and the file); the run succeeds and the other files
  are still written, since every module is already recorded by then.
- Read installed packages from `project.packagesRoot`, so a dry run and an
  upgrade render read the real `node_modules`, not the scratch copy.
- Keep the managed part between markers and leave the rest of the file as
  it is: the project owns it.

## Common mistakes

| Mistake | Why it's wrong | Fix |
|---|---|---|
| Calling `Bun.spawn`/`process.env` directly inside a module | Bypasses the `render` target, the file ledger, cwd scoping, and testability | Go through `ctx.exec` and `ctx`'s helpers only |
| Assigning package.json fields with `=` in `patchPkg` | Clobbers user edits on re-apply | Use `??=` so existing values win |
| Deleting env keys on revert | Loses the user's real values | `ctx.removeEnv` comments them out; keep it that way |
| Editing a `.jsonc` (or YAML) key with a `JSON.parse`/`JSON.stringify` round-trip | Drops every comment and trailing comma and reformats the whole file | `setKey`/`removeKey` with `keyEditorFor(path)`: only the key's own text changes |
| Branching on answers in `apply()` but not `revert()` | Revert receives the same recorded answers and must mirror the branch | Consult the same answers in both |
| Expecting a formatter run without passing `formatter` | The runner no longer hardcodes biome; no option means no pass | Inject a `FormatterCommand` (the CLI's default lives in `packages/cli/src/formatter.ts`) |
| Making an optional sibling a `requires` | Forces the sibling to be installed and inverts ownership | Declare `observes` and contribute from a hook |
| Implementing `onSiblingApplied` but not `revert`'s cleanup | Removing the observer leaves its contribution behind in the sibling's file | Undo the contribution in both `onSiblingReverted` and `revert` |
| Writing the project's extension point with `ctx.write` behind an exists check | It is recorded `owned`, so `upgrade` three-way merges the project's code in it and `remove` deletes it | `ctx.seed(path, content)`: recorded `seeded`, never re-rendered, merged or deleted without asking |
| Rewriting a seeded file from `onSiblingApplied` | It is the project's code; anbase must not touch it after the first write | Put the varying part in the owned barrel that imports it |
| Writing a module-owned file with `node:fs`/`Bun.write` instead of `ctx.write` | The ledger never sees it, so it gets no manifest entry and no base, and `anbase upgrade` can never update it | Always write through `ctx` |
| Using a `render` ctx as a preview of a real project | It writes into its `cwd`; pointed at a project it edits that project | Render into a scratch dir (`renderProject` does) and diff against the project |
| Running a generator from `apply` and expecting `anbase upgrade` to reproduce it | The render records `exec`; the generated file never appears, and a bad answer is only caught on the next disk apply | Declare `upgrade.plan` (refuse early) and `upgrade.apply` (run it on the project) |
| `ctx.log.warn` for a step the project must take | It prints, but `anbase add --json` and `anbase upgrade --json` never list it, so an agent reading the result misses it | `ctx.warn({ code, message, hint })` |
| Mounting a routes plugin with a regex or `source.includes(name)` | A comment naming the plugin reads as mounted, a reformatted chain or `new Elysia({ prefix })` stops matching, and a second plugin can land on a sub-app | `mountInChain(source, { identifier, from })`, and warn on its refusal |
| Emitting an almost-formatted template | The post-apply format pass rewrites it, so a forced re-apply reports changes forever | Pre-format template strings in the generated project's own style |

## Don't hand-roll this

Never re-type the `Module` interface, re-implement manifest read/write, or
write ad-hoc package.json/env/compose mutation inside a module or a
project - import this package. The helpers here are byte-stable and idempotent
on purpose; a hand-rolled `JSON.parse`/`JSON.stringify` round-trip is
neither.
