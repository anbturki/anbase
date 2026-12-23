import { resolve } from "node:path";
import {
  type Answers,
  type Ctx,
  createCtx,
  type DryRun,
  dryRunModules,
  FloorUnmetError,
  MANIFEST_PATH,
  type Manifest,
  type Module,
  ModuleApplyError,
  type ModuleWarning,
  mergeRecordedAnswers,
  type PendingBump,
  prompts,
  type RunOptions,
  readManifest,
  run,
  type UpgradeExec,
  unmetFloors,
} from "@anbase/scaffold";
import {
  type AnswerableModule,
  AnswerError,
  defaultAnswers,
  parseAnswers,
  recordedBeforeFills,
  withDefaultAnswers,
  withFills,
} from "../answers";
import { PinError, printFloorWarnings, resolvePins } from "../bumps";
import { CLI_VERSION } from "../cli-version";
import { colors } from "../colors";
import type { CliError } from "../contract/cli-error";
import { CLI_ERROR_CODE } from "../contract/codes";
import type { CommandIo, CommandOutcome } from "../contract/command-outcome";
import { CLI_COMMAND } from "../contract/commands";
import { confirmedByYes, YES_FLAG } from "../contract/prompt-mode";
import { cliLine } from "../contract/spelling";
import {
  CONFIG_FILE,
  listModules,
  projectUpgradeConfig,
  withTaskEnvSources,
} from "../discovery";
import { COMMAND_USAGE } from "../flags/usage";
import { DEFAULT_FORMATTER } from "../formatter";
import { withDependencyOverrides } from "../modules/external-packages";
import { COMPOSE_DATA_DIR } from "../modules/paths";
import { overridableSpecs } from "../modules/third-party";
import { checkModuleRenders } from "../render-check";
import { type AddData, addPlanData, withPreview } from "../results/add";
import { ctxStreams, HUMAN_IO, printedFailure } from "../results/command-io";
import { detailLevelOf } from "../results/detail";
import { printDryRun } from "../results/dry-run";
import {
  execFor,
  failureFrom,
  notAProjectFailure,
  withReservedStdout,
} from "../results/json-io";
import { missingArgumentFailure } from "../results/missing-argument";
import {
  NO_DATA,
  type NoData,
  unmetFloorData,
  warningData,
} from "../results/plan-parts";
import { type ProjectUpgradeConfig, UpgradeFilesError } from "../upgrade-files";
import { closureBumps, closureOf, findManifestConflicts } from "./add-closure";
import {
  applyFailure,
  conflictFailure,
  dependencyFailure,
  MODULE_ID_ARGUMENT,
  registrationFailure,
  runBumps,
} from "./add-failures";
import { alreadyApplied, printPlan } from "./add-report";
import { findTarget } from "./add-target";
import {
  OVERRIDE_SUBJECT,
  type OverrideProblem,
  overrideProblem,
  unusableOverrides,
} from "./dependency-overrides";
import type { DetailLevel } from "./flags";

export { findManifestConflicts, type ManifestConflict } from "./add-closure";

const FLOOR_RERUN = `The modules are applied and recorded; raise each range to its floor by hand, then run \`${cliLine(CLI_COMMAND.doctor)}\` to confirm.`;

export interface AddOptions {
  moduleId: string | undefined;
  yes: boolean;
  /**
   * Re-apply the target module even if the manifest already records it at
   * the current version. Used by the idempotency CI smoke; also useful for
   * end-users who edited a generated file and want to refresh from source.
   * Only re-applies the *target* - already-applied transitive requires are
   * still skipped.
   */
  force: boolean;
  cwd: string;
  /** Raw `--answer <module>.<key>=<value>` flags. */
  answers: readonly string[];
  /** Raise ranges in `BUMP_SCOPES` below what the applied modules install, and ranges below a module's floor; default `true`. */
  bump?: boolean;
  /** Packages to add to, and remove from, the project's recorded pins. */
  pin?: readonly string[];
  unpin?: readonly string[];
  /** `--dependency <name>@<range>`: installs a package the run installs at this range, in place of anbase's. */
  dependencies?: readonly string[];
  /** List what the add would write, install and record, and write nothing. */
  dryRun?: boolean;
  /** Raw `--detail summary|full`: how much the --json result holds; `summary` by default. */
  detail?: string;
  /** Test seams; the CLI discovers modules and spawns commands. */
  modules?: readonly Module[];
  exec?: UpgradeExec;
}

/**
 * A forced re-apply renders with the answers the manifest records, and an
 * `--answer` changes only its own key, the way `anbase upgrade` merges them.
 * A manifest too old to record answers stands for the declared defaults, and
 * an answer a module added later gets its `recordedBefore` value.
 */
export function withRecordedAnswers(
  forced: readonly AnswerableModule[],
  manifest: Manifest,
  passed: Readonly<Record<string, Answers>>,
): Record<string, Answers> {
  const given: Record<string, Answers> = {};
  for (const module of forced) given[module.id] = passed[module.id] ?? {};
  const fills = recordedBeforeFills(forced, manifest, passed);
  const byId = new Map(forced.map((module) => [module.id, module]));
  const unrecorded = (id: string): Answers => {
    const module = byId.get(id);
    return module ? defaultAnswers(module) : {};
  };
  return mergeRecordedAnswers(manifest, withFills(given, fills), {
    unrecorded,
  });
}

export type AddResult = AddData | NoData;
type AddOutcome = CommandOutcome<AddResult>;

/** What `add` read before it plans: the project and the module to add. */
interface AddTarget {
  cwd: string;
  manifest: Manifest;
  upgradeConfig: ProjectUpgradeConfig;
  /** The loaded modules, plus the target when it is a package not loaded yet. */
  modules: readonly Module[];
  target: Module;
  /** The package `anbase.config.ts` registers, for a third-party module. */
  registers?: string;
}

/** The modules a run applies and leaves, with what it records and raises. */
interface AddRun extends AddTarget {
  closure: readonly Module[];
  newcomers: readonly Module[];
  forced: readonly Module[];
  outdated: readonly Module[];
  answers: Record<string, Answers>;
  pinned: string[];
  dependencies: readonly string[];
  bumps: readonly PendingBump[];
  /** Floors that could not be compared, and workspaces that could not be listed. */
  floorWarnings: readonly ModuleWarning[];
  skipBumps: boolean;
  plan: AddData;
}

type Stopped = { outcome: AddOutcome };

function stopped(failure: CliError): Stopped {
  return { outcome: { data: NO_DATA, failure } };
}

export async function addCommand(
  opts: AddOptions,
  io: CommandIo = HUMAN_IO,
): Promise<AddOutcome> {
  return await withReservedStdout(io, () => runAdd(opts, io));
}

async function runAdd(opts: AddOptions, io: CommandIo): Promise<AddOutcome> {
  if (!opts.moduleId) {
    return { data: NO_DATA, failure: missingModuleId(io, opts.cwd) };
  }
  const found = await loadTarget(opts.moduleId, opts, io);
  if ("outcome" in found) return found.outcome;
  const planned = await planAdd(found, opts, io);
  if ("outcome" in planned) return planned.outcome;
  if (!io.json) {
    printPlan(planned);
    printFloorWarnings(planned.floorWarnings);
  }
  if (opts.dryRun === true) return await dryRun(planned, opts, io);
  return await confirmAndApply(planned, opts, io);
}

function missingModuleId(io: CommandIo, cwd: string): CliError {
  return missingArgumentFailure(io, {
    argument: MODULE_ID_ARGUMENT,
    message: "missing module id",
    usage: COMMAND_USAGE[CLI_COMMAND.add],
    cwd,
  });
}

async function loadTarget(
  moduleId: string,
  opts: AddOptions,
  io: CommandIo,
): Promise<AddTarget | Stopped> {
  const cwd = resolve(opts.cwd);
  const manifest = await readManifest(cwd);
  if (!manifest) return stopped(notAProjectFailure(io, cwd));

  let loaded: readonly Module[];
  let upgradeConfig: ProjectUpgradeConfig;
  try {
    upgradeConfig = await projectUpgradeConfig(cwd);
    loaded = opts.modules ?? (await listModules(cwd));
  } catch (err) {
    if (!(err instanceof UpgradeFilesError)) throw err;
    return stopped(failureFrom(io, err));
  }
  const found = await findTarget({ moduleId, cwd, yes: opts.yes, loaded }, io);
  if (!found.target) return stopped(found.failure);
  const { target, thirdParty } = found;
  const registering = thirdParty?.register === true;
  if (registering && opts.dryRun !== true) {
    const failure = await registrationFailure(cwd, thirdParty, io);
    if (failure) return stopped(failure);
  }
  const modules = loaded.includes(target)
    ? loaded
    : withTaskEnvSources([...loaded, target]);
  const registers = registering ? thirdParty?.packageName : undefined;
  return { cwd, manifest, upgradeConfig, modules, target, registers };
}

/** `--dependency` naming a package the modules this run applies do not install, or no usable range. */
function dependencyRefusal(
  applying: readonly Module[],
  dependencies: readonly string[],
): OverrideProblem | undefined {
  const installable = overridableSpecs(applying.map((m) => m.id));
  const unusable = unusableOverrides(installable, dependencies);
  if (!unusable.length) return undefined;
  return overrideProblem(unusable, installable, OVERRIDE_SUBJECT.modules);
}

/**
 * The closure the runner gets (it skips the applied modules), refused early
 * on a conflict with an applied module, which the runner cannot see.
 */
async function planAdd(
  found: AddTarget,
  opts: AddOptions,
  io: CommandIo,
): Promise<AddRun | Stopped> {
  const { manifest, target, modules } = found;
  const closure = closureOf(target.id, modules);
  const conflicts = findManifestConflicts(closure, manifest, (id) =>
    modules.find((m) => m.id === id),
  );
  if (conflicts.length) return stopped(conflictFailure(conflicts, io));

  const newcomers = closure.filter((m) => !manifest.modules[m.id]);
  const forced = opts.force ? [target] : [];
  const dependencies = opts.dependencies ?? [];
  const refused = dependencyRefusal([...newcomers, ...forced], dependencies);
  if (refused) return stopped(dependencyFailure(io, refused));
  const existing = manifest.modules[target.id];
  if (existing && !opts.force && !newcomers.length) {
    if (!io.json) {
      console.log(
        colors.yellow("noop"),
        alreadyApplied(target, existing.version),
      );
    }
    return { outcome: { data: noopData(target) } };
  }
  const resolved = await resolveAnswers(found, [...newcomers, ...forced], {
    newcomers,
    forced,
    opts,
    io,
  });
  if ("outcome" in resolved) return resolved;
  return await withBumps(
    { ...found, ...resolved, closure, newcomers, forced, dependencies },
    opts,
  );
}

interface AnswerInput {
  newcomers: readonly Module[];
  forced: readonly Module[];
  opts: AddOptions;
  io: CommandIo;
}

/**
 * The answers and pins the run records, checked against every module the
 * run renders. Only modules this run applies take answers: one the manifest
 * already records would silently ignore them.
 */
async function resolveAnswers(
  found: AddTarget,
  applying: readonly Module[],
  input: AnswerInput,
): Promise<{ answers: Record<string, Answers>; pinned: string[] } | Stopped> {
  const { manifest } = found;
  const { newcomers, forced, opts, io } = input;
  try {
    const passed = parseAnswers(opts.answers, applying, manifest);
    const answers = {
      ...withDefaultAnswers(newcomers, passed),
      ...withRecordedAnswers(forced, manifest, passed),
    };
    const pinned = resolvePins(
      manifest.pinned,
      opts.pin ?? [],
      opts.unpin ?? [],
    );
    await checkModuleRenders({
      cwd: found.cwd,
      manifest,
      modules: found.modules,
      applying,
      answers,
      files: found.upgradeConfig.files,
      fileDefaults: found.upgradeConfig.defaults,
    });
    return { answers, pinned };
  } catch (err) {
    if (err instanceof PinError) return stopped(failureFrom(io, err));
    if (!(err instanceof AnswerError)) throw err;
    return stopped(
      failureFrom(io, err, [
        `Change the answer, or the recorded one in ${MANIFEST_PATH}, then re-run. Nothing was applied.`,
      ]),
    );
  }
}

type Resolved = Omit<
  AddRun,
  | "outdated"
  | "bumps"
  | "floorWarnings"
  | "skipBumps"
  | "plan"
  | "answers"
  | "pinned"
> & { answers: Record<string, Answers>; pinned: string[] };

/** The applied modules the run leaves behind this CLI, and the ranges it raises for them. */
async function withBumps(run: Resolved, opts: AddOptions): Promise<AddRun> {
  const { manifest, closure, forced, pinned } = run;
  const applied = closure.filter(
    (m) => manifest.modules[m.id] && !forced.includes(m),
  );
  const outdated = applied.filter(
    (m) => manifest.modules[m.id]?.version !== m.version,
  );
  const planned = await closureBumps(
    run.cwd,
    { ...manifest, pinned },
    applied,
    closure,
  );
  const { bumps, warnings: floorWarnings } = planned;
  const skipBumps = opts.bump === false;
  const plan = addPlanData({
    ...run,
    outdated,
    bumps,
    floorWarnings,
    skipBumps,
  });
  return { ...run, outdated, bumps, floorWarnings, skipBumps, plan };
}

function runOptionsOf(run: AddRun): Omit<RunOptions, "onCommit"> {
  return {
    skipApplied: true,
    resolveModule: (id: string) => run.modules.find((m) => m.id === id),
    forceIds: run.forced.length
      ? new Set(run.forced.map((m) => m.id))
      : undefined,
    answers: run.answers,
    formatter: DEFAULT_FORMATTER,
  };
}

function recordedPins(pinned: readonly string[]): string[] | undefined {
  return pinned.length ? [...pinned] : undefined;
}

/** The run rendered against a scratch copy: what it would write, install and run. */
async function previewOf(run: AddRun): Promise<DryRun> {
  return await dryRunModules({
    cwd: run.cwd,
    manifest: { ...run.manifest, pinned: recordedPins(run.pinned) },
    modules: withDependencyOverrides(run.closure, run.dependencies),
    run: runOptionsOf(run),
    files: run.upgradeConfig.files,
    fileDefaults: run.upgradeConfig.defaults,
    skippedDirs: [COMPOSE_DATA_DIR],
  });
}

async function dryRun(
  run: AddRun,
  opts: AddOptions,
  io: CommandIo,
): Promise<AddOutcome> {
  const rendered = await previewOf(run);
  if (!io.json) {
    const registers =
      run.registers === undefined
        ? undefined
        : `Registers ${run.registers} in ${CONFIG_FILE}`;
    printDryRun(rendered, [...run.newcomers, ...run.forced], registers);
  }
  return { data: withPreview(run.plan, rendered, detailOf(opts)) };
}

function detailOf(opts: AddOptions): DetailLevel {
  return detailLevelOf(opts.detail);
}

async function confirmAndApply(
  run: AddRun,
  opts: AddOptions,
  io: CommandIo,
): Promise<AddOutcome> {
  if (!opts.yes) {
    const ok = await prompts.confirm({
      message: "Apply?",
      initialValue: true,
      ...confirmedByYes(
        cliLine(CLI_COMMAND.add, run.target.id, YES_FLAG),
        run.cwd,
      ),
    });
    if (!ok) return { data: run.plan, failure: declined(io) };
  }
  // Under --json the result lists the files the run changes, which only a
  // render against a scratch copy can tell before the real run writes them.
  const planned = io.json
    ? withPreview(run.plan, await previewOf(run), detailOf(opts))
    : run.plan;
  return await apply(run, planned, opts, io);
}

function declined(io: CommandIo): CliError {
  const message = "Cancelled.";
  return printedFailure(io, { code: CLI_ERROR_CODE.DECLINED, message }, () =>
    prompts.outro(colors.yellow(message)),
  );
}

async function apply(
  run: AddRun,
  planned: AddData,
  opts: AddOptions,
  io: CommandIo,
): Promise<AddOutcome> {
  const ctx = await createCtx({
    cwd: run.cwd,
    scope: run.manifest.scope,
    appName: run.manifest.appName,
    preset: run.manifest.preset,
    cliVersion: CLI_VERSION,
    exec: opts.exec ?? ctxStreams(io).exec,
    log: ctxStreams(io).log,
    files: run.upgradeConfig.files,
    fileDefaults: run.upgradeConfig.defaults,
  });
  ctx.manifest.pinned = recordedPins(run.pinned);
  const warned = (): AddData => ({
    ...planned,
    warnings: warningData([...run.floorWarnings, ...ctx.warnings]),
  });
  try {
    await runModules(ctx, run);
  } catch (err) {
    const failure = applyFailure(err, run.target, io, run.cwd);
    if (!failure) throw err;
    const completed =
      err instanceof ModuleApplyError ? err.appliedThisRun : undefined;
    return { data: { ...warned(), completed }, failure };
  }
  const applied = { ...warned(), applied: true };
  if (!run.skipBumps) {
    const execute = execFor(io, opts.exec);
    const failure = await runBumps(run.cwd, run.bumps, execute, io);
    if (failure) return { data: applied, failure };
    const unmet = await unmetFloors(run.cwd, run.bumps);
    if (unmet.length) {
      const err = new FloorUnmetError(unmet);
      const data = { ...applied, unmetFloors: unmetFloorData(unmet) };
      return { data, failure: failureFrom(io, err, [FLOOR_RERUN]) };
    }
  }
  if (!io.json) {
    prompts.outro(
      `${colors.green("Done.")}\n  Re-run \`bun run check\` if your editor stays stale.`,
    );
  }
  return { data: applied };
}

async function runModules(ctx: Ctx, addRun: AddRun): Promise<void> {
  const modules = withDependencyOverrides(addRun.closure, addRun.dependencies);
  await run(ctx, modules, runOptionsOf(addRun));
  await ctx.saveManifest();
}

function noopData(target: Module): AddData {
  return {
    module: target.id,
    applied: false,
    noop: true,
    added: [],
    forced: [],
    behind: [],
    files: [],
    installs: [],
    commands: [],
    bumps: [],
    warnings: [],
  };
}
