import { join } from "node:path";
import {
  floorTo,
  isFloorBump,
  type PendingBump,
  sortBumps,
  stillNeeded,
} from "./bump-target";
import { assertInsideProject, PathOutsideProjectError } from "./files";
import type { Manifest } from "./manifest";
import type { Module } from "./module";
import { isPackageName } from "./pkg";
import { isSemverVersion } from "./version";
import {
  type ModuleWarning,
  SCAFFOLD_WARNING_CODE,
  SCAFFOLD_WARNING_HINTS,
} from "./warnings";

/**
 * The lowest version of one package a module requires a project to declare,
 * whatever range the module itself installs: a security fix, say. Only a
 * workspace that already declares the package is raised, and never lowered.
 */
export interface PackageFloor {
  /** An exact package name; a floor never covers a whole scope. */
  readonly name: string;
  /** A version such as 1.7.7: a declared range whose lowest version is below it is raised to it. */
  readonly minimum: string;
  /** Why the floor exists, shown next to its bump: an advisory id and what it fixes. */
  readonly reason: string;
}

/** A floor and the module that declares it. */
export interface ModuleFloor {
  readonly module: string;
  readonly floor: PackageFloor;
}

export class ModuleFloorShapeError extends Error {
  constructor(
    readonly moduleId: string,
    reason: string,
  ) {
    super(`Module "${moduleId}" declares a malformed floor: ${reason}`);
    this.name = "ModuleFloorShapeError";
  }
}

function checkFloor(moduleId: string, floor: PackageFloor): void {
  if (typeof floor.name !== "string" || !isPackageName(floor.name)) {
    throw new ModuleFloorShapeError(
      moduleId,
      `name must be a package name, not "${String(floor.name)}"`,
    );
  }
  if (typeof floor.minimum !== "string" || !isSemverVersion(floor.minimum)) {
    throw new ModuleFloorShapeError(
      moduleId,
      `${floor.name}: minimum must be a version such as 1.2.0, not "${String(floor.minimum)}"`,
    );
  }
  if (typeof floor.reason !== "string" || floor.reason === "") {
    throw new ModuleFloorShapeError(
      moduleId,
      `${floor.name}: reason must be a non-empty string`,
    );
  }
}

/** Every floor `modules` declare; throws `ModuleFloorShapeError` on a malformed one. */
export function declaredFloors(modules: readonly Module[]): ModuleFloor[] {
  const floors: ModuleFloor[] = [];
  for (const module of modules) {
    for (const floor of module.floors ?? []) {
      checkFloor(module.id, floor);
      floors.push({ module: module.id, floor });
    }
  }
  return floors;
}

/** The floors of the modules the manifest records; throws `ModuleFloorShapeError` on a malformed one. */
export function moduleFloors(
  modules: readonly Module[],
  manifest: Pick<Manifest, "modules">,
): ModuleFloor[] {
  return declaredFloors(modules.filter((m) => m.id in manifest.modules));
}

interface Highest {
  minimum: string;
  modules: Set<string>;
  reasons: Set<string>;
}

/** Each package's highest floor, with every module and reason that asks for it. */
function highestFloors(floors: readonly ModuleFloor[]): Map<string, Highest> {
  const byName = new Map<string, Highest>();
  for (const { module, floor } of floors) {
    const current = byName.get(floor.name);
    const order = current
      ? Bun.semver.order(floor.minimum, current.minimum)
      : 1;
    if (order > 0) {
      byName.set(floor.name, {
        minimum: floor.minimum,
        modules: new Set([module]),
        reasons: new Set([floor.reason]),
      });
    } else if (order === 0 && current) {
      current.modules.add(module);
      current.reasons.add(floor.reason);
    }
  }
  return byName;
}

async function insideProject(cwd: string, workspace: string): Promise<boolean> {
  try {
    await assertInsideProject(cwd, join(workspace, "package.json"));
    return true;
  } catch (err) {
    if (err instanceof PathOutsideProjectError) return false;
    throw err;
  }
}

export interface CheckFloorsInput {
  cwd: string;
  /** The workspaces to check, relative to `cwd`, `.` for the root; one leading out of the project is skipped. */
  workspaces: readonly string[];
  floors: readonly ModuleFloor[];
}

/** A workspace declaring a floored package at a range anbase cannot compare with the floor. */
export interface UncheckedFloor {
  workspace: string;
  name: string;
  /** The range that has no plain lowest version (`catalog:`, a union, `1.7.x`, an `npm:` alias). */
  declared: string;
  minimum: string;
  modules: string[];
  reason: string;
}

/** A workspace whose package.json could not be read, so no floor was checked in it. */
export interface UnreadableWorkspace {
  workspace: string;
  reason: string;
}

export interface FloorCheck {
  /** One bump per workspace declaring a floored package below its floor; never pinned. */
  bumps: PendingBump[];
  unchecked: UncheckedFloor[];
  unreadable: UnreadableWorkspace[];
}

/**
 * Every workspace declaring a floored package below the floor, as a bump,
 * and every one declaring it at a range that cannot be compared. A floor
 * holds whatever the project pinned: a pin keeps a range below what
 * generated code imports, never below a module's floor. A workspace that
 * does not declare the package is left alone, as is one at or above the
 * floor.
 */
export async function checkFloors(
  input: CheckFloorsInput,
): Promise<FloorCheck> {
  const floors = highestFloors(input.floors);
  const check: FloorCheck = { bumps: [], unchecked: [], unreadable: [] };
  if (!floors.size) return check;
  for (const workspace of input.workspaces) {
    if (!(await insideProject(input.cwd, workspace))) continue;
    try {
      await checkWorkspace(input.cwd, workspace, floors, check);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      check.unreadable.push({ workspace, reason });
    }
  }
  sortBumps(check.bumps);
  return check;
}

async function checkWorkspace(
  cwd: string,
  workspace: string,
  floors: ReadonlyMap<string, Highest>,
  check: FloorCheck,
): Promise<void> {
  for (const [name, highest] of floors) {
    const target = {
      workspace,
      name,
      minimum: highest.minimum,
      modules: [...highest.modules].sort(),
      pinned: false,
      reason: [...highest.reasons].join("; "),
    };
    const reading = await floorTo(cwd, target);
    if (reading.bump) check.bumps.push(reading.bump);
    for (const declared of reading.unchecked) {
      check.unchecked.push({
        workspace,
        name,
        declared,
        minimum: target.minimum,
        modules: target.modules,
        reason: target.reason,
      });
    }
  }
}

/** Every warning a floor check records: ranges it could not compare, manifests it could not read. */
export function floorCheckWarnings(check: FloorCheck): ModuleWarning[] {
  const unreadable = check.unreadable.map(({ workspace, reason }) => ({
    code: SCAFFOLD_WARNING_CODE.FLOOR_UNCHECKED,
    message: `${workspace}/package.json could not be read (${reason}), so no module floor was checked in it.`,
    hint: SCAFFOLD_WARNING_HINTS.FLOOR_UNCHECKED,
  }));
  return [...check.unchecked.map(uncheckedFloorWarning), ...unreadable];
}

/** The warning a floor that cannot be compared records, so it never passes in silence. */
export function uncheckedFloorWarning(floor: UncheckedFloor): ModuleWarning {
  return {
    code: SCAFFOLD_WARNING_CODE.FLOOR_UNCHECKED,
    message: `${floor.workspace}: ${floor.name} ${floor.declared} cannot be compared with the floor ${floor.minimum} ${floor.modules.join(", ")} sets (${floor.reason}).`,
    hint: SCAFFOLD_WARNING_HINTS.FLOOR_UNCHECKED,
  };
}

function bumpKey(bump: PendingBump): string {
  return `${bump.workspace}\0${bump.name}`;
}

function unionModules(a: PendingBump, b: PendingBump): string[] {
  return [...new Set([...a.modules, ...b.modules])].sort();
}

function higher(a: PendingBump, b: PendingBump): PendingBump {
  return Bun.semver.order(a.minimum, b.minimum) >= 0 ? a : b;
}

/**
 * A floor's bump and an import bump of the same package: a pinned import
 * bump gives way to the floor alone; otherwise the higher minimum is
 * written, and the result stays a floor bump, so its reason is reported and
 * re-checked after the run.
 */
function mergeWithFloor(floor: PendingBump, imports: PendingBump): PendingBump {
  if (imports.pinned) return floor;
  const winner = higher(floor, imports);
  return {
    ...winner,
    pinned: false,
    reason: floor.reason,
    byHand: floor.byHand,
    modules: unionModules(floor, imports),
  };
}

function mergeOne(a: PendingBump, b: PendingBump): PendingBump {
  if (isFloorBump(a) && !isFloorBump(b)) return mergeWithFloor(a, b);
  if (isFloorBump(b) && !isFloorBump(a)) return mergeWithFloor(b, a);
  const order = Bun.semver.order(a.minimum, b.minimum);
  if (order !== 0) return higher(a, b);
  return { ...a, modules: unionModules(a, b) };
}

/**
 * One bump per workspace and package. A floor's bump keeps its reason (and
 * is never held back by a pin); between two of a kind the higher minimum
 * wins, and a tie joins their modules.
 */
export function mergeBumps(
  ...lists: ReadonlyArray<readonly PendingBump[]>
): PendingBump[] {
  const byKey = new Map<string, PendingBump>();
  for (const bump of lists.flat()) {
    const key = bumpKey(bump);
    const current = byKey.get(key);
    byKey.set(key, current ? mergeOne(current, bump) : bump);
  }
  return sortBumps([...byKey.values()]);
}

/**
 * The floor bumps still needed after a run that should have raised them: a
 * workspace still declaring the package below the floor, or at a range
 * that can no longer be compared.
 */
export async function unmetFloors(
  cwd: string,
  bumps: readonly PendingBump[],
): Promise<PendingBump[]> {
  const unmet: PendingBump[] = [];
  for (const bump of bumps.filter(isFloorBump)) {
    const still = await stillNeeded(cwd, bump);
    if (still) unmet.push(still);
  }
  return unmet;
}

function unmetLine(bump: PendingBump): string {
  const modules = bump.modules.join(", ");
  const line = `${bump.workspace}: ${bump.name} ${bump.declared} is below ${bump.range}, the floor ${modules} sets (${bump.reason ?? ""})`;
  if (bump.byHand === undefined) return line;
  return `${line}, declared in ${bump.byHand.join(" and ")}: set each to ${bump.range} by hand, since bun add rewrites only one`;
}

/**
 * Raised by an apply that left a module's floor unmet. `unmet` holds each
 * bump still needed; `dropped` the files a managed upgrade also failed to
 * delete in the same run, when it did.
 */
export class FloorUnmetError extends Error {
  constructor(
    readonly unmet: readonly PendingBump[],
    readonly dropped: readonly string[] = [],
  ) {
    const lines = unmet.map(unmetLine).join("; ");
    const deletes = dropped.length
      ? `. Could not delete files anbase no longer generates either: ${dropped.join(", ")}`
      : "";
    super(`These ranges are still below a module's floor: ${lines}${deletes}`);
    this.name = "FloorUnmetError";
  }
}
