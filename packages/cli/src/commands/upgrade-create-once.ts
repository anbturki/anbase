import {
  applyChange,
  createCtx,
  createProjectView,
  FloorUnmetError,
  isNewerVersion,
  isSemverVersion,
  MANIFEST_PATH,
  type Manifest,
  type Module,
  ModuleChangeShapeError,
  ModuleFloorShapeError,
  type ModuleWarning,
  type ModuleWarningSink,
  mergeBumps,
  moduleFloors,
  type PendingBump,
  type PendingChange,
  pendingChanges,
  planRangeBumps,
  RESOLUTION,
  refreshModules,
  reportChange,
  type StaleRefresh,
  staleRefreshes,
  type UpgradeExec,
  unmetFloors,
} from "@anbase/scaffold";
import {
  type RecordedBeforeFill,
  recordedBeforeFills,
  withFills,
} from "../answers";
import { BOOLEAN_FLAG } from "../argv";
import {
  BUMP_SCOPE_LABEL,
  BUMP_SCOPES,
  bumpSections,
  checkProjectFloors,
  installLine,
  PinError,
  printFloorWarnings,
  printPins,
  resolvePins,
  runRangeBumps,
} from "../bumps";
import { CLI_VERSION } from "../cli-version";
import { colors } from "../colors";
import type { CliError } from "../contract/cli-error";
import { CLI_ERROR_CODE } from "../contract/codes";
import type { CommandIo, CommandOutcome } from "../contract/command-outcome";
import { CLI_COMMAND } from "../contract/commands";
import {
  cliLine,
  ERROR_LABEL,
  flagSpelling,
  WARN_LABEL,
} from "../contract/spelling";
import { listModules } from "../discovery";
import { ctxStreams, printedFailure } from "../results/command-io";
import { execFor, failureFrom, labelledFailure } from "../results/json-io";
import { NO_DATA, type NoData, unmetFloorData } from "../results/plan-parts";
import {
  type CreateOnceUpgradeData,
  createOnceUpgradeData,
} from "../results/upgrade";
import { UpgradeFilesError } from "../upgrade-files";
import { VALUE_FLAG } from "./flags";
import { warnUnloaded } from "./unloaded";
import type { UpgradeOptions } from "./upgrade";
import { warnOlderCli } from "./upgrade-dropped";
import { printRefreshes, reportFills } from "./upgrade-report";

const APPLY = flagSpelling(BOOLEAN_FLAG.apply);
const NOTHING_RECORDED = "Nothing was recorded.";

/** Flags that change generated files, which a create-once project owns. */
function managedOnlyFlags(opts: UpgradeOptions): string[] {
  const given: Array<[string, boolean]> = [
    [VALUE_FLAG.adopt, opts.adopt.length > 0],
    [RESOLUTION.keep, opts.keep.length > 0],
    [RESOLUTION.take, opts.take.length > 0],
    [VALUE_FLAG.answer, opts.answers.length > 0],
    [VALUE_FLAG.scope, opts.scope !== undefined],
    [BOOLEAN_FLAG.assumeDefaults, opts.assumeDefaults],
    [BOOLEAN_FLAG.noWiring, opts.wiring === false],
  ];
  return given.filter(([, set]) => set).map(([flag]) => flagSpelling(flag));
}

interface MovedModule {
  id: string;
  recorded: string;
  current: string;
}

/** A recorded `cliVersion` that is not a version is treated as older, with a warning, and replaced. */
function newestCli(recorded: string | undefined): string {
  if (recorded === undefined) return CLI_VERSION;
  if (!isSemverVersion(recorded)) {
    console.log(
      colors.yellow(WARN_LABEL),
      `${MANIFEST_PATH} records cliVersion "${recorded}", which is not a version; --apply records ${CLI_VERSION}.`,
    );
  }
  return isNewerVersion(CLI_VERSION, recorded) ? CLI_VERSION : recorded;
}

/** Only a newer version is recorded: a pinned-back older CLI never lowers what the manifest says. */
const isNewer = isNewerVersion;

function movedModules(
  modules: readonly Module[],
  manifest: Manifest,
  only: readonly string[],
): MovedModule[] {
  const moved: MovedModule[] = [];
  for (const module of modules) {
    const recorded = manifest.modules[module.id]?.version;
    if (recorded === undefined || !isNewer(module.version, recorded)) continue;
    if (only.length && !only.includes(module.id)) continue;
    moved.push({ id: module.id, recorded, current: module.version });
  }
  return moved;
}

interface PlannedBumps {
  bumps: PendingBump[];
  /** The floor bumps alone, before the merge joins import modules to them. */
  floors: readonly PendingBump[];
  warnings: readonly ModuleWarning[];
}

/**
 * The import bumps the render calls for, merged with the applied modules'
 * floor bumps. Floors need no render: a render that fails skips only the
 * import bumps, with a warning, and every floor is still enforced.
 */
async function rangeBumps(
  cwd: string,
  manifest: Manifest,
  modules: readonly Module[],
): Promise<PlannedBumps> {
  const floors = await checkProjectFloors(cwd, moduleFloors(modules, manifest));
  const imports = await importBumps(cwd, manifest, modules);
  return {
    bumps: mergeBumps(imports, floors.bumps),
    floors: floors.bumps,
    warnings: floors.warnings,
  };
}

async function importBumps(
  cwd: string,
  manifest: Manifest,
  modules: readonly Module[],
): Promise<PendingBump[]> {
  try {
    return await planRangeBumps({
      cwd,
      manifest,
      modules,
      scopes: BUMP_SCOPES,
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    console.log(
      colors.yellow(WARN_LABEL),
      `Could not check ${BUMP_SCOPE_LABEL} ranges: ${reason}`,
    );
    return [];
  }
}

function printChanges(changes: readonly PendingChange[]): void {
  if (!changes.length) return;
  console.log("");
  console.log(
    colors.dim(
      `Changes to make by hand (${changes.length}); anbase does not edit your files:`,
    ),
  );
  for (const { module, change } of changes) {
    const report = reportChange(change);
    console.log(
      `  ${colors.cyan(module)} ${colors.dim(change.version)}  ${report.summary}`,
    );
    for (const step of report.nextSteps) console.log(`    - ${step}`);
  }
}

function printMoved(moved: readonly MovedModule[]): void {
  if (!moved.length) return;
  console.log("");
  console.log(colors.dim(`Module versions --apply records (${moved.length}):`));
  for (const { id, recorded, current } of moved) {
    console.log(`  ${id} ${colors.dim(`v${recorded} -> v${current}`)}`);
  }
}

async function runBumps(
  cwd: string,
  bumps: readonly PendingBump[],
  execute: UpgradeExec,
  io: CommandIo,
): Promise<CliError | undefined> {
  const { installs, failure } = await runRangeBumps(cwd, bumps, execute);
  if (!failure) return undefined;
  const recovery = `Nothing was recorded; raise the ranges by hand, then re-run \`${cliLine(CLI_COMMAND.upgrade, APPLY)}\`:`;
  const commands = installs.map(installLine);
  return printedFailure(
    io,
    {
      code: CLI_ERROR_CODE.COMMAND_FAILED,
      message: failure.message,
      hint: `${recovery}\n${commands.join("\n")}`,
      cause: failure,
    },
    () => {
      console.error(colors.red(ERROR_LABEL), failure.message);
      console.error(`       ${recovery}`);
      for (const line of commands) console.error(line);
    },
  );
}

/** What a create-once upgrade records and raises. */
interface CreateOncePlan {
  modules: readonly Module[];
  moved: readonly MovedModule[];
  changes: readonly PendingChange[];
  /** Answers the moved modules added since the recorded versions, kept at what the project rendered with. */
  fills: readonly RecordedBeforeFill[];
  /** Files the modules' refreshes bring current: anbase's own content inside project files. */
  refreshes: readonly StaleRefresh[];
  /** What the modules warned about while the plan read the project (a refresh that failed, a guideline left out). */
  warnings: readonly ModuleWarning[];
  pinned: string[];
  bumps: readonly PendingBump[];
  skipBumps: boolean;
  /** With `--no-bump`: modules whose floor stays unmet, kept at their recorded version. */
  heldBack: readonly string[];
  /** Floors that could not be compared, and workspaces that could not be listed: true before and after `--apply`. */
  floorWarnings: readonly ModuleWarning[];
}

function managedOnlyFailure(
  io: CommandIo,
  refused: readonly string[],
  param: string,
): CliError {
  return labelledFailure(io, {
    code: CLI_ERROR_CODE.INVALID_FLAG_VALUE,
    message: `${refused.join(", ")} only apply to a managed project. This project owns its generated files (create-once), so ${cliLine(CLI_COMMAND.upgrade)} never rewrites them: edit the files directly.`,
    param,
  });
}

type Planned = { plan: CreateOncePlan } | { failure: CliError };

async function planCreateOnce(
  opts: UpgradeOptions,
  cwd: string,
  manifest: Manifest,
  io: CommandIo,
): Promise<Planned> {
  let modules: readonly Module[];
  let pinned: string[];
  let changes: PendingChange[];
  try {
    modules = opts.modules ?? (await listModules(cwd));
    pinned = resolvePins(manifest.pinned, opts.pin ?? [], opts.unpin ?? []);
    changes = pendingChanges(modules, manifest, opts.moduleIds);
    moduleFloors(modules, manifest);
  } catch (err) {
    const usage =
      err instanceof UpgradeFilesError ||
      err instanceof PinError ||
      err instanceof ModuleChangeShapeError ||
      err instanceof ModuleFloorShapeError;
    if (!usage) throw err;
    return { failure: failureFrom(io, err) };
  }
  await warnUnloaded(cwd, manifest, modules);
  warnOlderCli(CLI_VERSION, manifest.cliVersion);
  const applied = modules.filter((m) => m.id in manifest.modules);
  const planned = await rangeBumps(cwd, { ...manifest, pinned }, applied);
  const skipBumps = opts.bump === false;
  const movable = movedModules(applied, manifest, opts.moduleIds);
  const unmet = skipBumps ? floorModules(planned.floors) : [];
  const heldBack = movable
    .map(({ id }) => id)
    .filter((id) => unmet.includes(id));
  const moved = movable.filter(({ id }) => !heldBack.includes(id));
  const fills = recordedBeforeFills(
    applied.filter((m) => moved.some(({ id }) => id === m.id)),
    manifest,
  );
  const upgraded = upgradedManifest(manifest, moved, fills);
  const lookup = lookupOf(modules);
  const warnings: ModuleWarning[] = [];
  const view = await createProjectView({
    cwd,
    manifest: upgraded,
    log: ctxStreams(io).log,
    onWarning: (warning) => warnings.push(warning),
  });
  const refreshes = await staleRefreshes(view, lookup);
  return {
    plan: {
      modules,
      moved,
      changes,
      fills,
      refreshes,
      warnings,
      pinned,
      bumps: planned.bumps,
      floorWarnings: planned.warnings,
      skipBumps,
      heldBack,
    },
  };
}

/** The modules whose floor `--no-bump` leaves unmet. */
function floorModules(floors: readonly PendingBump[]): string[] {
  return [...new Set(floors.flatMap((bump) => bump.modules))].sort();
}

function lookupOf(
  modules: readonly Module[],
): (id: string) => Module | undefined {
  const byId = new Map(modules.map((module) => [module.id, module] as const));
  return (id) => byId.get(id);
}

/** The manifest as `--apply` records it: moved modules at their new versions, with their filled answers. */
function upgradedManifest(
  manifest: Manifest,
  moved: readonly MovedModule[],
  fills: readonly RecordedBeforeFill[],
): Manifest {
  const next = structuredClone(manifest);
  recordFills(next, fills);
  for (const { id, current } of moved) {
    const entry = next.modules[id];
    if (entry) entry.version = current;
  }
  return next;
}

function recordFills(
  manifest: Manifest,
  fills: readonly RecordedBeforeFill[],
): void {
  const recorded = Object.fromEntries(
    Object.entries(manifest.modules).map(([id, entry]) => [
      id,
      entry.answers ?? {},
    ]),
  );
  for (const [id, answers] of Object.entries(withFills(recorded, fills))) {
    const entry = manifest.modules[id];
    if (entry) entry.answers = answers;
  }
}

function resultOf(
  plan: CreateOncePlan,
  manifest: Manifest,
  apply: boolean,
  wrote: boolean,
  applyWarnings: readonly ModuleWarning[] = [],
  refreshed: readonly StaleRefresh[] = [],
): CreateOnceUpgradeData {
  const versions = plan.moved.map(({ id, recorded, current }) => ({
    module: id,
    from: recorded,
    to: current,
  }));
  // A written project is described by what the apply warned about; the plan's are the state it left.
  const stateWarnings = wrote ? [] : plan.warnings;
  const warnings = [...plan.floorWarnings, ...stateWarnings, ...applyWarnings];
  // A written project lists the files its refresh wrote, so one that failed to write is left out.
  const refreshes = wrote ? refreshed : plan.refreshes;
  return {
    ...createOnceUpgradeData({
      ...plan,
      apply,
      versions,
      manifest,
      warnings,
      refreshes,
    }),
    applied: wrote,
  };
}

/** Applies each change's own steps, then records the new versions and pins. */
async function record(
  plan: CreateOncePlan,
  cwd: string,
  manifest: Manifest,
  io: CommandIo,
  onWarning: ModuleWarningSink,
  take: typeof applyChange,
): Promise<readonly StaleRefresh[]> {
  const ctx = await createCtx({
    cwd,
    scope: manifest.scope,
    appName: manifest.appName,
    preset: manifest.preset,
    cliVersion: newestCli(manifest.cliVersion),
    manifest,
    onWarning,
    ...ctxStreams(io),
  });
  for (const { module, change } of plan.changes) {
    if (!plan.heldBack.includes(module)) await take(change, ctx);
  }
  recordFills(ctx.manifest, plan.fills);
  for (const { id, current } of plan.moved) {
    const entry = ctx.manifest.modules[id];
    if (entry) entry.version = current;
  }
  ctx.manifest.pinned = plan.pinned.length ? plan.pinned : undefined;
  await ctx.saveManifest();
  return refreshModules(ctx, lookupOf(plan.modules));
}

/**
 * A create-once project owns every generated file, so upgrade merges no
 * template: it lists the changes modules shipped since the recorded
 * versions, raises `@anbase/*` ranges, and with `--apply` records the new
 * versions, the way `nx migrate` and `ng update` move a version baseline.
 */
export async function createOnceUpgrade(
  opts: UpgradeOptions,
  cwd: string,
  manifest: Manifest,
  io: CommandIo,
): Promise<CommandOutcome<CreateOnceUpgradeData | NoData>> {
  const refused = managedOnlyFlags(opts);
  const [firstRefused] = refused;
  if (firstRefused !== undefined) {
    return {
      data: NO_DATA,
      failure: managedOnlyFailure(io, refused, firstRefused),
    };
  }
  const planned = await planCreateOnce(opts, cwd, manifest, io);
  if ("failure" in planned) return { data: NO_DATA, failure: planned.failure };
  const { plan } = planned;
  const result = (
    wrote: boolean,
    warnings?: readonly ModuleWarning[],
    refreshed?: readonly StaleRefresh[],
  ) => resultOf(plan, manifest, opts.apply, wrote, warnings, refreshed);
  if (!io.json) printReport(plan, manifest);
  if (!opts.apply) {
    if (!io.json) {
      console.log("");
      console.log(
        colors.dim(`Dry run: nothing written. Re-run with ${APPLY}.`),
      );
    }
    return { data: result(false) };
  }
  if (!plan.skipBumps) {
    const execute = execFor(io, opts.exec);
    const failure = await runBumps(cwd, plan.bumps, execute, io);
    if (failure) return { data: result(false), failure };
    const unmet = await unmetFloors(cwd, plan.bumps);
    if (unmet.length) {
      const err = new FloorUnmetError(unmet);
      return {
        data: { ...result(false), unmetFloors: unmetFloorData(unmet) },
        failure: failureFrom(io, err, [NOTHING_RECORDED]),
      };
    }
  }
  const warnings: ModuleWarning[] = [];
  let refreshed: readonly StaleRefresh[] = [];
  try {
    const onWarning = (warning: ModuleWarning) => warnings.push(warning);
    const take = opts.applyChange ?? applyChange;
    refreshed = await record(plan, cwd, manifest, io, onWarning, take);
  } catch (err) {
    return { data: result(false, warnings), failure: failureFrom(io, err) };
  }
  if (!io.json) {
    console.log("");
    console.log(colors.green("Done."));
  }
  return { data: result(true, warnings, refreshed) };
}

function printReport(plan: CreateOncePlan, manifest: Manifest): void {
  console.log(
    colors.dim(
      "This project owns its generated files (create-once): upgrade records module versions, raises package ranges and refreshes only the content anbase marks as its own (the AGENTS.md block); it never edits the rest of your files.",
    ),
  );
  printMoved(plan.moved);
  printChanges(plan.changes);
  printRefreshes(plan.refreshes);
  if (plan.fills.length) {
    console.log("");
    reportFills(plan.fills);
  }
  printPins(manifest, plan.pinned);
  printFloorWarnings(plan.floorWarnings);
  printHeldBack(plan.heldBack);
  for (const section of bumpSections(plan.bumps, plan.skipBumps)) {
    console.log("");
    for (const line of section) console.log(line);
  }
}

function printHeldBack(heldBack: readonly string[]): void {
  if (!heldBack.length) return;
  console.log("");
  console.log(
    colors.yellow(WARN_LABEL),
    `${heldBack.join(", ")} stay at their recorded version: ${flagSpelling(BOOLEAN_FLAG.noBump)} leaves their floor unmet, so ${APPLY} records them only once their ranges reach it.`,
  );
}
