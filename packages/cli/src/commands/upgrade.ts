import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  type Answers,
  type applyChange,
  applyUpgrade,
  blockedPatches,
  createCtx,
  createMerger,
  createProjectView,
  FloorUnmetError,
  InvalidScopeError,
  type Manifest,
  ModuleFloorShapeError,
  type ModuleWarning,
  OWNERSHIP_MODE,
  type OwnershipMode,
  ownershipOf,
  type PatchedFile,
  planUpgrade,
  type RenderFormatter,
  ResolutionTargetError,
  readManifest,
  refreshModules,
  type StaleRefresh,
  staleRefreshes,
  type TemplateMerger,
  UPGRADE_STATUS,
  type UpgradeExec,
  type UpgradePlan,
  UpgradeRefusedError,
  type WrittenFormatter,
} from "@anbase/scaffold";
import { withAnswerlessRecorded } from "../answerless";
import {
  type AnswerableModule,
  AnswerError,
  parseAnswers,
  type RecordedBeforeFill,
  recordedBeforeFills,
  withFills,
} from "../answers";
import { BUMP_SCOPES, floorWorkspaces, PinError, resolvePins } from "../bumps";
import { CLI_VERSION } from "../cli-version";
import { colors } from "../colors";
import type { CliError } from "../contract/cli-error";
import type { CommandIo, CommandOutcome } from "../contract/command-outcome";
import { flagSpelling, WARN_LABEL } from "../contract/spelling";
import { CONFIG_FILE, listModules, projectUpgradeConfig } from "../discovery";
import { renderFormatter, writtenFormatter } from "../formatter";
import { ANBASE_MODULE_ID } from "../modules/anbase";
import {
  CLI_PACKAGE,
  declaresOlderCli,
  withoutSetupScript,
} from "../modules/anbase/setup-script";
import { ctxStreams, HUMAN_IO } from "../results/command-io";
import { detailLevelOf } from "../results/detail";
import {
  execFor,
  failureFrom,
  notAProjectFailure,
  withReservedStdout,
} from "../results/json-io";
import {
  NO_DATA,
  type NoData,
  unmetFloorData,
  warningData,
} from "../results/plan-parts";
import {
  type ManagedUpgradeData,
  managedUpgradeData,
  refreshData,
  type UpgradeData,
} from "../results/upgrade";
import {
  type ProjectUpgradeConfig,
  UpgradeFilesError,
  unmatchedUpgradeFiles,
} from "../upgrade-files";
import { type DetailLevel, VALUE_FLAG } from "./flags";
import { warnUnloaded } from "./unloaded";
import { createOnceUpgrade } from "./upgrade-create-once";
import { warnOlderCli } from "./upgrade-dropped";
import {
  applyFailure,
  blockedFailure,
  conflictedFailure,
  refusedTargets,
  unknownModulesFailure,
} from "./upgrade-failures";
import {
  DRY_RUN_LINE,
  filterNote,
  NOTHING_WRITTEN,
  plannedBeyondFilter,
  printPlan,
  printRefreshes,
  reportFills,
  reportUnanswered,
  unansweredModules,
} from "./upgrade-report";

export interface UpgradeOptions {
  /** Limit the report to files these modules own; empty means every module. */
  moduleIds: readonly string[];
  apply: boolean;
  /** Drifted paths to replace with the new render. */
  adopt: readonly string[];
  /** `<path>` or `<path>:<key>` of patched-file conflicts that keep the local side. */
  keep: readonly string[];
  /** `<path>` or `<path>:<key>` of patched-file conflicts that take anbase's side. */
  take: readonly string[];
  /** Raw `--answer <module>.<key>=<value>` flags. */
  answers: readonly string[];
  /** Migrate the project to this npm scope. */
  scope?: string;
  /** Allow `--adopt` of files owned by modules whose answers were never recorded. */
  assumeDefaults: boolean;
  /** With module ids, also plan the files wired to them (observers, hook writes); default `true`. */
  wiring?: boolean;
  /** Raise ranges in `BUMP_SCOPES` below what the render installs, and ranges below a module's floor; default `true`. */
  bump?: boolean;
  /** Packages to add to, and remove from, the project's recorded pins. */
  pin?: readonly string[];
  unpin?: readonly string[];
  cwd: string;
  /** Raw `--detail summary|full`: how much the --json result holds; `summary` by default. */
  detail?: string;
  /** Test seams; the CLI uses git and the project's biome. */
  merger?: TemplateMerger;
  modules?: readonly AnswerableModule[];
  format?: RenderFormatter;
  formatWritten?: WrittenFormatter;
  exec?: UpgradeExec;
  /** How a create-once `--apply` takes each pending change; the scaffold's `applyChange` by default. */
  applyChange?: typeof applyChange;
}

export type UpgradeResult = UpgradeData | NoData;
type UpgradeOutcome = CommandOutcome<UpgradeResult>;

type Upgrade = (
  opts: UpgradeOptions,
  cwd: string,
  manifest: Manifest,
  io: CommandIo,
  detail: DetailLevel,
) => Promise<UpgradeOutcome>;

/** A managed project merges template changes; a create-once one owns its files. */
const UPGRADES: Readonly<Record<OwnershipMode, Upgrade>> = {
  [OWNERSHIP_MODE.managed]: managedUpgrade,
  [OWNERSHIP_MODE.createOnce]: createOnceUpgrade,
};

export async function upgradeCommand(
  opts: UpgradeOptions,
  io: CommandIo = HUMAN_IO,
): Promise<UpgradeOutcome> {
  return await withReservedStdout(io, () => runUpgrade(opts, io));
}

async function runUpgrade(
  opts: UpgradeOptions,
  io: CommandIo,
): Promise<UpgradeOutcome> {
  const detail = detailLevelOf(opts.detail);
  const cwd = resolve(opts.cwd);
  const manifest = await readManifest(cwd);
  if (!manifest) return { data: NO_DATA, failure: notAProjectFailure(io, cwd) };
  const unknown = opts.moduleIds.filter((id) => !(id in manifest.modules));
  if (unknown.length > 0) {
    return { data: NO_DATA, failure: unknownModulesFailure(io, unknown) };
  }
  return await UPGRADES[ownershipOf(manifest)](opts, cwd, manifest, io, detail);
}

/** What a managed upgrade read before it renders: modules, answers, pins and the per-file config. */
interface ManagedInputs {
  cwd: string;
  manifest: Manifest;
  modules: readonly AnswerableModule[];
  applied: readonly AnswerableModule[];
  /** The manifest with `{}` recorded for modules that take no answers. */
  recorded: Manifest;
  upgradeConfig: ProjectUpgradeConfig;
  answers: Record<string, Answers>;
  pinned: string[];
  unanswered: readonly AnswerableModule[];
  fills: readonly RecordedBeforeFill[];
}

type Loaded = { inputs: ManagedInputs } | { failure: CliError };

async function loadManaged(
  opts: UpgradeOptions,
  cwd: string,
  manifest: Manifest,
  io: CommandIo,
): Promise<Loaded> {
  let modules: readonly AnswerableModule[];
  let upgradeConfig: ProjectUpgradeConfig;
  try {
    upgradeConfig = await projectUpgradeConfig(cwd);
    modules = opts.modules ?? (await listModules(cwd));
  } catch (err) {
    if (!(err instanceof UpgradeFilesError)) throw err;
    return { failure: failureFrom(io, err) };
  }
  await warnUnloaded(cwd, manifest, modules);
  warnOlderCli(CLI_VERSION, manifest.cliVersion);
  const appliedIn = (all: readonly AnswerableModule[]) =>
    all.filter((m) => m.id in manifest.modules);
  let applied = appliedIn(modules);
  let answers: Record<string, Answers>;
  let pinned: string[];
  try {
    answers = parseAnswers(opts.answers, applied, manifest);
    pinned = resolvePins(manifest.pinned, opts.pin ?? [], opts.unpin ?? []);
  } catch (err) {
    if (!(err instanceof AnswerError || err instanceof PinError)) throw err;
    return { failure: failureFrom(io, err) };
  }
  const cliStays = opts.bump === false || pinned.includes(CLI_PACKAGE);
  if (cliStays && (await declaresOlderCli(projectFiles(cwd)))) {
    modules = modules.map((m) =>
      m.id === ANBASE_MODULE_ID ? withoutSetupScript(m) : m,
    );
    applied = appliedIn(modules);
  }
  const unanswered = unansweredModules(applied, manifest.modules, answers);
  const fills = recordedBeforeFills(applied, manifest, answers);
  const recorded = withAnswerlessRecorded(manifest, applied);
  const inputs = { cwd, manifest, modules, applied, recorded, upgradeConfig };
  return { inputs: { ...inputs, answers, pinned, unanswered, fills } };
}

/** The project's files, read as they are on disk. */
function projectFiles(cwd: string) {
  return {
    exists: async (path: string) => existsSync(join(cwd, path)),
    read: async (path: string) => readFileSync(join(cwd, path), "utf8"),
  };
}

type Planned = { plan: UpgradePlan } | { failure: CliError };

async function planManaged(
  inputs: ManagedInputs,
  opts: UpgradeOptions,
  io: CommandIo,
): Promise<Planned> {
  const { cwd, upgradeConfig } = inputs;
  const listed = await floorWorkspaces(cwd);
  try {
    const plan = await planUpgrade({
      cwd,
      manifest: inputs.recorded,
      modules: inputs.modules,
      merger: opts.merger ?? createMerger("git"),
      only: opts.moduleIds.length > 0 ? opts.moduleIds : undefined,
      wiring: opts.wiring ?? true,
      bumpScopes: BUMP_SCOPES,
      floorWorkspaces: listed.workspaces,
      pinned: inputs.pinned,
      adopt: opts.adopt,
      keep: opts.keep,
      take: opts.take,
      patchFiles: upgradeConfig.files,
      fileDefaults: upgradeConfig.defaults,
      format: opts.format ?? renderFormatter(cwd),
      scope: opts.scope,
      answers: withFills(inputs.answers, inputs.fills),
      cliVersion: CLI_VERSION,
      log: ctxStreams(io).log,
    });
    const warnings = [...plan.warnings, ...listed.warnings];
    return { plan: { ...plan, warnings } };
  } catch (err) {
    const usage =
      err instanceof InvalidScopeError ||
      err instanceof ResolutionTargetError ||
      err instanceof UpgradeRefusedError ||
      err instanceof ModuleFloorShapeError;
    if (!usage) throw err;
    const details = err instanceof UpgradeRefusedError ? [NOTHING_WRITTEN] : [];
    return { failure: failureFrom(io, err, details) };
  }
}

function warnUnmatchedFiles(inputs: ManagedInputs, plan: UpgradePlan): void {
  const unmatched = unmatchedUpgradeFiles(
    inputs.upgradeConfig.files,
    plan.rendered,
  );
  if (!unmatched.length) return;
  console.log(
    colors.yellow(WARN_LABEL),
    `${CONFIG_FILE} upgrade.files names files no module renders, so they change nothing: ${unmatched.join(", ")}`,
  );
}

/** Managed content the project's refreshes would change after the merge, and what they warned about. */
interface RefreshPlan {
  stale: readonly StaleRefresh[];
  warnings: readonly ModuleWarning[];
}

/** The manifest as `--apply` records it: the plan's scope, answers, versions and pins over the recorded one. */
function appliedManifest(recorded: Manifest, plan: UpgradePlan): Manifest {
  const next = structuredClone(recorded);
  next.scope = plan.scope;
  for (const [id, answers] of Object.entries(plan.answers)) {
    const entry = next.modules[id];
    if (entry) entry.answers = answers;
  }
  for (const [id, version] of Object.entries(plan.versions)) {
    const entry = next.modules[id];
    if (entry) entry.version = version;
  }
  next.pinned = plan.pinned.length ? plan.pinned : undefined;
  return next;
}

/** What `--apply`'s refresh would change, read from the project as it is now with the manifest `--apply` records. */
async function planRefreshes(
  inputs: ManagedInputs,
  plan: UpgradePlan,
  io: CommandIo,
): Promise<RefreshPlan> {
  const warnings: ModuleWarning[] = [];
  const view = await createProjectView({
    cwd: inputs.cwd,
    manifest: appliedManifest(inputs.recorded, plan),
    log: ctxStreams(io).log,
    files: inputs.upgradeConfig.files,
    fileDefaults: inputs.upgradeConfig.defaults,
    onWarning: (warning) => warnings.push(warning),
  });
  const stale = await staleRefreshes(view, lookupOf(inputs.modules));
  return { stale, warnings };
}

function lookupOf(
  modules: readonly AnswerableModule[],
): (id: string) => AnswerableModule | undefined {
  const byId = new Map(modules.map((module) => [module.id, module] as const));
  return (id) => byId.get(id);
}

/** One managed upgrade, planned: what it reports and what `--apply` writes. */
interface ManagedRun {
  inputs: ManagedInputs;
  plan: UpgradePlan;
  refreshes: RefreshPlan;
  blocked: readonly PatchedFile[];
  skipBumps: boolean;
  /** The result, with the warnings the after-apply steps recorded after the plan's. */
  result: (
    wrote: boolean,
    applyWarnings?: readonly ModuleWarning[],
    refreshed?: readonly StaleRefresh[],
  ) => ManagedUpgradeData;
}

async function managedUpgrade(
  opts: UpgradeOptions,
  cwd: string,
  manifest: Manifest,
  io: CommandIo,
  detail: DetailLevel,
): Promise<UpgradeOutcome> {
  const loaded = await loadManaged(opts, cwd, manifest, io);
  if ("failure" in loaded) return { data: NO_DATA, failure: loaded.failure };
  const { inputs } = loaded;
  reportUnanswered(inputs.unanswered);
  reportFills(inputs.fills);
  const planned = await planManaged(inputs, opts, io);
  if ("failure" in planned) return { data: NO_DATA, failure: planned.failure };
  const { plan } = planned;
  warnUnmatchedFiles(inputs, plan);
  const refused = refusedTargets(plan, inputs.unanswered, opts, io);
  if (refused) return { data: NO_DATA, failure: refused };
  const refreshes = await planRefreshes(inputs, plan, io);
  const run = managedRun(inputs, plan, refreshes, opts, detail);
  if (!io.json) printManagedPlan(run, opts);
  if (run.blocked.length) {
    const dryRunLine = opts.apply ? undefined : DRY_RUN_LINE;
    const failure = blockedFailure(run.blocked, io, dryRunLine);
    return { data: run.result(false), failure };
  }
  if (!opts.apply) {
    if (!io.json) console.log(colors.dim(DRY_RUN_LINE));
    return { data: run.result(false) };
  }
  return await applyManaged(run, opts, io);
}

function managedRun(
  inputs: ManagedInputs,
  plan: UpgradePlan,
  refreshes: RefreshPlan,
  opts: UpgradeOptions,
  detail: DetailLevel,
): ManagedRun {
  const skipBumps = opts.bump === false;
  const blocked = blockedPatches(plan);
  const data = managedUpgradeData({
    plan,
    manifest: inputs.manifest,
    apply: opts.apply,
    skipBumps,
    blocked,
    defaults: inputs.unanswered.map((m) => m.id),
    fills: inputs.fills,
    refreshes: refreshes.stale,
    detail,
  });
  const result = (
    wrote: boolean,
    applyWarnings: readonly ModuleWarning[] = [],
    refreshed: readonly StaleRefresh[] = [],
  ) => {
    // After a write, the refresh's own warnings and files describe the project; before it, the plan's.
    const refreshWarnings = wrote ? [] : refreshes.warnings;
    const warnings = [...plan.warnings, ...refreshWarnings, ...applyWarnings];
    const written = wrote ? refreshData(refreshed) : data.refreshes;
    return {
      ...data,
      applied: wrote,
      refreshes: written,
      warnings: warningData(warnings),
    };
  };
  return { inputs, plan, refreshes, blocked, skipBumps, result };
}

function printManagedPlan(run: ManagedRun, opts: UpgradeOptions): void {
  for (const warning of run.plan.warnings) {
    console.warn(colors.yellow(WARN_LABEL), warning.message);
  }
  printPlan(run.plan, run.inputs.manifest, run.skipBumps);
  printRefreshes(run.refreshes.stale);
  if (plannedBeyondFilter(run.plan, opts.moduleIds)) {
    console.log(colors.dim(filterNote(opts.moduleIds, opts.wiring !== false)));
  }
}

async function applyManaged(
  run: ManagedRun,
  opts: UpgradeOptions,
  io: CommandIo,
): Promise<UpgradeOutcome> {
  const { inputs, plan, skipBumps } = run;
  const applyWarnings: ModuleWarning[] = [];
  try {
    await applyUpgrade({
      cwd: inputs.cwd,
      manifest: inputs.recorded,
      plan,
      cliVersion: CLI_VERSION,
      formatWritten: opts.formatWritten ?? writtenFormatter(execFor(io)),
      exec: execFor(io, opts.exec),
      log: ctxStreams(io).log,
      onWarning: (warning) => applyWarnings.push(warning),
      bump: !skipBumps,
      patchFiles: inputs.upgradeConfig.files,
      fileDefaults: inputs.upgradeConfig.defaults,
    });
  } catch (err) {
    const failure = applyFailure(err, plan, skipBumps, io);
    if (!failure) throw err;
    const data = run.result(true, applyWarnings);
    if (!(err instanceof FloorUnmetError)) return { data, failure };
    const unmetFloors = unmetFloorData(err.unmet);
    const undeletedFiles = err.dropped;
    return { data: { ...data, unmetFloors, undeletedFiles }, failure };
  }
  const refreshed = await refreshManaged(inputs, io, applyWarnings);
  const data = run.result(true, applyWarnings, refreshed);
  const conflicted = conflictedFailure(io, plan);
  if (conflicted) return { data, failure: conflicted };
  if (!io.json) printApplied(plan);
  return { data };
}

/** The render cannot read installed packages, so managed content (an AGENTS.md block) is brought current on disk after the apply. */
async function refreshManaged(
  inputs: ManagedInputs,
  io: CommandIo,
  warnings: ModuleWarning[],
): Promise<readonly StaleRefresh[]> {
  const ctx = await createCtx({
    cwd: inputs.cwd,
    scope: inputs.manifest.scope,
    appName: inputs.manifest.appName,
    preset: inputs.manifest.preset,
    cliVersion: CLI_VERSION,
    onWarning: (warning) => warnings.push(warning),
    files: inputs.upgradeConfig.files,
    fileDefaults: inputs.upgradeConfig.defaults,
    ...ctxStreams(io),
  });
  return refreshModules(ctx, lookupOf(inputs.modules));
}

function printApplied(plan: UpgradePlan): void {
  const drifted = plan.files.filter(
    (f) => f.status === UPGRADE_STATUS.drift && !f.adopted,
  );
  if (drifted.length > 0) {
    console.log(
      colors.yellow("drift"),
      `${drifted.length} file(s) left as-is; pass ${flagSpelling(VALUE_FLAG.adopt)} <path> to take the new version.`,
    );
  }
  console.log(colors.green("Done."));
}
