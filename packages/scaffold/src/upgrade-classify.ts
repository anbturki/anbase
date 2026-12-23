import type { TemplateMerger } from "./merge";
import type { PatchFileOptions } from "./patch";
import { mergeOwnedKeys } from "./upgrade-owned-keys";

/**
 * - `unchanged`: nothing to write, the local copy already matches or the template did not move.
 * - `fast-forward`: the local copy is the base, or differs from the render only
 *   in the scope being migrated away from, so the new render replaces it.
 * - `merged`: local edits and the template change merged cleanly.
 * - `conflict`: they overlap; markers are written inline and the base stays put.
 * - `new`: the render has a file the project does not.
 * - `drift`: no base to merge against, and the local copy differs from the render.
 */
export const UPGRADE_STATUSES = [
  "unchanged",
  "fast-forward",
  "merged",
  "conflict",
  "new",
  "drift",
] as const;
export type UpgradeStatus = (typeof UPGRADE_STATUSES)[number];
export const UPGRADE_STATUS = {
  unchanged: "unchanged",
  fastForward: "fast-forward",
  merged: "merged",
  conflict: "conflict",
  new: "new",
  drift: "drift",
} as const satisfies Record<string, UpgradeStatus>;

export interface UpgradeFile {
  path: string;
  module: string;
  status: UpgradeStatus;
  /** What `--apply` writes to the project file; `undefined` leaves it alone. */
  write?: string;
  /** What `--apply` stores as the new base; `undefined` leaves it alone. */
  base?: string;
  conflicts: number;
  /** Two-way diff from the local copy to the render, for `drift`. */
  diff?: string;
  adopted: boolean;
}

export interface Sides {
  local: string | null;
  base: string | null;
  next: string;
}

export type Rescope = (text: string) => string;

export interface FileRef {
  path: string;
  module: string;
}

export interface ClassifySettings {
  readonly merger: TemplateMerger;
  readonly adopt: ReadonlySet<string>;
  readonly toScope: Rescope;
  readonly fileOptions?: PatchFileOptions;
}

/** Both sides rescoped, with the stored base as it is on disk. */
interface Rescoped {
  readonly local: string;
  readonly base: string;
  readonly next: string;
  readonly storedBase: string | null;
}

async function mergeWithBase(
  result: UpgradeFile,
  sides: Rescoped,
  settings: ClassifySettings,
): Promise<UpgradeFile> {
  const { local, base, next } = sides;
  const merged = await settings.merger.merge({ local, base, other: next });
  if (merged.conflicts === 0) {
    return {
      ...result,
      status: UPGRADE_STATUS.merged,
      write: merged.content,
      base: next,
    };
  }
  const keyed = mergeOwnedKeys(result.path, sides, settings.fileOptions);
  if (keyed !== null) {
    return {
      ...result,
      status: UPGRADE_STATUS.merged,
      write: keyed,
      base: next,
    };
  }
  const rescopedBase = base === sides.storedBase ? undefined : base;
  return {
    ...result,
    status: UPGRADE_STATUS.conflict,
    write: merged.content,
    base: rescopedBase,
    conflicts: merged.conflicts,
  };
}

async function drift(
  result: UpgradeFile,
  raw: string,
  next: string,
  settings: ClassifySettings,
): Promise<UpgradeFile> {
  if (settings.adopt.has(result.path)) {
    return {
      ...result,
      status: UPGRADE_STATUS.drift,
      write: next,
      base: next,
      adopted: true,
    };
  }
  const diff = await settings.merger.diff(raw, next, result.path);
  return { ...result, status: UPGRADE_STATUS.drift, diff };
}

function fastForward(result: UpgradeFile, next: string): UpgradeFile {
  return {
    ...result,
    status: UPGRADE_STATUS.fastForward,
    write: next,
    base: next,
  };
}

/** One owned file's status, three ways: local copy, stored base, new render. */
export async function classify(
  entry: FileRef,
  sides: Sides,
  settings: ClassifySettings,
): Promise<UpgradeFile> {
  const { next } = sides;
  const result: UpgradeFile = {
    ...entry,
    status: UPGRADE_STATUS.unchanged,
    conflicts: 0,
    adopted: false,
  };
  if (sides.local === null) {
    return { ...result, status: UPGRADE_STATUS.new, write: next, base: next };
  }
  const raw = sides.local;
  const local = settings.toScope(raw);
  const base = sides.base === null ? null : settings.toScope(sides.base);
  if (local === next) {
    if (raw !== next) return fastForward(result, next);
    if (sides.base !== next) result.base = next;
    return result;
  }
  if (base === null) return drift(result, raw, next, settings);
  if (local === base) return fastForward(result, next);
  if (base === next) {
    if (sides.base !== next) result.base = next;
    if (raw === local) return result;
    return { ...result, status: UPGRADE_STATUS.merged, write: local };
  }
  const rescoped = { local, base, next, storedBase: sides.base };
  return mergeWithBase(result, rescoped, settings);
}
