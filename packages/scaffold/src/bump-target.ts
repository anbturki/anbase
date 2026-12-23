import { join } from "node:path";
import { exists } from "./files";
import { readPkg } from "./pkg";
import { DEPENDENCY_FIELDS } from "./upgrade-installs";

/** `""` is an exact version. Anything else (`workspace:*`, `catalog:`, a tag, a union) has no floor to raise. */
export const RANGE_OPERATORS = ["", "^", "~", ">=", "="] as const;
export type RangeOperator = (typeof RANGE_OPERATORS)[number];

const SINGLE_RANGE =
  /^(\^|~|>=|=)?v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?)$/;

export interface RangeFloor {
  operator: RangeOperator;
  /** The lowest version the range admits. */
  version: string;
}

function isRangeOperator(value: string): value is RangeOperator {
  return RANGE_OPERATORS.some((operator) => operator === value);
}

/** The lowest version a single semver range admits, or `null` when it has no plain floor. */
export function rangeFloor(range: string): RangeFloor | null {
  const match = SINGLE_RANGE.exec(range.trim());
  const operator = match?.[1] ?? "";
  const version = match?.[2];
  if (version === undefined || !isRangeOperator(operator)) return null;
  return { operator, version };
}

/** A dependency a workspace declares below the minimum the rendered modules install. */
export interface PendingBump {
  /** Relative to the project root; `.` for the root. */
  workspace: string;
  name: string;
  /** The range the workspace's package.json declares. */
  declared: string;
  /** The highest minimum the rendered modules install it at. */
  minimum: string;
  /** What the bump writes: the declared operator over the render's minimum. */
  range: string;
  /** Modules whose render installs the package at that minimum. */
  modules: string[];
  /** The project pinned the package: reported, never run. */
  pinned: boolean;
  /** Set when a module's floor (`Module.floors`) asks for the bump: why it does. */
  reason?: string;
  /**
   * Set when a floor's package is declared in more than one group that
   * installs it: those groups. `bun add` rewrites one group only, so the bump
   * is never run; the project raises each group by hand.
   */
  byHand?: readonly FloorGroup[];
}

/**
 * The groups whose range decides what is installed. `peerDependencies` only
 * states which versions a package works with, so a floor never reads it.
 */
export const FLOOR_GROUPS = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
] as const;
export type FloorGroup = (typeof FLOOR_GROUPS)[number];

/** A group of a workspace's package.json and the range it declares a package at. */
interface Declaration {
  group: FloorGroup;
  range: string;
}

async function readManifestAt(cwd: string, workspace: string) {
  const path = join(cwd, workspace, "package.json");
  if (!(await exists(path))) return undefined;
  return await readPkg(path);
}

async function floorDeclarations(
  cwd: string,
  workspace: string,
  name: string,
): Promise<Declaration[]> {
  const pkg = await readManifestAt(cwd, workspace);
  if (pkg === undefined) return [];
  const declarations: Declaration[] = [];
  for (const group of FLOOR_GROUPS) {
    const range = pkg[group]?.[name];
    if (range !== undefined) declarations.push({ group, range });
  }
  return declarations;
}

async function declaredRanges(
  cwd: string,
  workspace: string,
  name: string,
): Promise<string[]> {
  const pkg = await readManifestAt(cwd, workspace);
  if (pkg === undefined) return [];
  const ranges: string[] = [];
  for (const field of DEPENDENCY_FIELDS) {
    const range = pkg[field]?.[name];
    if (range !== undefined) ranges.push(range);
  }
  return ranges;
}

async function declaredRange(
  cwd: string,
  workspace: string,
  name: string,
): Promise<string | undefined> {
  const [first] = await declaredRanges(cwd, workspace, name);
  return first;
}

/** A bump of `name` in `workspace` to `minimum`, or `null` when its declared range already reaches it or has no plain floor. */
export async function bumpTo(
  cwd: string,
  target: Pick<
    PendingBump,
    "workspace" | "name" | "minimum" | "modules" | "pinned" | "reason"
  >,
): Promise<PendingBump | null> {
  const declared = await declaredRange(cwd, target.workspace, target.name);
  const floor = declared === undefined ? null : rangeFloor(declared);
  if (declared === undefined || floor === null) return null;
  if (Bun.semver.order(target.minimum, floor.version) <= 0) return null;
  return {
    ...target,
    declared,
    range: `${floor.operator}${target.minimum}`,
  };
}

/** Whether a bump comes from a module's floor rather than from what generated code imports. */
export function isFloorBump(bump: PendingBump): boolean {
  return bump.reason !== undefined;
}

/** What a floor finds in one workspace: the bump its readable ranges call for, and the ranges it cannot read. */
export interface FloorReading {
  readonly bump?: PendingBump;
  /** Ranges with no plain lowest version (`catalog:`, a union, `1.7.x`, an `npm:` alias). */
  readonly unchecked: readonly string[];
}

type PlainDeclaration = Declaration & { floor: RangeFloor };

function lowestOf(
  declarations: readonly Declaration[],
): PlainDeclaration | null {
  let lowest: PlainDeclaration | null = null;
  for (const declaration of declarations) {
    const floor = rangeFloor(declaration.range);
    if (floor === null) continue;
    const isLower =
      lowest === null ||
      Bun.semver.order(floor.version, lowest.floor.version) < 0;
    if (isLower) lowest = { ...declaration, floor };
  }
  return lowest;
}

/**
 * A floor's reading of `name` in `workspace`, across the groups that install
 * it (`FLOOR_GROUPS`). The lowest readable range decides the bump, so a range
 * that cannot be read never hides one that can; the unreadable ones are
 * reported beside it. A package declared in more than one of those groups
 * gets a bump with `byHand` naming them: `bun add` rewrites one group only
 * (and may lower another), so the run never raises it and the project edits
 * each group itself.
 */
export async function floorTo(
  cwd: string,
  target: Pick<
    PendingBump,
    "workspace" | "name" | "minimum" | "modules" | "pinned" | "reason"
  >,
): Promise<FloorReading> {
  const declarations = await floorDeclarations(
    cwd,
    target.workspace,
    target.name,
  );
  const unchecked = declarations
    .filter(({ range }) => rangeFloor(range) === null)
    .map(({ range }) => range);
  const lowest = lowestOf(declarations);
  if (lowest === null) return { unchecked };
  if (Bun.semver.order(target.minimum, lowest.floor.version) <= 0) {
    return { unchecked };
  }
  const groups = declarations.map(({ group }) => group);
  const bump: PendingBump = {
    ...target,
    declared: lowest.range,
    range: `${lowest.floor.operator}${target.minimum}`,
    byHand: groups.length > 1 ? groups : undefined,
  };
  return { bump, unchecked };
}

/** The bump still needed for `bump`: a floor's reads every group that installs, an import bump the first. */
export async function stillNeeded(
  cwd: string,
  bump: PendingBump,
): Promise<PendingBump | null> {
  if (!isFloorBump(bump)) return await bumpTo(cwd, bump);
  const reading = await floorTo(cwd, bump);
  return reading.bump ?? null;
}

/** By workspace, then package name. */
export function sortBumps(bumps: PendingBump[]): PendingBump[] {
  return bumps.sort(byWorkspaceThenName);
}

function byWorkspaceThenName(a: PendingBump, b: PendingBump): number {
  const workspace = a.workspace.localeCompare(b.workspace);
  if (workspace !== 0) return workspace;
  return a.name.localeCompare(b.name);
}
