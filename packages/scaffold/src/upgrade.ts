import { join } from "node:path";
import { mergeRecordedAnswers } from "./answers";
import { readBase } from "./base";
import type { PendingBump } from "./bump-target";
import { createProjectView } from "./ctx";
import { read } from "./files";
import { createLogger, withoutWarnings } from "./log";
import {
  FILE_KIND,
  type FileEntry,
  type Manifest,
  strictestKind,
} from "./manifest";
import type { Answers } from "./module";
import {
  checkFloors,
  floorCheckWarnings,
  mergeBumps,
  moduleFloors,
} from "./package-floors";
import {
  type FileResolutions,
  fileOptionsFor,
  NO_RESOLUTIONS,
  PATCH_STATUS,
  type PatchFileOptions,
  RESOLUTION,
} from "./patch";
import { pendingBumps, renderedWorkspaces } from "./range-bumps";
import { type Render, renderProject } from "./render";
import {
  groupResolutions,
  parseResolutionTarget,
  type ResolutionTarget,
  unmatchedTargets,
} from "./resolutions";
import {
  InvalidScopeError,
  isValidScope,
  mentionsScope,
  rescope,
} from "./scope";
import { classify, type Rescope, type UpgradeFile } from "./upgrade-classify";
import { planDropped } from "./upgrade-dropped";
import { wholeFileKeeps, withoutKeptDrops } from "./upgrade-dropped-keep";
import {
  planUpgradeHooks,
  refusingOnModuleError,
  type UpgradeHook,
} from "./upgrade-hooks";
import { pendingInstalls } from "./upgrade-installs";
import {
  atRecordedVersions,
  type PatchedFile,
  patchBaseFor,
  planPatched,
  readOptional,
  readRendered,
  unrenderedPatches,
} from "./upgrade-patched";
import type { PlanUpgradeOptions, UpgradePlan } from "./upgrade-plan";
import {
  coveredVersions,
  type UpgradeScope,
  upgradeScope,
} from "./upgrade-scope";
import { planSeeded, type SeededFile } from "./upgrade-seeded";
import { distinctWarnings, type ModuleWarning } from "./warnings";

/** The plan reports the covered modules' warnings itself, so the render prints none. */
const RENDER_LOG = withoutWarnings(createLogger({ quiet: true }));

export {
  type ApplyUpgradeOptions,
  applyUpgrade,
  type UpgradeExec,
  type WrittenFormatter,
} from "./upgrade-apply";
export {
  UPGRADE_STATUS,
  UPGRADE_STATUSES,
  type UpgradeFile,
  type UpgradeStatus,
} from "./upgrade-classify";
export {
  blockedPatches,
  type PlanUpgradeOptions,
  UpgradeBlockedError,
  type UpgradePlan,
} from "./upgrade-plan";

function withOverrides(
  manifest: Manifest,
  scope: string,
  answers: Record<string, Answers>,
): Manifest {
  const modules = { ...manifest.modules };
  for (const [id, merged] of Object.entries(answers)) {
    const entry = modules[id];
    if (entry) modules[id] = { ...entry, answers: merged };
  }
  return { ...manifest, scope, modules };
}

function resolutionTargets(opts: PlanUpgradeOptions): ResolutionTarget[] {
  const keep = (opts.keep ?? []).map((raw) =>
    parseResolutionTarget(raw, RESOLUTION.keep),
  );
  const take = (opts.take ?? []).map((raw) =>
    parseResolutionTarget(raw, RESOLUTION.take),
  );
  return [...keep, ...take];
}

/** What every file of one plan is compared with, worked out once. */
interface PlanContext {
  readonly opts: PlanUpgradeOptions;
  readonly scope: string;
  readonly oldScope: string;
  readonly toScope: Rescope;
  readonly render: Render;
  /** The render with the recorded answers only: what the project last got. */
  readonly recordedRender: Render;
  readonly reconstructable: boolean;
  readonly targets: readonly ResolutionTarget[];
  readonly resolutions: ReadonlyMap<string, FileResolutions>;
  readonly covered: UpgradeScope;
  readonly adopt: ReadonlySet<string>;
}

interface PlannedFiles {
  readonly files: UpgradeFile[];
  readonly patched: PatchedFile[];
  readonly seeded: SeededFile[];
  readonly staleScope: string[];
}

function optionsFor(
  opts: PlanUpgradeOptions,
  path: string,
): PatchFileOptions | undefined {
  return fileOptionsFor(opts.patchFiles, path, opts.fileDefaults);
}

async function planPatchedEntry(
  plan: PlanContext,
  path: string,
  entry: FileEntry,
  local: string | null,
): Promise<PatchedFile | null> {
  const { opts } = plan;
  const next = await readRendered(plan.render, path);
  if (next === null) return null;
  const base = await patchBaseFor(
    opts.cwd,
    path,
    plan.recordedRender,
    plan.reconstructable,
  );
  const input = {
    path,
    module: entry.module,
    local,
    next,
    base,
    resolutions: plan.resolutions.get(path) ?? NO_RESOLUTIONS,
    options: optionsFor(opts, path),
  };
  return planPatched(input, opts.merger, plan.toScope);
}

function staysOnOldScope(plan: PlanContext, after: string | null): boolean {
  if (plan.scope === plan.oldScope || after === null) return false;
  return mentionsScope(after, plan.oldScope);
}

async function planOwnedEntry(
  plan: PlanContext,
  path: string,
  entry: FileEntry,
  local: string | null,
): Promise<UpgradeFile> {
  const { opts } = plan;
  const sides = {
    local,
    base: await readBase(opts.cwd, path),
    next: await read(join(plan.render.dir, path)),
  };
  return classify({ path, module: entry.module }, sides, {
    merger: opts.merger,
    adopt: plan.adopt,
    toScope: plan.toScope,
    fileOptions: optionsFor(opts, path),
  });
}

async function planRenderedFiles(plan: PlanContext): Promise<PlannedFiles> {
  const { opts } = plan;
  const planned: PlannedFiles = {
    files: [],
    patched: [],
    seeded: [],
    staleScope: [],
  };
  const rendered = plan.render.ctx.manifest.files;
  for (const path of Object.keys(rendered).sort()) {
    const entry = rendered[path];
    if (!entry) continue;
    const kind = strictestKind(entry.kind, opts.manifest.files[path]?.kind);
    const local = await readOptional(join(opts.cwd, path));
    if (kind === FILE_KIND.patched) {
      const file = await planPatchedEntry(plan, path, entry, local);
      if (file === null) continue;
      planned.patched.push(file);
      if (staysOnOldScope(plan, file.write ?? local)) {
        planned.staleScope.push(path);
      }
      continue;
    }
    if (!plan.covered.covers(path, entry.module)) continue;
    if (kind === FILE_KIND.seeded) {
      const render = plan.render;
      planned.seeded.push(
        await planSeeded(path, entry.module, local, render, opts.manifest),
      );
      continue;
    }
    planned.files.push(await planOwnedEntry(plan, path, entry, local));
  }
  return planned;
}

function planDrops(plan: PlanContext, upgraded: Manifest) {
  const { opts } = plan;
  return planDropped({
    cwd: opts.cwd,
    manifest: upgraded,
    modules: opts.modules,
    rendered: plan.render.ctx.manifest.files,
    recorded: plan.recordedRender.ctx.manifest.files,
    covered: plan.covered,
    keep: wholeFileKeeps(plan.targets),
    toScope: plan.toScope,
  });
}

interface PlannedBumps {
  bumps: PendingBump[];
  warnings: ModuleWarning[];
}

/** The render's import bumps merged with every recorded module's floor bumps; a floor it cannot compare is a warning. */
async function pendingBumpsFor(
  plan: PlanContext,
  pinned: readonly string[],
): Promise<PlannedBumps> {
  const { opts, render } = plan;
  const rendered = await pendingBumps({
    commits: render.commits,
    renderDir: render.dir,
    cwd: opts.cwd,
    scopes: opts.bumpScopes ?? [],
    pinned,
  });
  const floors = await checkFloors({
    cwd: opts.cwd,
    workspaces:
      opts.floorWorkspaces ?? renderedWorkspaces(render.commits, render.dir),
    floors: moduleFloors(opts.modules, opts.manifest),
  });
  return {
    bumps: mergeBumps(rendered, floors.bumps),
    warnings: floorCheckWarnings(floors),
  };
}

function unmatchedAdopt(plan: PlanContext, files: readonly UpgradeFile[]) {
  const adopted = new Set(files.filter((f) => f.adopted).map((f) => f.path));
  return [...plan.adopt].filter((path) => !adopted.has(path));
}

function resolvable(patched: readonly PatchedFile[]) {
  return patched.map((f) => ({
    path: f.path,
    hasConflict: f.status === PATCH_STATUS.conflict,
    changes: f.changes,
  }));
}

interface Recorded {
  readonly upgraded: Manifest;
  readonly answers: Record<string, Answers>;
  readonly hooks: UpgradeHook[];
}

/**
 * The upgrade checks' and the render's warnings from the modules the plan
 * covers. Every recorded module is checked and rendered, so the rest would
 * repeat standing advisories of modules a filtered upgrade leaves alone.
 * The recorded-answers render is the ancestor, the state the upgrade moves
 * away from, so its warnings are never reported.
 */
function coveredWarnings(
  plan: PlanContext,
  hooks: readonly UpgradeHook[],
): ModuleWarning[] {
  const covered = plan.covered.modules;
  const checks = hooks
    .filter((hook) => covered.has(hook.module))
    .flatMap((hook) => hook.warnings);
  const rendered = plan.render.commits
    .filter((commit) => commit.modules.some((id) => covered.has(id)))
    .flatMap((commit) => commit.warnings);
  return distinctWarnings([...checks, ...rendered]);
}

async function assemblePlan(
  plan: PlanContext,
  planned: PlannedFiles,
  recorded: Recorded,
): Promise<UpgradePlan> {
  const { opts, render } = plan;
  const pinned = [...(opts.pinned ?? opts.manifest.pinned ?? [])];
  const compared = new Set(planned.patched.map((f) => f.path));
  const drops = await planDrops(plan, recorded.upgraded);
  const bumps = await pendingBumpsFor(plan, pinned);
  return {
    ...planned,
    unrendered: await unrenderedPatches(opts.cwd, opts.manifest, compared),
    dropped: drops.dropped,
    droppedOutsideFilter: drops.outsideFilter,
    keepNoops: drops.keepNoops,
    installs: await pendingInstalls(
      render.ctx.recorded,
      render.dir,
      opts.cwd,
      plan.toScope,
    ),
    bumps: bumps.bumps,
    versions: coveredVersions(plan.covered, opts.modules),
    pinned,
    unmatchedAdopt: unmatchedAdopt(plan, planned.files),
    unmatchedResolutions: unmatchedTargets(
      withoutKeptDrops(plan.targets, drops),
      resolvable(planned.patched),
    ),
    rendered: render.ctx.manifest.files,
    scope: plan.scope,
    answers: recorded.answers,
    hooks: recorded.hooks,
    warnings: distinctWarnings([
      ...coveredWarnings(plan, recorded.hooks),
      ...bumps.warnings,
    ]),
  };
}

function renderer(opts: PlanUpgradeOptions, scope: string) {
  return (overrides: Record<string, Answers>) =>
    refusingOnModuleError(() =>
      renderProject({
        manifest: withOverrides(opts.manifest, scope, overrides),
        modules: opts.modules,
        format: opts.format,
        projectDir: opts.cwd,
        files: opts.patchFiles,
        fileDefaults: opts.fileDefaults,
        log: RENDER_LOG,
      }),
    );
}

type PlanInputs = Pick<
  PlanContext,
  "scope" | "toScope" | "render" | "recordedRender" | "targets"
>;

function planContext(
  opts: PlanUpgradeOptions,
  inputs: PlanInputs,
): PlanContext {
  return {
    ...inputs,
    opts,
    oldScope: opts.manifest.scope,
    reconstructable: atRecordedVersions(
      opts.manifest,
      opts.modules,
      opts.cliVersion,
    ),
    resolutions: groupResolutions(inputs.targets),
    covered: upgradeScope({
      manifest: opts.manifest,
      modules: opts.modules,
      commits: inputs.render.commits,
      only: opts.only,
      wiring: opts.wiring ?? true,
    }),
    adopt: new Set(opts.adopt),
  };
}

/** Computes every file's status without touching the project. */
export async function planUpgrade(
  opts: PlanUpgradeOptions,
): Promise<UpgradePlan> {
  const oldScope = opts.manifest.scope;
  const scope = opts.scope ?? oldScope;
  if (!isValidScope(scope)) throw new InvalidScopeError(scope);
  const answers = mergeRecordedAnswers(opts.manifest, opts.answers ?? {});
  const upgraded = withOverrides(opts.manifest, scope, answers);
  const view = await createProjectView({
    cwd: opts.cwd,
    manifest: upgraded,
    log: withoutWarnings(opts.log ?? createLogger()),
    files: opts.patchFiles,
    fileDefaults: opts.fileDefaults,
  });
  const hooks = await planUpgradeHooks(view, opts.modules, opts.manifest);
  const rewrite = opts.scopeRewrite ?? rescope;
  const targets = resolutionTargets(opts);
  const renderWith = renderer(opts, scope);
  const render = await renderWith(answers);
  let answeredRender: Render | null = null;
  try {
    if (Object.keys(answers).length) answeredRender = await renderWith({});
    const plan = planContext(opts, {
      scope,
      toScope: (text) => rewrite(text, oldScope, scope),
      render,
      recordedRender: answeredRender ?? render,
      targets,
    });
    const planned = await planRenderedFiles(plan);
    const assembled = await assemblePlan(plan, planned, {
      upgraded,
      answers,
      hooks,
    });
    for (const warning of assembled.warnings) opts.onWarning?.(warning);
    return assembled;
  } finally {
    await render.dispose();
    await answeredRender?.dispose();
  }
}
