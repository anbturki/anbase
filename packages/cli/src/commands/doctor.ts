import {
  createProjectView,
  FILE_KIND,
  FILE_KINDS,
  type FileKind,
  filesOfKind,
  isFloorBump,
  type Manifest,
  type Module,
  type ModuleWarning,
  mergeBumps,
  moduleFloors,
  OWNERSHIP_MODE,
  type OwnershipMode,
  ownershipOf,
  type PendingBump,
  planRangeBumps,
  readManifest,
  type StaleRefresh,
  staleRefreshes,
} from "@anbase/scaffold";
import { BOOLEAN_FLAG } from "../argv";
import {
  BUMP_SCOPE_LABEL,
  BUMP_SCOPES,
  bumpLine,
  bumpSections,
  checkProjectFloors,
  PIN_FLAGS,
  printFloorWarnings,
} from "../bumps";
import { colors } from "../colors";
import { CliError, HUMAN_STYLE } from "../contract/cli-error";
import { CLI_ERROR_CODE } from "../contract/codes";
import type { CommandIo, CommandOutcome } from "../contract/command-outcome";
import { CLI_COMMAND } from "../contract/commands";
import { cliErrorHint } from "../contract/hints";
import { assertJsonOnly, parseFields, project } from "../contract/select";
import { cliLine, flagSpelling, WARN_LABEL } from "../contract/spelling";
import { listModules } from "../discovery";
import {
  BEHIND_LEVELS,
  type BehindLevel,
  EJECT_DEFAULTS,
} from "../eject/constants";
import {
  collectEjected,
  type EjectedReport,
  printEjected,
} from "../eject/doctor-report";
import { EJECT_FLAG } from "../eject/flags";
import { pickOne } from "../eject/names";
import { type CommandRunner, defaultRunner } from "../eject/run";
import {
  type RecordedResource,
  recordedResources,
} from "../generators/resource/recorded";
import { ctxStreams, HUMAN_IO, outcomeExit } from "../results/command-io";
import {
  appliedModulesOf,
  belowMinimumOf,
  bumpOf,
  DOCTOR_SECTIONS,
  type DoctorData,
  type DoctorFiles,
  FINDING_SEVERITY,
  findingsOf,
} from "../results/doctor";
import { notAProjectFailure } from "../results/json-io";
import { VALUE_FLAG } from "./flags";
import { warnUnloaded } from "./unloaded";

export interface DoctorOptions {
  cwd: string;
  /** Test seam; the CLI discovers modules. */
  modules?: readonly Module[];
  /** Test seam: runs the package manager for the ejected packages' latest versions. */
  run?: CommandRunner;
  /** `--fail-behind`: fail when an ejected package's base is this far behind the latest release. */
  failBehind?: string;
  /** `--fields`: top-level sections to keep in the --json result. */
  fields?: string;
}

const NOT_A_PROJECT_DETAIL = `Is this an anbase project? Try running \`${cliLine(CLI_COMMAND.init)}\` first.`;

const APPLY = flagSpelling(BOOLEAN_FLAG.apply);

const KIND_LABEL: Record<FileKind, string> = {
  owned: "owned (anbase merges template changes in on upgrade)",
  patched: "patched (anbase updates its own keys on upgrade)",
  seeded: "seeded (yours: written once, never changed by anbase)",
};

/** What the range check found: the ranges below the minimum, or why it could not run. */
interface RangeCheck {
  modules?: readonly Module[];
  below: readonly PendingBump[];
  /** Floors that could not be compared, and workspaces that could not be listed. */
  floorWarnings: readonly ModuleWarning[];
  error?: string;
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** `anbase doctor` as a person runs it: prints the report, returns the exit code. */
export async function doctorCommand(opts: DoctorOptions): Promise<number> {
  return outcomeExit(await runDoctor(opts, HUMAN_IO));
}

export async function runDoctor(
  opts: DoctorOptions,
  io: CommandIo,
): Promise<CommandOutcome<Partial<DoctorData>>> {
  assertJsonOnly(io.json, { [VALUE_FLAG.fields]: opts.fields });
  const fields = parseFields(opts.fields, DOCTOR_SECTIONS);
  const failBehind = pickOne(
    EJECT_FLAG.failBehind,
    BEHIND_LEVELS,
    opts.failBehind,
    EJECT_DEFAULTS.failBehind,
  );
  const manifest = await readManifest(opts.cwd);
  if (!manifest) throw notAProjectFailure(io, opts.cwd, [NOT_A_PROJECT_DETAIL]);

  const ejected = await collectEjected({
    run: opts.run ?? defaultRunner,
    cwd: opts.cwd,
    manifest,
    failBehind,
  });
  const ranges = await checkRanges(opts, manifest);
  const refreshes = await checkRefreshes(
    opts.cwd,
    manifest,
    ranges.modules,
    io,
  );
  const resources = await recordedResources(opts.cwd, manifest);
  const data = doctorData(manifest, ejected, ranges, refreshes, resources);
  if (!io.json) await printDoctor(opts.cwd, manifest, data, ranges, failBehind);

  const shaped = fields ? project(data, fields) : data;
  const failure = checkFailure(data);
  return { data: shaped, failure };
}

/** Human output already printed every finding, so the failure itself prints nothing. */
function checkFailure(data: DoctorData): CliError | undefined {
  const errors = data.findings.filter(
    (finding) => finding.severity === FINDING_SEVERITY.error,
  );
  if (!errors.length) return undefined;
  return new CliError({
    code: CLI_ERROR_CODE.CHECK_FAILED,
    message: `doctor found ${errors.length} problem(s): ${errors.map((f) => f.code).join(", ")}.`,
    hint: cliErrorHint(CLI_ERROR_CODE.CHECK_FAILED),
    human: { style: HUMAN_STYLE.silent },
  });
}

async function checkRanges(
  opts: DoctorOptions,
  manifest: Manifest,
): Promise<RangeCheck> {
  let modules: readonly Module[];
  try {
    modules = opts.modules ?? (await listModules(opts.cwd));
  } catch (err) {
    return { below: [], floorWarnings: [], error: messageOf(err) };
  }
  // Floors need no render, so a render that fails never hides one.
  const floors = await checkProjectFloors(
    opts.cwd,
    moduleFloors(modules, manifest),
  );
  const checked = { modules, floorWarnings: floors.warnings };
  try {
    const imports = await planRangeBumps({
      cwd: opts.cwd,
      manifest,
      modules,
      scopes: BUMP_SCOPES,
    });
    return { ...checked, below: mergeBumps(imports, floors.bumps) };
  } catch (err) {
    return { ...checked, below: floors.bumps, error: messageOf(err) };
  }
}

/** Managed content the modules' refreshes would change, and what they warned about doing it. */
interface RefreshCheck {
  readonly stale: readonly StaleRefresh[];
  readonly warnings: readonly ModuleWarning[];
}

/** None when the modules could not load. */
async function checkRefreshes(
  cwd: string,
  manifest: Manifest,
  modules: readonly Module[] | undefined,
  io: CommandIo,
): Promise<RefreshCheck> {
  const warnings: ModuleWarning[] = [];
  if (modules === undefined) return { stale: [], warnings };
  const byId = new Map(modules.map((module) => [module.id, module] as const));
  const view = await createProjectView({
    cwd,
    manifest,
    log: ctxStreams(io).log,
    onWarning: (warning) => warnings.push(warning),
  });
  const stale = await staleRefreshes(view, (id) => byId.get(id));
  return { stale, warnings };
}

function unloadedIds(manifest: Manifest, modules: readonly Module[]): string[] {
  const loaded = new Set(modules.map((m) => m.id));
  return Object.keys(manifest.modules).filter((id) => !loaded.has(id));
}

function filesOf(manifest: Manifest): DoctorFiles | undefined {
  if (ownershipOf(manifest) === OWNERSHIP_MODE.createOnce) return undefined;
  const seeded = filesOfKind(manifest, FILE_KIND.seeded);
  return {
    owned: filesOfKind(manifest, FILE_KIND.owned).length,
    patched: filesOfKind(manifest, FILE_KIND.patched).length,
    seeded: seeded.length,
    seededPaths: seeded.map((path) => ({
      path,
      module: manifest.files[path]?.module ?? "",
    })),
  };
}

function doctorData(
  manifest: Manifest,
  ejected: readonly EjectedReport[],
  ranges: RangeCheck,
  refreshes: RefreshCheck,
  resources: readonly RecordedResource[],
): DoctorData {
  const below = ranges.below.map(belowMinimumOf);
  const report = {
    project: {
      name: manifest.appName,
      preset: manifest.preset,
      scope: manifest.scope,
      ownership: ownershipOf(manifest),
    },
    modules: appliedModulesOf(manifest),
    files: filesOf(manifest),
    ejected,
    belowMinimum: below,
    bumps: ranges.below.filter((bump) => !bump.pinned).map(bumpOf),
    unloaded: ranges.modules && unloadedIds(manifest, ranges.modules),
    refreshes: refreshes.stale.map(({ path, module }) => ({ path, module })),
    resources,
    moduleWarnings: refreshes.warnings,
    floorWarnings: ranges.floorWarnings,
  };
  const { moduleWarnings: _, floorWarnings: __, ...sections } = report;
  return { ...sections, findings: findingsOf(report, ranges.error) };
}

async function printDoctor(
  cwd: string,
  manifest: Manifest,
  data: DoctorData,
  ranges: RangeCheck,
  failBehind: BehindLevel,
): Promise<void> {
  const moduleIds = data.modules.map((mod) => mod.id);
  console.log(
    `${colors.green("ok")}  ${manifest.appName} (preset: ${manifest.preset})`,
  );
  console.log(`    scope: ${manifest.scope}`);
  console.log(
    `    modules: ${moduleIds.length ? moduleIds.join(", ") : "(none)"}`,
  );
  const ownership = ownershipOf(manifest);
  console.log(`    ownership: ${ownership}`);
  FILE_SUMMARIES[ownership](manifest);
  printEjected(data.ejected ?? [], failBehind);
  if (ranges.modules) await warnUnloaded(cwd, manifest, ranges.modules);
  if (ranges.error !== undefined) {
    console.log(
      colors.yellow(WARN_LABEL),
      `Could not check ${BUMP_SCOPE_LABEL} ranges: ${ranges.error}`,
    );
  }
  printFloorWarnings(ranges.floorWarnings);
  printPinned(ranges.below.filter((bump) => bump.pinned));
  printUnpinned(ranges.below.filter((bump) => !bump.pinned));
  printRefreshes(data.refreshes ?? []);
  printResources(data.resources ?? []);
}

function printResources(resources: readonly RecordedResource[]): void {
  if (!resources.length) return;
  console.log(`    resources: ${resources.map((r) => r.name).join(", ")}`);
  for (const resource of resources) {
    if (resource.missing === undefined) continue;
    console.log(
      colors.yellow(WARN_LABEL),
      `${resource.name}: ${resource.missing.join(", ")} no longer exist`,
    );
  }
}

function printRefreshes(
  refreshes: readonly { path: string; module: string }[],
): void {
  if (!refreshes.length) return;
  console.log("");
  console.log(
    colors.yellow(WARN_LABEL),
    `${refreshes.length} file(s) hold anbase-managed content that is behind the project:`,
  );
  for (const { path, module } of refreshes) {
    console.log(`    ${path} ${colors.dim(`(${module})`)}`);
  }
  console.log(
    `    Fix: \`${cliLine(CLI_COMMAND.upgrade, APPLY)}\` brings it current; only anbase's own part of each file changes.`,
  );
}

function printUnpinned(unpinned: readonly PendingBump[]): void {
  if (!unpinned.length) return;
  const floors = unpinned.filter(isFloorBump);
  const imports = unpinned.filter((bump) => !isFloorBump(bump));
  if (floors.length) {
    console.log("");
    console.log(
      colors.yellow(WARN_LABEL),
      `${floors.length} range(s) below a floor a module sets:`,
    );
    for (const bump of floors) console.log(bumpLine(bump));
  }
  if (imports.length) {
    console.log("");
    console.log(
      colors.yellow(WARN_LABEL),
      `${imports.length} ${BUMP_SCOPE_LABEL} range(s) below what generated code imports; typecheck can fail until they are raised:`,
    );
    for (const bump of imports) console.log(bumpLine(bump));
  }
  const pin = imports.length
    ? `; \`${cliLine(CLI_COMMAND.upgrade, flagSpelling(PIN_FLAGS.pin), "<package>", APPLY)}\` keeps an import range deliberately (never one below a floor)`
    : "";
  console.log(
    `    Fix: \`${cliLine(CLI_COMMAND.upgrade, APPLY)}\` raises them, or run \`bun add '<package>@<range>'\` in each workspace${pin}.`,
  );
}

/** Pinned ranges are the project's choice: reported, never a failure. */
function printPinned(pinned: readonly PendingBump[]): void {
  for (const section of bumpSections(pinned, false)) {
    console.log("");
    for (const line of section) console.log(line);
  }
}

const FILE_SUMMARIES: Readonly<
  Record<OwnershipMode, (manifest: Manifest) => void>
> = {
  [OWNERSHIP_MODE.managed]: printFiles,
  [OWNERSHIP_MODE.createOnce]: () => {
    console.log(
      "    files: every generated file is the project's; anbase records none",
    );
  },
};

/** Seeded files are listed by path: they are where the project's own code lives. */
function printFiles(manifest: Manifest): void {
  for (const kind of FILE_KINDS) {
    const paths = filesOfKind(manifest, kind);
    console.log(`    ${KIND_LABEL[kind]}: ${paths.length} file(s)`);
    if (kind !== FILE_KIND.seeded) continue;
    for (const path of paths) {
      const module = manifest.files[path]?.module;
      console.log(`      ${path} ${colors.dim(`(${module})`)}`);
    }
  }
  console.log(
    colors.dim(
      `    convert with \`${cliLine(CLI_COMMAND.ownership, OWNERSHIP_MODE.createOnce)}\` to own every file`,
    ),
  );
}
