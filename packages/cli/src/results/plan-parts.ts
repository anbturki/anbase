import {
  distinctWarnings,
  type ModuleWarning,
  type PendingBump,
  type PendingInstall,
} from "@anbase/scaffold";

/**
 * One range raised: an `@anbase/*` range to what generated code imports, or
 * any package to a module's floor (`reason` set). `pinned` ones are
 * reported, never run.
 */
export interface BumpData {
  workspace: string;
  package: string;
  declared: string;
  range: string;
  modules: readonly string[];
  pinned?: boolean;
  /** Why a module's floor asks for it; absent for an import bump. */
  reason?: string;
  /** The groups declaring it, when more than one: never run, set each by hand. */
  byHand?: readonly string[];
}

/** A floor `--apply` left unmet: run `bun add '<package>@<raiseTo>'` in `workspace`. */
export interface UnmetFloorData {
  workspace: string;
  package: string;
  declared: string;
  raiseTo: string;
  modules: readonly string[];
  reason: string;
  /** The groups declaring it, when more than one: `bun add` rewrites one only, so set each by hand. */
  byHand?: readonly string[];
}

export function unmetFloorData(
  unmet: readonly PendingBump[],
): UnmetFloorData[] {
  return unmet.map((bump) => ({
    workspace: bump.workspace,
    package: bump.name,
    declared: bump.declared,
    raiseTo: bump.range,
    modules: bump.modules,
    reason: bump.reason ?? "",
    byHand: bump.byHand,
  }));
}

export interface InstallData {
  workspace: string;
  dev?: boolean;
  specs: readonly string[];
}

/** A warning a module recorded: branch on `code`, never on `message`. */
export interface WarningData {
  code: string;
  message: string;
  hint?: string;
}

/** Each warning once, as the JSON result lists them; human output already printed them. */
export function warningData(warnings: readonly ModuleWarning[]): WarningData[] {
  return distinctWarnings(warnings).map((warning) => ({
    code: warning.code,
    message: warning.message,
    hint: warning.hint,
  }));
}

export function bumpData(bumps: readonly PendingBump[]): BumpData[] {
  return bumps.map((bump) => ({
    workspace: bump.workspace,
    package: bump.name,
    declared: bump.declared,
    range: bump.range,
    modules: bump.modules,
    pinned: bump.pinned,
    reason: bump.reason,
    byHand: bump.byHand,
  }));
}

export function installData(
  installs: readonly PendingInstall[],
): InstallData[] {
  return installs.map((install) => ({
    workspace: install.workspace,
    dev: install.dev,
    specs: install.specs,
  }));
}

/** How many entries hold each status; a status no entry holds is left out. */
export function countBy<S extends string>(
  entries: readonly { status: S }[],
): Partial<Record<S, number>> {
  const counts: Partial<Record<S, number>> = {};
  for (const { status } of entries) counts[status] = (counts[status] ?? 0) + 1;
  return counts;
}

function countsEvery<S extends string>(
  counts: Partial<Record<S, number>>,
  statuses: readonly S[],
): counts is Record<S, number> {
  return statuses.every((status) => counts[status] !== undefined);
}

/** How many of `held` are each of `statuses`, in that order, zero included. */
export function countEach<S extends string>(
  statuses: readonly S[],
  held: readonly S[],
): Record<S, number> {
  const counted = countBy(held.map((status) => ({ status })));
  const counts: Partial<Record<S, number>> = {};
  for (const status of statuses) counts[status] = counted[status] ?? 0;
  if (!countsEvery(counts, statuses)) {
    throw new Error("countEach: a status went uncounted");
  }
  return counts;
}

/** The data of a failure found before there was anything to report. */
export type NoData = Readonly<Record<string, never>>;
export const NO_DATA: NoData = {};
