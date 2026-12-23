import {
  assertInsideProject,
  type EjectedEntry,
  type Manifest,
} from "@anbase/scaffold";
import { colors } from "../colors";
import { CLI_COMMAND } from "../contract/commands";
import { cliLine, WARN_LABEL } from "../contract/spelling";
import { BEHIND_LEVEL, type BehindLevel, EJECT_DEFAULTS } from "./constants";
import { EjectError } from "./errors";
import type { CommandRunner } from "./run";
import { hasLocalEdits } from "./state";
import {
  createWorkspaceManager,
  type Dependent,
  RESOLUTION_STATUS,
  type WorkspaceManagerPort,
} from "./workspace-manager";

/** The ejected copy compared with what eject wrote. */
export const COPY_STATES = ["edited", "unchanged", "missing"] as const;
export type CopyState = (typeof COPY_STATES)[number];
export const COPY_STATE = {
  edited: "edited",
  unchanged: "unchanged",
  missing: "missing",
} as const satisfies Record<string, CopyState>;

const COPY_LABELS: Readonly<Record<CopyState, string>> = {
  [COPY_STATE.edited]: "changed since eject",
  [COPY_STATE.unchanged]: "as ejected",
  [COPY_STATE.missing]: "directory missing",
};

export const EJECTED_STATUSES = ["ok", "failed"] as const;
export type EjectedStatus = (typeof EJECTED_STATUSES)[number];
export const EJECTED_STATUS = {
  ok: "ok",
  failed: "failed",
} as const satisfies Record<string, EjectedStatus>;

/** How far behind each level is; `none` never fails. */
const BEHIND_RANK: Readonly<Record<BehindLevel, number>> = {
  [BEHIND_LEVEL.none]: 0,
  [BEHIND_LEVEL.patch]: 1,
  [BEHIND_LEVEL.minor]: 2,
  [BEHIND_LEVEL.major]: 3,
};

export interface EjectedReportOptions {
  run: CommandRunner;
  cwd: string;
  manifest: Manifest;
  /** Fail when the latest release is at least this far ahead of a copy's base. */
  failBehind?: BehindLevel;
}

export type EjectedDependents = {
  /** Workspaces that resolve the copy. */
  linked: number;
  /** Workspaces that declare the package but resolve nothing. */
  unresolved: readonly string[];
  /** Workspaces that resolve a second copy, which breaks instanceof across packages. */
  split: readonly { dir: string; resolved: string }[];
};

export type EjectedReport = {
  package: string;
  dir: string;
  /** The published version the copy was taken from. */
  base: string;
  gitRef: string;
  /** Absent when the registry could not be reached; `latestError` says why. */
  latest?: string;
  latestError?: string;
  /** How far `latest` moved past `base`; absent while `latest` is unknown. */
  behind?: BehindLevel;
  /** `behind` is at or past `--fail-behind`. */
  tooFarBehind: boolean;
  copy: CopyState;
  /** Absent when the copy's directory is missing. */
  dependents?: EjectedDependents;
  status: EjectedStatus;
  /** Where the link field lives, for the fix when a dependent resolves a second copy. */
  link: string;
  linkSpec: string;
};

function copyState(edits: boolean | null): CopyState {
  if (edits === null) return COPY_STATE.missing;
  return edits ? COPY_STATE.edited : COPY_STATE.unchanged;
}

/** The part of the version `latest` moved past `base` in, or `none` when it is not newer. */
export function behindBy(base: string, latest: string): BehindLevel {
  if (Bun.semver.order(latest, base) <= 0) return BEHIND_LEVEL.none;
  const [baseMajor, baseMinor] = base.split(".");
  const [latestMajor, latestMinor] = latest.split(".");
  if (baseMajor !== latestMajor) return BEHIND_LEVEL.major;
  if (baseMinor !== latestMinor) return BEHIND_LEVEL.minor;
  return BEHIND_LEVEL.patch;
}

async function latestOf(
  manager: WorkspaceManagerPort,
  name: string,
): Promise<{ version?: string; error?: string }> {
  try {
    return { version: await manager.latestPublished(name) };
  } catch (err) {
    if (!(err instanceof EjectError)) throw err;
    return { error: err.message };
  }
}

function dependentsOf(dependents: readonly Dependent[]): EjectedDependents {
  const split = dependents.filter((d) => d.status === RESOLUTION_STATUS.split);
  const unresolved = dependents.filter(
    (d) => d.status === RESOLUTION_STATUS.missing,
  );
  return {
    linked: dependents.length - split.length - unresolved.length,
    unresolved: unresolved.map((d) => d.dir),
    split: split.map((d) => ({ dir: d.dir, resolved: d.resolved ?? "" })),
  };
}

function isTooFarBehind(
  behind: BehindLevel | undefined,
  threshold: BehindLevel,
): boolean {
  if (behind === undefined || threshold === BEHIND_LEVEL.none) return false;
  return (
    behind !== BEHIND_LEVEL.none &&
    BEHIND_RANK[behind] >= BEHIND_RANK[threshold]
  );
}

async function reportOne(
  opts: EjectedReportOptions,
  name: string,
  entry: EjectedEntry,
): Promise<EjectedReport> {
  const manager = createWorkspaceManager(entry.manager, opts.cwd, opts.run);
  await assertInsideProject(opts.cwd, entry.dir);
  const latest = await latestOf(manager, name);
  const copy = copyState(await hasLocalEdits(opts.cwd, entry));
  const missing = copy === COPY_STATE.missing;
  const dependents = missing
    ? undefined
    : dependentsOf(await manager.dependents(name, entry.dir));
  const behind =
    latest.version === undefined
      ? undefined
      : behindBy(entry.version, latest.version);
  const tooFarBehind =
    !missing &&
    isTooFarBehind(behind, opts.failBehind ?? EJECT_DEFAULTS.failBehind);
  const failed = missing || Boolean(dependents?.split.length) || tooFarBehind;
  return {
    package: name,
    dir: entry.dir,
    base: entry.version,
    gitRef: entry.gitRef,
    latest: latest.version,
    latestError: latest.error,
    behind,
    tooFarBehind,
    copy,
    dependents,
    status: failed ? EJECTED_STATUS.failed : EJECTED_STATUS.ok,
    link: entry.link,
    linkSpec: manager.linkSpec(),
  };
}

/** Every ejected package checked against the registry and the workspace, without printing. */
export async function collectEjected(
  opts: EjectedReportOptions,
): Promise<EjectedReport[]> {
  const reports: EjectedReport[] = [];
  for (const [name, entry] of Object.entries(opts.manifest.ejected ?? {})) {
    reports.push(await reportOne(opts, name, entry));
  }
  return reports;
}

function latestLabel(report: EjectedReport): string {
  if (report.latest !== undefined) return report.latest;
  return `unknown (registry not reachable: ${report.latestError})`;
}

function printDependents(dependents: EjectedDependents): void {
  console.log(`      dependents resolving the copy: ${dependents.linked}`);
  for (const dir of dependents.unresolved) {
    console.log(
      `      ${colors.yellow(WARN_LABEL)} ${dir || "."} declares it but does not resolve it`,
    );
  }
  for (const dependent of dependents.split) {
    console.log(
      `      ${colors.red("fail")} ${dependent.dir || "."} resolves ${dependent.resolved}, a second copy`,
    );
  }
}

function printOne(report: EjectedReport, threshold: BehindLevel): void {
  const name = report.package;
  console.log(`    ${name} in ${report.dir}`);
  console.log(
    `      base: ${report.base} (commit ${report.gitRef}), latest published: ${latestLabel(report)}`,
  );
  console.log(`      local copy: ${COPY_LABELS[report.copy]}`);
  if (report.dependents === undefined) {
    console.log(
      `      Fix: ${cliLine(CLI_COMMAND.reattach, name)} drops the entry and depends on the release again.`,
    );
    return;
  }
  printDependents(report.dependents);
  if (report.dependents.split.length) {
    console.log(
      `      Fix: a second copy breaks instanceof across packages. Check the root package.json still has ${report.link}.${name} = ${report.linkSpec}, then install.`,
    );
  }
  if (!report.tooFarBehind) return;
  console.log(
    `      ${colors.red("fail")} ${report.behind} release(s) behind, at or past --fail-behind ${threshold}`,
  );
  console.log(
    `      Fix: ${cliLine(CLI_COMMAND.upstream, name)}, then ${cliLine(CLI_COMMAND.reattach, name)} once a release holds the change.`,
  );
}

/** Prints the reports as `anbase doctor` always has. */
export function printEjected(
  reports: readonly EjectedReport[],
  threshold: BehindLevel,
): void {
  if (!reports.length) return;
  console.log(`    ejected: ${reports.length} package(s)`);
  for (const report of reports) printOne(report, threshold);
}
