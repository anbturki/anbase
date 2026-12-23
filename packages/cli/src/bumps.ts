import { join } from "node:path";
import {
  bumpInstalls,
  checkFloors,
  ExecError,
  floorCheckWarnings,
  INSTALL_COMMAND,
  installArgs,
  isFloorBump,
  isPackageName,
  type Manifest,
  type ModuleFloor,
  type ModuleWarning,
  type PendingBump,
  type PendingInstall,
  refreshBumps,
  SCAFFOLD_WARNING_CODE,
  SCAFFOLD_WARNING_HINTS,
  type UpgradeExec,
  WORKSPACE_MANAGER,
  type WorkspaceManager,
} from "@anbase/scaffold";
import { colors } from "./colors";
import { flagSpelling, WARN_LABEL } from "./contract/spelling";
import { defaultRunner } from "./eject/run";
import { createWorkspaceManager } from "./eject/workspace-manager";

/** Package scopes whose declared ranges add, upgrade and doctor raise to what the modules install. */
export const BUMP_SCOPES = ["@anbase"] as const;

/** The bumped packages as users read them, e.g. `@anbase/*`. */
export const BUMP_SCOPE_LABEL = BUMP_SCOPES.map((scope) => `${scope}/*`).join(
  ", ",
);

/** The package manager whose workspaces the floor check reads. */
export const FLOOR_WORKSPACE_MANAGER: WorkspaceManager = WORKSPACE_MANAGER.bun;

export class PinError extends Error {
  constructor(flag: string, value: string) {
    const spelled = flagSpelling(flag);
    super(
      `${spelled} takes a ${BUMP_SCOPE_LABEL} package name (e.g. ${spelled} ${BUMP_SCOPES[0]}/elysia), not "${value}".`,
    );
    this.name = "PinError";
  }
}

export const PIN_FLAGS = { pin: "pin", unpin: "unpin" } as const;

function checkPackage(flag: string, value: string): void {
  const inScope = BUMP_SCOPES.some((scope) => value.startsWith(`${scope}/`));
  if (!inScope || !isPackageName(value)) throw new PinError(flag, value);
}

/** The pin list after `--pin`/`--unpin`, sorted; throws `PinError` on a name outside the bump scopes. */
export function resolvePins(
  recorded: readonly string[] | undefined,
  pin: readonly string[],
  unpin: readonly string[],
): string[] {
  for (const name of pin) checkPackage(PIN_FLAGS.pin, name);
  for (const name of unpin) checkPackage(PIN_FLAGS.unpin, name);
  const pins = new Set([...(recorded ?? []), ...pin]);
  for (const name of unpin) pins.delete(name);
  return [...pins].sort();
}

export function bumpLine(bump: PendingBump): string {
  const modules = colors.dim(`(${bump.modules.join(", ")})`);
  const line = `  ${bump.workspace}: ${bump.name} ${bump.declared} -> ${bump.range} ${modules}`;
  if (bump.reason === undefined) return line;
  const reason = `${line}\n    ${colors.dim(bump.reason)}`;
  if (bump.byHand === undefined) return reason;
  return `${reason}\n    ${colors.yellow(`declared in ${bump.byHand.join(" and ")}: set each to ${bump.range} by hand (bun add rewrites one group only)`)}`;
}

/** What a group of bumps is measured against, as the report names it. */
const BUMP_KINDS = {
  imports: {
    title: "Range bumps",
    below: "below what generated code imports",
  },
  floor: {
    title: "Floor bumps",
    below: "below a floor a module sets",
  },
} as const;
type BumpKind = (typeof BUMP_KINDS)[keyof typeof BUMP_KINDS];

function heading(kind: BumpKind, count: number, skipped: boolean): string {
  if (skipped) {
    return `${colors.yellow(WARN_LABEL)} ${count} range(s) ${kind.below}, left as they are (--no-bump):`;
  }
  return `${kind.title} (${count}), run as bun add:`;
}

function pinnedHeading(kind: BumpKind, count: number): string {
  return `${colors.yellow(WARN_LABEL)} ${count} pinned range(s) ${kind.below}, left as they are (${flagSpelling(PIN_FLAGS.unpin)} <package> allows the bump):`;
}

function kindSections(
  kind: BumpKind,
  bumps: readonly PendingBump[],
  skipped: boolean,
): string[][] {
  const runnable = bumps.filter((bump) => !bump.pinned);
  const pinned = bumps.filter((bump) => bump.pinned);
  const sections: string[][] = [];
  if (runnable.length) {
    sections.push([
      heading(kind, runnable.length, skipped),
      ...runnable.map(bumpLine),
    ]);
  }
  if (pinned.length) {
    sections.push([
      pinnedHeading(kind, pinned.length),
      ...pinned.map(bumpLine),
    ]);
  }
  return sections;
}

/**
 * The report lines for a plan's bumps, floor bumps first: those that run
 * (or, with `skipped`, would), then the pinned ones.
 */
export function bumpSections(
  bumps: readonly PendingBump[],
  skipped: boolean,
): string[][] {
  const floors = bumps.filter(isFloorBump);
  const imports = bumps.filter((bump) => !isFloorBump(bump));
  return [
    ...kindSections(BUMP_KINDS.floor, floors, skipped),
    ...kindSections(BUMP_KINDS.imports, imports, skipped),
  ];
}

/**
 * Where the floor check looks for package.json files when the root
 * `workspaces` cannot be listed: the conventional `apps/*` and `packages/*`
 * depths, so a floored package in a workspace is never skipped for it.
 */
const FALLBACK_FLOOR_PATTERNS = ["*/package.json", "*/*/package.json"] as const;
const NODE_MODULES = "node_modules";
const MANIFEST_SUFFIX = "/package.json";

/** The root, then every package.json `FALLBACK_FLOOR_PATTERNS` finds outside node_modules and dot directories. */
async function fallbackWorkspaces(cwd: string): Promise<string[]> {
  const dirs = new Set<string>();
  for (const pattern of FALLBACK_FLOOR_PATTERNS) {
    const glob = new Bun.Glob(pattern);
    for await (const path of glob.scan({ cwd, onlyFiles: true, dot: false })) {
      if (path.split("/").includes(NODE_MODULES)) continue;
      dirs.add(path.slice(0, -MANIFEST_SUFFIX.length));
    }
  }
  return [".", ...[...dirs].sort()];
}

export interface FloorWorkspaces {
  workspaces: readonly string[];
  warnings: readonly ModuleWarning[];
}

/**
 * Every workspace of the project, `.` first, that the floor check reads. When
 * they cannot be listed, the root and every package.json one or two
 * directories down, and a `FLOOR_WORKSPACES_UNLISTED` warning saying so:
 * every command falls back the same way.
 */
export async function floorWorkspaces(cwd: string): Promise<FloorWorkspaces> {
  const manager = createWorkspaceManager(
    FLOOR_WORKSPACE_MANAGER,
    cwd,
    defaultRunner,
  );
  try {
    return { workspaces: await manager.workspaces(), warnings: [] };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    const warning: ModuleWarning = {
      code: SCAFFOLD_WARNING_CODE.FLOOR_WORKSPACES_UNLISTED,
      message: `Could not list the project's workspaces (${reason}), so module floors were checked in the root and every package.json one or two directories down.`,
      hint: SCAFFOLD_WARNING_HINTS.FLOOR_WORKSPACES_UNLISTED,
    };
    return { workspaces: await fallbackWorkspaces(cwd), warnings: [warning] };
  }
}

/** Floor bumps, and the warnings for floors that could not be compared or workspaces that could not be listed. */
export interface ProjectFloors {
  bumps: readonly PendingBump[];
  warnings: readonly ModuleWarning[];
}

/** Checks `floors` in every workspace of the project; needs no render, so it holds when one fails. */
export async function checkProjectFloors(
  cwd: string,
  floors: readonly ModuleFloor[],
): Promise<ProjectFloors> {
  if (!floors.length) return { bumps: [], warnings: [] };
  const listed = await floorWorkspaces(cwd);
  const check = await checkFloors({
    cwd,
    workspaces: listed.workspaces,
    floors,
  });
  const warnings = [...listed.warnings, ...floorCheckWarnings(check)];
  return { bumps: check.bumps, warnings };
}

/** Prints each floor warning, as module warnings print. */
export function printFloorWarnings(warnings: readonly ModuleWarning[]): void {
  for (const warning of warnings) {
    console.warn(colors.yellow(WARN_LABEL), warning.message);
  }
}

/** A `bun add` as the project would type it. */
export function installCommand(install: PendingInstall): string {
  return [INSTALL_COMMAND, ...installArgs(install)].join(" ");
}

/** A `bun add` as the project would type it, prefixed with its workspace. */
export function installLine(install: PendingInstall): string {
  return `  ${install.workspace}: ${installCommand(install)}`;
}

/** The `bun add` that raises one bump, each spec single-quoted for a shell (ranges hold `^`, `>`). */
export function bumpCommand(bump: PendingBump): string {
  return installCommand({
    workspace: bump.workspace,
    dev: false,
    specs: [`'${bump.name}@${bump.range}'`],
  });
}

/** Prints the pin list `--apply` records, when it differs from the recorded one. */
export function printPins(
  manifest: Pick<Manifest, "pinned">,
  pinned: readonly string[],
): void {
  if ((manifest.pinned ?? []).join() === pinned.join()) return;
  const list = pinned.length ? pinned.join(", ") : "(none)";
  console.log("");
  console.log(colors.dim(`Pinned packages --apply records: ${list}`));
}

export interface BumpRun {
  /** The `bun add` calls the bumps still needed, run or not. */
  installs: PendingInstall[];
  /** Set when one failed; the ones after it did not run. */
  failure?: ExecError;
}

/** Runs the bumps still needed against the workspaces as they are now. */
export async function runRangeBumps(
  cwd: string,
  bumps: readonly PendingBump[],
  execute: UpgradeExec,
): Promise<BumpRun> {
  const installs = bumpInstalls(await refreshBumps(cwd, bumps));
  try {
    for (const install of installs) {
      await execute(INSTALL_COMMAND, installArgs(install), {
        cwd: join(cwd, install.workspace),
      });
    }
    return { installs };
  } catch (err) {
    if (!(err instanceof ExecError)) throw err;
    return { installs, failure: err };
  }
}
