import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  CANCELLED_MESSAGE,
  createCtx,
  type DryRun,
  dryRunModules,
  exists,
  InvalidScopeError,
  isValidScope,
  type Manifest,
  type Module,
  ModuleApplyError,
  newManifest,
  OWNERSHIP_DEFAULTS,
  prompts,
  type RunOptions,
  readManifest,
  run,
  type UpgradeExec,
} from "@anbase/scaffold";
import { slugify } from "@anbase/slug";
import { AnswerError, parseAnswers, withDefaultAnswers } from "../answers";
import { BOOLEAN_FLAG } from "../argv";
import { CLI_VERSION } from "../cli-version";
import { colors } from "../colors";
import type {
  CliError,
  CliErrorInit,
  CliNextStep,
} from "../contract/cli-error";
import { CLI_ERROR_CODE } from "../contract/codes";
import type { CommandIo, CommandOutcome } from "../contract/command-outcome";
import { CLI_COMMAND } from "../contract/commands";
import { errorCodeOf } from "../contract/error-map";
import { cliErrorHint } from "../contract/hints";
import { confirmedByYes } from "../contract/prompt-mode";
import { cliLine, flagSpelling } from "../contract/spelling";
import { modulesByIds } from "../discovery";
import { DEFAULT_FORMATTER } from "../formatter";
import { withDependencyOverrides } from "../modules/external-packages";
import { overridableSpecs } from "../modules/third-party";
import { getPreset, listPresets, type Preset, type PresetId } from "../presets";
import {
  ctxStreams,
  HUMAN_IO,
  outcomeExit,
  printedFailure,
} from "../results/command-io";
import {
  DRY_RUN_OUTRO,
  DRY_RUN_TITLE,
  dryRunData,
  formatDryRun,
} from "../results/dry-run";
import {
  APP_NAME_ARGUMENT,
  formatInitNextSteps,
  formatInitSummary,
  type InitData,
  type InitDryRunData,
  type InitProjectData,
  type InitRefusedData,
  initNextSteps,
  initResumeStep,
  unattendedInitLine,
} from "../results/init";
import { withReservedStdout } from "../results/json-io";
import { warningData } from "../results/plan-parts";
import {
  DEPENDENCY_FLAG,
  OVERRIDE_SUBJECT,
  overrideProblem,
  unusableOverrides,
} from "./dependency-overrides";
import { VALUE_FLAG } from "./flags";

export interface InitOptions {
  appName: string | undefined;
  preset: PresetId | undefined;
  scope: string | undefined;
  yes: boolean;
  force: boolean;
  cwd: string;
  /** Raw `--answer <module>.<key>=<value>` flags. */
  answers: readonly string[];
  /** `--dependency <name>@<range>`: installs a package the preset installs at this range, in place of anbase's. */
  dependencies?: readonly string[];
  /** Lists what the run would write, install and run, and writes nothing. */
  dryRun?: boolean;
  /** Test seam; the CLI spawns commands. */
  exec?: UpgradeExec;
}

const PRESET_FLAG = flagSpelling(VALUE_FLAG.preset);
const SCOPE_FLAG = flagSpelling(VALUE_FLAG.scope);
const FORCE_FLAG = flagSpelling(BOOLEAN_FLAG.force);
const DRY_RUN_TARGET_PREFIX = "anbase-init-dry-run-";

// validate-npm-package-name refuses a leading ".", "-" or "_" and "~" in new
// names, and create-next-app requires a name valid for new packages. A leading
// letter or digit also keeps the name from reading as a flag or a "~user" path.
const NPM_NAME = /^(?:@[a-z0-9][a-z0-9-._]*\/)?[a-z0-9][a-z0-9-._]*$/;

function validateAppName(name: string): string | null {
  if (name.length === 0) return "name cannot be empty";
  if (name.length > 214) return "name must be ≤ 214 characters";
  if (name.trim() !== name)
    return "name cannot have leading or trailing whitespace";
  if (name.toLowerCase() !== name) return "name must be lowercase";
  if (!NPM_NAME.test(name))
    return "name must be a valid npm package name: lowercase letters, digits, '-', '_' and '.', starting with a letter or digit";
  return null;
}

function deriveScope(appName: string): string {
  return `@${slugify(appName)}`;
}

async function isEmptyDir(path: string): Promise<boolean> {
  try {
    const entries = await readdir(path);
    return entries.length === 0;
  } catch {
    return true;
  }
}

async function pickPreset(appName: string, cwd: string): Promise<PresetId> {
  const presets = listPresets();
  return await prompts.select<PresetId>({
    message: "Pick a preset",
    flag: PRESET_FLAG,
    usage: unattendedInitLine(appName),
    cwd: resolve(cwd),
    options: presets.map((p) => ({
      value: p.id,
      label: p.available ? p.name : `${p.name} ${colors.gray("(planned)")}`,
      hint: p.description,
    })),
  });
}

/** Refusals before anything is written, as init always printed them. */
function refused(
  io: CommandIo,
  init: Omit<CliErrorInit, "human">,
  colour: (text: string) => string = colors.red,
): CliError {
  return printedFailure(io, init, () => {
    prompts.outro(colour(init.message));
  });
}

function appNameError(
  io: CommandIo,
  appName: string,
  reason: string,
): CliError {
  return refused(io, {
    code: CLI_ERROR_CODE.INVALID_FLAG_VALUE,
    message: `Invalid app name "${appName}": ${reason}`,
    param: APP_NAME_ARGUMENT,
  });
}

async function dryRunInit(
  targetDir: string,
  manifest: Manifest,
  modules: readonly Module[],
  runOptions: RunOptions,
): Promise<DryRun> {
  if (await exists(targetDir)) {
    return await dryRunModules({
      cwd: targetDir,
      manifest,
      modules,
      run: runOptions,
    });
  }
  const empty = await mkdtemp(join(tmpdir(), DRY_RUN_TARGET_PREFIX));
  try {
    return await dryRunModules({
      cwd: empty,
      manifest,
      modules,
      run: runOptions,
    });
  } finally {
    await rm(empty, { recursive: true, force: true });
  }
}

/** Exit code only, printing as the CLI always did; `main` uses `initOutcome`. */
export async function initCommand(opts: InitOptions): Promise<number> {
  return outcomeExit(await initOutcome(opts, HUMAN_IO));
}

/** Everything init settled before it asks to proceed. */
interface InitTarget {
  project: InitProjectData;
  preset: Preset;
  modules: readonly Module[];
  answers: ReturnType<typeof parseAnswers>;
}

type Settled = { target: InitTarget } | CommandOutcome<InitData>;

async function askAppName(opts: InitOptions): Promise<string> {
  if (opts.appName !== undefined) return opts.appName;
  return await prompts.text({
    message: "App name",
    placeholder: "my-app",
    defaultValue: "my-app",
    flag: APP_NAME_ARGUMENT,
    usage: unattendedInitLine(),
    cwd: resolve(opts.cwd),
    validate: (value) => validateAppName(value) ?? undefined,
  });
}

/** The name, scope and directory checks, before any question about the preset. */
async function targetRefusal(
  opts: InitOptions,
  io: CommandIo,
  base: InitRefusedData,
): Promise<CliError | undefined> {
  const nameError = validateAppName(base.app);
  if (nameError) return appNameError(io, base.app, nameError);
  if (!isValidScope(base.scope)) {
    return refused(io, {
      code: CLI_ERROR_CODE.INVALID_FLAG_VALUE,
      message: new InvalidScopeError(base.scope).message,
      param: SCOPE_FLAG,
    });
  }
  const notEmpty =
    (await exists(base.target)) && !(await isEmptyDir(base.target));
  if (!notEmpty || opts.force) return undefined;
  return refused(io, {
    code: CLI_ERROR_CODE.FILE_CONFLICT,
    message: `${base.target} already exists and is not empty. Choose another name or pass ${FORCE_FLAG} to apply into it.`,
    param: APP_NAME_ARGUMENT,
  });
}

async function settlePreset(
  opts: InitOptions,
  io: CommandIo,
  appName: string,
): Promise<{ preset: Preset } | { failure: CliError }> {
  const presetId = opts.preset ?? (await pickPreset(appName, opts.cwd));
  const preset = getPreset(presetId);
  if (!preset) {
    const failure = refused(io, {
      code: CLI_ERROR_CODE.INVALID_FLAG_VALUE,
      message: `Unknown preset: ${presetId}`,
      param: PRESET_FLAG,
    });
    return { failure };
  }
  if (preset.available) return { preset };
  const failure = refused(
    io,
    {
      code: CLI_ERROR_CODE.INVALID_FLAG_VALUE,
      message: `Preset "${preset.id}" is planned but not yet implemented. Use \`empty\` for now and run \`${cliLine(CLI_COMMAND.add)}\` later.`,
      param: PRESET_FLAG,
    },
    colors.yellow,
  );
  return { failure };
}

/** `--dependency` naming a package the preset does not install, or no usable range. */
function dependencyRefusal(
  io: CommandIo,
  moduleIds: readonly string[],
  dependencies: readonly string[],
): CliError | undefined {
  const installable = overridableSpecs(moduleIds);
  const unusable = unusableOverrides(installable, dependencies);
  if (!unusable.length) return undefined;
  const { message, hint } = overrideProblem(
    unusable,
    installable,
    OVERRIDE_SUBJECT.modules,
  );
  const init = {
    code: CLI_ERROR_CODE.INVALID_FLAG_VALUE,
    message,
    param: DEPENDENCY_FLAG,
    hint,
  };
  return printedFailure(io, init, () => {
    prompts.outro(colors.red(`${message}\n  ${hint}`));
  });
}

async function settleTarget(
  opts: InitOptions,
  io: CommandIo,
): Promise<Settled> {
  const appName = await askAppName(opts);
  const base = {
    app: appName,
    scope: opts.scope ?? deriveScope(appName),
    target: resolve(opts.cwd, appName),
  };
  const refusal = await targetRefusal(opts, io, base);
  if (refusal) return { data: base, failure: refusal };

  const settled = await settlePreset(opts, io, appName);
  if ("failure" in settled) return { data: base, failure: settled.failure };
  const { preset } = settled;
  const presetModules = modulesByIds(preset.modules);
  const project: InitProjectData = {
    ...base,
    preset: preset.id,
    modules: presetModules.map((m) => m.id),
  };
  const dependencies = opts.dependencies ?? [];
  const unusable = dependencyRefusal(io, project.modules, dependencies);
  if (unusable) return { data: project, failure: unusable };
  const modules = withDependencyOverrides(presetModules, dependencies);

  try {
    const answers = withDefaultAnswers(
      modules,
      parseAnswers(opts.answers, modules),
    );
    return { target: { project, preset, modules, answers } };
  } catch (err) {
    if (!(err instanceof AnswerError)) throw err;
    const failure = refused(io, {
      code: CLI_ERROR_CODE.INVALID_ANSWER,
      message: err.message,
    });
    return { data: project, failure };
  }
}

async function previewInit(
  target: InitTarget,
  existing: Manifest | null,
  runOptions: RunOptions,
  io: CommandIo,
): Promise<InitDryRunData> {
  const { project, modules } = target;
  const manifest =
    existing ??
    newManifest({
      scope: project.scope,
      appName: project.app,
      preset: project.preset,
      cliVersion: CLI_VERSION,
      ownership: OWNERSHIP_DEFAULTS.created,
    });
  const preview = await withReservedStdout(io, () =>
    dryRunInit(project.target, manifest, modules, runOptions),
  );
  if (!io.json) {
    prompts.note(formatDryRun(preview, modules), DRY_RUN_TITLE);
    prompts.outro(colors.dim(DRY_RUN_OUTRO));
  }
  return { ...project, ...dryRunData(preview), dryRun: true };
}

async function applyInit(
  target: InitTarget,
  runOptions: RunOptions,
  opts: InitOptions,
  io: CommandIo,
): Promise<CommandOutcome<InitData>> {
  const { project, modules } = target;
  const appName = project.app;
  const streams = ctxStreams(io);
  const ctx = await createCtx({
    cwd: project.target,
    scope: project.scope,
    appName,
    preset: project.preset,
    cliVersion: CLI_VERSION,
    ownership: OWNERSHIP_DEFAULTS.created,
    exec: opts.exec ?? streams.exec,
    log: streams.log,
  });

  try {
    await withReservedStdout(io, () => run(ctx, modules, runOptions));
  } catch (err) {
    if (!(err instanceof ModuleApplyError)) throw err;
    const resume = initResumeStep(appName, opts.cwd);
    const warnings = warningData(ctx.warnings);
    return {
      data: { ...project, warnings },
      failure: applyFailure(io, err, resume),
    };
  }

  if (!io.json) {
    prompts.outro(`${colors.green("Done.")}\n${formatInitNextSteps(appName)}`);
  }
  const next = initNextSteps(project.target);
  return { data: { ...project, next, warnings: warningData(ctx.warnings) } };
}

function applyFailure(
  io: CommandIo,
  err: ModuleApplyError,
  resume: CliNextStep,
): CliError {
  const appliedPrefix = err.appliedThisRun.length
    ? `Applied: ${err.appliedThisRun.join(", ")}.\n`
    : "";
  const code = errorCodeOf(err);
  return printedFailure(
    io,
    {
      code,
      message: `${appliedPrefix}${err.message}`,
      hint: cliErrorHint(code),
      next: [resume],
      cause: err,
    },
    () => {
      prompts.outro(
        colors.red(
          `${appliedPrefix}${err.message}\n  Manifest saved with completed modules. Re-run \`${resume.command}\` after fixing the issue to resume from "${err.moduleId}".`,
        ),
      );
    },
  );
}

/** Whether the person (or --yes) agreed to write; a no is DECLINED. */
async function proceedRefusal(
  opts: InitOptions,
  io: CommandIo,
  project: InitProjectData,
): Promise<CliError | undefined> {
  if (opts.yes) return undefined;
  const ok = await prompts.confirm({
    message: "Proceed?",
    initialValue: true,
    ...confirmedByYes(
      unattendedInitLine(project.app, project.preset),
      opts.cwd,
    ),
  });
  if (ok) return undefined;
  return refused(
    io,
    { code: CLI_ERROR_CODE.DECLINED, message: CANCELLED_MESSAGE },
    colors.yellow,
  );
}

function printSummary(target: InitTarget): void {
  const { project } = target;
  const summary = formatInitSummary({
    appName: project.app,
    scope: project.scope,
    preset: target.preset,
    modules: target.modules,
    targetDir: project.target,
  });
  prompts.note(summary, "Summary");
}

export async function initOutcome(
  opts: InitOptions,
  io: CommandIo,
): Promise<CommandOutcome<InitData>> {
  if (!io.json)
    prompts.intro(
      colors.bgCyan(colors.black(` ${cliLine(CLI_COMMAND.init)} `)),
    );

  const settled = await settleTarget(opts, io);
  if (!("target" in settled)) return settled;
  const { target } = settled;
  const { project } = target;
  if (!io.json) printSummary(target);

  // Resume semantics: if a previous init failed partway through, the
  // manifest already records the modules that succeeded. Skip them on this
  // pass so we pick up at the failed step. The user reaches this path only
  // by re-running init on a non-empty dir with --force; a fresh init has an
  // empty manifest, so skipApplied is a no-op.
  const existing = await readManifest(project.target);
  const appliedCount = existing ? Object.keys(existing.modules).length : 0;
  const isResume = appliedCount > 0;
  const runOptions: RunOptions = {
    skipApplied: isResume,
    answers: target.answers,
    formatter: DEFAULT_FORMATTER,
  };

  if (opts.dryRun) {
    return { data: await previewInit(target, existing, runOptions, io) };
  }

  const declined = await proceedRefusal(opts, io, project);
  if (declined) return { data: project, failure: declined };

  if (isResume && !io.json) {
    prompts.note(
      `Resuming from a previous run: ${appliedCount} modules already applied; the rest will be retried.`,
      "Resume",
    );
  }
  return await applyInit(target, runOptions, opts, io);
}
