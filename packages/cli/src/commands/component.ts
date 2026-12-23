import { resolve } from "node:path";
import {
  type Ctx,
  createCtx,
  MANIFEST_PATH,
  type Manifest,
  readManifest,
  specName,
  type WrittenFormatter,
} from "@anbase/scaffold";
import { BOOLEAN_FLAG } from "../argv";
import { colors } from "../colors";
import type {
  CliError,
  CliErrorInit,
  CliNextStep,
} from "../contract/cli-error";
import { CLI_ERROR_CODE } from "../contract/codes";
import type { CommandIo, CommandOutcome } from "../contract/command-outcome";
import { CLI_COMMAND } from "../contract/commands";
import { nextStepIn } from "../contract/next-step";
import { cliLine, flagSpelling } from "../contract/spelling";
import { commandUsage } from "../flags/command-usage";
import { copiedFormatter } from "../formatter";
import { CLIENT_DIR } from "../modules/paths";
import {
  type RegistrySource,
  type RegistrySourceItem,
  selectRegistrySource,
} from "../registry/source";
import {
  ctxStreams,
  HUMAN_IO,
  outcomeExit,
  printedFailure,
  printLabelled,
} from "../results/command-io";
import type { ComponentData, ComponentEntry } from "../results/component";
import { DRY_RUN_OUTRO } from "../results/dry-run";
import { notAProjectMessage } from "../results/json-io";
import { missingArgumentFailure } from "../results/missing-argument";
import {
  availableComponents,
  collectPrerequisites,
  declaredPackages,
  existingPaths,
  itemPath,
  missingModule,
  missingPrerequisites,
  resolveRequested,
  sharedTargets,
  uniqueDependencies,
  withOverrides,
} from "./component-items";
import {
  DEPENDENCY_FLAG,
  OVERRIDE_SUBJECT,
  overrideProblem,
  unusableOverrides,
} from "./dependency-overrides";

export interface ComponentAddOptions {
  names: readonly string[];
  force: boolean;
  cwd: string;
  /** Overrides the hardcoded `apps/client` write root, for a project whose Next app lives elsewhere. */
  targetDir?: string;
  /**
   * Skips the `.anbase/manifest.json` requirement, for a plain retrofit into
   * an existing project that already has `@anbase/ui`'s tokens wired in via
   * plain `bun add` rather than `anbase init`. The "ui" module check and each
   * item's `requiresModules` check are both skipped the same way, since
   * neither can be verified without a manifest to read.
   */
  noManifest?: boolean;
  /** Injected for tests; production callers get `selectRegistrySource()`. */
  source?: RegistrySource;
  /** Lists the components, files and installs, and writes nothing. */
  dryRun?: boolean;
  /** Leaves the copied files as the registry wrote them: no biome pass. */
  skipFormat?: boolean;
  /** Injected for tests; production callers get biome over the copied files. */
  format?: WrittenFormatter;
  /** Copies the files and installs nothing. */
  noInstall?: boolean;
  /** `name@range` specs that replace the registry's own for this run. */
  dependencyOverrides?: readonly string[];
}

/** The usage line, without a `Usage:` prefix; the help table reads it from here. */
/**
 * `createCtx` requires `scope`/`appName`/`preset`, but this command's own
 * `write`/`exists`/`bunAdd` calls are all cwd-relative and never read them
 * back - only other modules template against those fields. Safe to stand in
 * for a real manifest's values when running with `--no-manifest`.
 */
const UNMANAGED_CTX_FIELD = "unmanaged";
const UI_MODULE = "ui";
const NOTHING_ADDED = "Nothing was added.";

const NAMES_ARGUMENT = "name...";

function fail(
  io: CommandIo,
  init: Omit<CliErrorInit, "human" | "message">,
  message: string,
  ...details: string[]
): CliError {
  return printedFailure(io, { ...init, message }, () =>
    printLabelled(message, details),
  );
}

function manifestProblem(
  io: CommandIo,
  manifest: Manifest | null,
  cwd: string,
): CliError {
  if (!manifest) {
    const hint = `Run \`${cliLine(CLI_COMMAND.init)}\` first, or pass ${flagSpelling(BOOLEAN_FLAG.noManifest)} to retrofit into an existing project that already has @anbase/ui wired in.`;
    return fail(
      io,
      { code: CLI_ERROR_CODE.NOT_A_PROJECT, hint },
      notAProjectMessage(cwd),
      hint,
    );
  }
  const hint = `Run \`${cliLine(CLI_COMMAND.add, UI_MODULE)}\` first - components render unstyled without @anbase/ui's tokens wired in.`;
  return fail(
    io,
    {
      code: CLI_ERROR_CODE.MISSING_DEPENDENCY,
      hint,
      next: [addModuleStep(UI_MODULE, cwd)],
    },
    `The "${UI_MODULE}" module isn't applied in this project.`,
    hint,
  );
}

function addModuleStep(moduleId: string, cwd: string): CliNextStep {
  return nextStepIn(cwd, {
    command: cliLine(CLI_COMMAND.add, moduleId),
    when: "then re-run component add",
  });
}

function entries(
  items: readonly RegistrySourceItem[],
  targetDir: string,
  prerequisite: boolean,
): ComponentEntry[] {
  return items.map((item) => ({
    id: item.id,
    files: item.files.map((file) => itemPath(targetDir, file.target)),
    prerequisite,
  }));
}

/** A module the components need that is not applied, or two of them writing one file. */
interface RequestedItems {
  requested: readonly RegistrySourceItem[];
  targetDir: string;
  cwd: string;
}

function requestedConflict(
  io: CommandIo,
  manifest: Manifest | null,
  { requested, targetDir, cwd }: RequestedItems,
): CliError | undefined {
  const moduleId = manifest ? missingModule(manifest, requested) : undefined;
  if (moduleId !== undefined) {
    return fail(
      io,
      {
        code: CLI_ERROR_CODE.MISSING_DEPENDENCY,
        next: [addModuleStep(moduleId, cwd)],
      },
      `The "${moduleId}" module isn't applied in this project.`,
      `Run \`${cliLine(CLI_COMMAND.add, moduleId)}\` first. ${NOTHING_ADDED}`,
    );
  }
  const shared = sharedTargets(requested);
  if (!shared.length) return undefined;
  const paths = shared.map((target) => itemPath(targetDir, target));
  return fail(
    io,
    { code: CLI_ERROR_CODE.FILE_CONFLICT, hint: paths.join(", ") },
    "These components write the same file, so they cannot be added together (nothing was added):",
    ...paths,
  );
}

/** Exit code only, printing as the CLI always did; `main` uses `componentAddOutcome`. */
export async function componentAddCommand(
  opts: ComponentAddOptions,
): Promise<number> {
  return outcomeExit(await componentAddOutcome(opts, HUMAN_IO));
}

type Outcome = CommandOutcome<ComponentData>;
const NONE: ComponentData = { components: [] };

async function missingNames(
  io: CommandIo,
  source: RegistrySource,
  cwd: string,
): Promise<CliError> {
  const available = `Available: ${await availableComponents(source)}`;
  return missingArgumentFailure(
    io,
    {
      argument: NAMES_ARGUMENT,
      message: "missing component name",
      usage: commandUsage(CLI_COMMAND.component),
      cwd,
    },
    [available],
  );
}

/** The manifest, or `null` with `--no-manifest`; the failure when the project cannot take components. */
async function readProject(
  opts: ComponentAddOptions,
  cwd: string,
  io: CommandIo,
): Promise<{ manifest: Manifest | null } | { failure: CliError }> {
  const manifest = await readManifest(cwd);
  const manifestUnusable = manifest ? !manifest.modules.ui : !opts.noManifest;
  if (manifestUnusable) return { failure: manifestProblem(io, manifest, cwd) };
  if (!manifest) {
    const say = io.json ? console.error : console.log;
    say(
      colors.yellow("warning"),
      `No ${MANIFEST_PATH} found - assuming the "${UI_MODULE}" module (and any component's requiresModules) are already applied.`,
    );
  }
  return { manifest };
}

type Requested =
  | { requested: readonly RegistrySourceItem[] }
  | { failure: CliError };

async function requestedItems(
  source: RegistrySource,
  names: readonly string[],
  io: CommandIo,
): Promise<Requested> {
  const { requested, unknown } = await resolveRequested(source, names);
  if (!unknown.length) return { requested };
  const available = `Available: ${await availableComponents(source)}`;
  const failure = fail(
    io,
    {
      code: CLI_ERROR_CODE.INVALID_FLAG_VALUE,
      param: `<${NAMES_ARGUMENT}>`,
      hint: available,
    },
    `Unknown component: ${unknown.join(", ")}`,
    available,
    NOTHING_ADDED,
  );
  return { failure };
}

/** What a run adds once every check passed: the prerequisites still missing and the packages. */
interface ComponentRun {
  ctx: Ctx;
  cwd: string;
  targetDir: string;
  requested: readonly RegistrySourceItem[];
  prerequisites: readonly RegistrySourceItem[];
  /** Packages to install: the registry's specs with overrides, less those already declared. */
  dependencies: string[];
  /** Every spec the components need, before declared ones are dropped. */
  needed: string[];
  data: ComponentData;
}

async function planRun(
  ctx: Ctx,
  base: Pick<ComponentRun, "cwd" | "targetDir" | "requested">,
  source: RegistrySource,
  opts: ComponentAddOptions,
  planned: ComponentData,
  declared: ReadonlySet<string>,
): Promise<ComponentRun> {
  const { targetDir, requested } = base;
  const allPrerequisites = await collectPrerequisites(source, requested);
  const prerequisites = await missingPrerequisites(
    ctx,
    targetDir,
    allPrerequisites,
  );
  const overrides = opts.dependencyOverrides ?? [];
  const needed = withOverrides(
    uniqueDependencies([...prerequisites, ...requested]),
    overrides,
  );
  const overridden = new Set(overrides.map(specName));
  const isDeclared = (entry: string) => {
    const name = specName(entry);
    return declared.has(name) && !overridden.has(name);
  };
  const dependencies = needed.filter((entry) => !isDeclared(entry));
  const missingIds = new Set(prerequisites.map((item) => item.id));
  const data: ComponentData = {
    components: [
      ...entries(prerequisites, targetDir, true),
      ...planned.components,
    ],
    skipped: allPrerequisites
      .filter((item) => !missingIds.has(item.id))
      .map((item) => item.id),
    dependencies,
    declared: needed.filter(isDeclared).map(specName),
    overrides,
    noInstall: opts.noInstall,
  };
  return { ...base, ctx, prerequisites, dependencies, needed, data };
}

function printDependencies(
  run: ComponentRun,
  opts: ComponentAddOptions,
  installLabel: string,
): void {
  const declared = run.data.declared ?? [];
  if (declared.length) {
    console.log(
      colors.dim("Already declared, left as they are:"),
      declared.join(" "),
    );
  }
  if (!run.dependencies.length) return;
  if (opts.noInstall) {
    console.log(
      colors.yellow(`Not installed (${flagSpelling(BOOLEAN_FLAG.noInstall)}):`),
      run.dependencies.join(" "),
    );
    return;
  }
  console.log(colors.cyan(installLabel), run.dependencies.join(" "));
}

function printDryRun(run: ComponentRun, opts: ComponentAddOptions): void {
  printItems(
    colors.cyan("Would add prerequisite"),
    run.prerequisites,
    run.targetDir,
  );
  printItems(colors.cyan("Would add"), run.requested, run.targetDir);
  printDependencies(run, opts, "Would install");
  console.log(colors.dim(DRY_RUN_OUTRO));
}

async function addItems(
  run: ComponentRun,
  opts: ComponentAddOptions,
  streams: ReturnType<typeof ctxStreams>,
): Promise<void> {
  const { ctx, targetDir } = run;
  const installs = opts.noInstall ? [] : run.dependencies;
  if (installs.length) await ctx.bunAdd(targetDir, installs);
  const written = [
    ...(await writeItems(ctx, targetDir, run.prerequisites, false)),
    ...(await writeItems(ctx, targetDir, run.requested, opts.force)),
  ];
  if (opts.skipFormat) return;
  const format = opts.format ?? copiedFormatter(streams.exec);
  await format(run.cwd, written);
}

function printAdded(run: ComponentRun, opts: ComponentAddOptions): void {
  printItems(
    colors.cyan("Added prerequisite"),
    run.prerequisites,
    run.targetDir,
  );
  printItems(colors.green("Added"), run.requested, run.targetDir);
  printDependencies(run, opts, "Installed");
  console.log(colors.dim("They are yours now: edit them freely."));
}

function overrideFailure(
  io: CommandIo,
  unusable: readonly string[],
  run: ComponentRun,
): CliError {
  const { message, hint } = overrideProblem(
    unusable,
    run.needed,
    OVERRIDE_SUBJECT.components,
  );
  return fail(
    io,
    { code: CLI_ERROR_CODE.INVALID_FLAG_VALUE, param: DEPENDENCY_FLAG, hint },
    message,
    hint,
    NOTHING_ADDED,
  );
}

function alreadyPresent(io: CommandIo, existing: readonly string[]): CliError {
  return fail(
    io,
    {
      code: CLI_ERROR_CODE.FILE_CONFLICT,
      param: flagSpelling(BOOLEAN_FLAG.force),
    },
    `Already present, pass ${flagSpelling(BOOLEAN_FLAG.force)} to overwrite (nothing was added):`,
    ...existing,
  );
}

/**
 * Registry items are copied source, not modules - they never touch
 * `.anbase/manifest.json`. The consumer edits the file afterward; a manifest
 * entry would let `remove` clobber those edits and confuse `doctor`'s
 * version-drift detection. Every name is checked before anything is written.
 */
export async function componentAddOutcome(
  opts: ComponentAddOptions,
  io: CommandIo,
): Promise<Outcome> {
  const source = opts.source ?? selectRegistrySource();
  const targetDir = opts.targetDir ?? CLIENT_DIR;
  if (!opts.names.length) {
    return { data: NONE, failure: await missingNames(io, source, opts.cwd) };
  }
  const cwd = resolve(opts.cwd);
  const project = await readProject(opts, cwd, io);
  if ("failure" in project) return { data: NONE, failure: project.failure };
  const { manifest } = project;
  const found = await requestedItems(source, opts.names, io);
  if ("failure" in found) return { data: NONE, failure: found.failure };
  const { requested } = found;
  const planned: ComponentData = {
    components: entries(requested, targetDir, false),
  };
  const conflict = requestedConflict(io, manifest, {
    requested,
    targetDir,
    cwd,
  });
  if (conflict !== undefined) return { data: planned, failure: conflict };
  return await addRequested(
    { opts, cwd, targetDir, manifest, requested, source, planned },
    io,
  );
}

interface AddRequest {
  opts: ComponentAddOptions;
  cwd: string;
  targetDir: string;
  manifest: Manifest | null;
  requested: readonly RegistrySourceItem[];
  source: RegistrySource;
  planned: ComponentData;
}

async function addRequested(req: AddRequest, io: CommandIo): Promise<Outcome> {
  const { opts, cwd, targetDir, manifest, requested } = req;
  const streams = ctxStreams(io);
  const ctx = await createCtx({
    cwd,
    scope: manifest?.scope ?? UNMANAGED_CTX_FIELD,
    appName: manifest?.appName ?? UNMANAGED_CTX_FIELD,
    preset: manifest?.preset ?? UNMANAGED_CTX_FIELD,
    ...streams,
  });
  const existing = opts.force
    ? []
    : await existingPaths(ctx, targetDir, requested);
  if (existing.length) {
    const failure = alreadyPresent(io, existing);
    return { data: { ...req.planned, existing }, failure };
  }
  const declared = await declaredPackages(ctx, targetDir);
  if ("problem" in declared) {
    const failure = fail(
      io,
      { code: CLI_ERROR_CODE.INVALID_CONFIG, hint: declared.problem },
      `Cannot read the packages ${targetDir} already declares: ${declared.problem}.`,
      `Fix ${targetDir}/package.json, then re-run. ${NOTHING_ADDED}`,
    );
    return { data: req.planned, failure };
  }
  const run = await planRun(
    ctx,
    { cwd, targetDir, requested },
    req.source,
    opts,
    req.planned,
    declared.names,
  );
  const unusable = unusableOverrides(
    run.needed,
    opts.dependencyOverrides ?? [],
  );
  if (unusable.length) {
    return { data: run.data, failure: overrideFailure(io, unusable, run) };
  }
  if (opts.dryRun) {
    if (!io.json) printDryRun(run, opts);
    return { data: { ...run.data, dryRun: true } };
  }
  await addItems(run, opts, streams);
  if (!io.json) printAdded(run, opts);
  return { data: { ...run.data, applied: true } };
}

async function writeItems(
  ctx: Ctx,
  targetDir: string,
  items: readonly RegistrySourceItem[],
  overwrite: boolean,
): Promise<string[]> {
  const written: string[] = [];
  for (const item of items) {
    for (const file of item.files) {
      const path = itemPath(targetDir, file.target);
      await ctx.write(path, file.content, { overwrite });
      written.push(path);
    }
  }
  return written;
}

function printItems(
  label: string,
  items: readonly RegistrySourceItem[],
  targetDir: string,
): void {
  for (const item of items) {
    console.log(label, `"${item.id}":`);
    for (const file of item.files) {
      console.log(`  ${colors.cyan(itemPath(targetDir, file.target))}`);
    }
  }
}
