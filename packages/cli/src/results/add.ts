import {
  type Answers,
  DRY_RUN_CHANGES,
  type DryRun,
  type DryRunChange,
  type Manifest,
  type Module,
  type ModuleWarning,
  type PendingBump,
  UPGRADE_STATUS,
} from "@anbase/scaffold";
import { DETAIL_LEVEL, type DetailLevel } from "../commands/flags";
import {
  type BumpData,
  bumpData,
  countEach,
  type InstallData,
  installData,
  type UnmetFloorData,
  type WarningData,
  warningData,
} from "./plan-parts";

export interface AddFileData {
  path: string;
  change: DryRunChange;
  modules: readonly string[];
  seeded?: boolean;
}

/** A file the applied modules write that already holds that content; listed with `--detail full`. */
export interface AddUnchangedFileData {
  path: string;
  module: string;
}

export interface AddCommandData {
  workspace: string;
  command: string;
}

/** A module the run leaves at its recorded version although this CLI renders a newer one. */
export interface BehindModuleData {
  module: string;
  recorded: string;
  current: string;
}

export type AddCounts = Record<
  DryRunChange | typeof UPGRADE_STATUS.unchanged,
  number
>;

/** `anbase add --json`: the changes only, with counts; bodies and diffs never. */
export type AddData = {
  module: string;
  /** `false` for a dry run, a noop, or a run that stopped before writing. */
  applied: boolean;
  /** The manifest already records the module, so nothing ran. */
  noop?: boolean;
  /** The package `anbase.config.ts` registers, for a third-party module. */
  registers?: string;
  added: readonly string[];
  forced: readonly string[];
  behind: readonly BehindModuleData[];
  files: readonly AddFileData[];
  installs: readonly InstallData[];
  commands: readonly AddCommandData[];
  bumps: readonly BumpData[];
  /** `--no-bump`: the bumps are listed, not run. */
  bumpsSkipped?: boolean;
  /** With `FLOOR_UNMET`: each range the run left below a module's floor. */
  unmetFloors?: readonly UnmetFloorData[];
  /** Modules a failed run applied before it stopped. */
  completed?: readonly string[];
  /** What the modules warned about; a dry run lists what the real run would. */
  warnings: readonly WarningData[];
  counts?: AddCounts;
  /** `--detail full` only. */
  unchanged?: readonly AddUnchangedFileData[];
  /** `--detail full` only: the answers recorded for each module the run applies. */
  answers?: Readonly<Record<string, Answers>>;
};

export interface AddPlanInput {
  target: Module;
  newcomers: readonly Module[];
  forced: readonly Module[];
  outdated: readonly Module[];
  manifest: Manifest;
  bumps: readonly PendingBump[];
  /** Floors that could not be compared, and workspaces that could not be listed. */
  floorWarnings: readonly ModuleWarning[];
  skipBumps: boolean;
  registers?: string;
}

function behindData(
  outdated: readonly Module[],
  manifest: Manifest,
): BehindModuleData[] {
  return outdated.map((module) => ({
    module: module.id,
    recorded: manifest.modules[module.id]?.version ?? "",
    current: module.version,
  }));
}

/** What the plan says before anything is rendered: the modules, bumps and registration. */
export function addPlanData(input: AddPlanInput): AddData {
  return {
    module: input.target.id,
    applied: false,
    registers: input.registers,
    added: input.newcomers.map((module) => module.id),
    forced: input.forced.map((module) => module.id),
    behind: behindData(input.outdated, input.manifest),
    files: [],
    installs: [],
    commands: [],
    bumps: bumpData(input.bumps),
    bumpsSkipped: input.skipBumps && input.bumps.length > 0,
    warnings: warningData(input.floorWarnings),
  };
}

/**
 * Files the applied modules record in the manifest the run would write but
 * did not change. Patched files are recorded under one module, so the count
 * is of recorded paths, not of every write.
 */
function unchangedFiles(
  preview: DryRun,
  appliedIds: ReadonlySet<string>,
): AddUnchangedFileData[] {
  const changed = new Set(preview.files.map((file) => file.path));
  return Object.entries(preview.manifest.files)
    .filter(
      ([path, entry]) => appliedIds.has(entry.module) && !changed.has(path),
    )
    .map(([path, entry]) => ({ path, module: entry.module }));
}

function changeCounts(preview: DryRun, unchanged: number): AddCounts {
  const changes = preview.files.map((file) => file.change);
  return {
    ...countEach(DRY_RUN_CHANGES, changes),
    [UPGRADE_STATUS.unchanged]: unchanged,
  };
}

function recordedAnswers(
  preview: DryRun,
  appliedIds: ReadonlySet<string>,
): Record<string, Answers> {
  const answers: Record<string, Answers> = {};
  for (const id of appliedIds) {
    answers[id] = preview.manifest.modules[id]?.answers ?? {};
  }
  return answers;
}

/** The plan with what rendering it showed: changed files, installs, commands and counts. */
export function withPreview(
  plan: AddData,
  preview: DryRun,
  detail: DetailLevel,
): AddData {
  const appliedIds = new Set([...plan.added, ...plan.forced]);
  const unchanged = unchangedFiles(preview, appliedIds);
  const full = detail === DETAIL_LEVEL.full;
  return {
    ...plan,
    files: preview.files.map((file) => ({
      path: file.path,
      change: file.change,
      modules: file.modules,
      seeded: file.seeded,
    })),
    installs: installData(preview.installs),
    commands: preview.commands.map((command) => ({
      workspace: command.workspace,
      command: [command.cmd, ...command.args].join(" "),
    })),
    counts: changeCounts(preview, unchanged.length),
    warnings: [...plan.warnings, ...warningData(preview.warnings)],
    unchanged: full ? unchanged : undefined,
    answers: full ? recordedAnswers(preview, appliedIds) : undefined,
  };
}
