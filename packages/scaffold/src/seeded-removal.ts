import { join } from "node:path";
import type { Ctx } from "./ctx";
import { exists, read, write } from "./files";
import { isAdopted, type Manifest, seededFilesOf } from "./manifest";

/** What `revert` does with the module's `seeded` files, which hold project code. */
export const SEEDED_REMOVALS = ["keep", "delete"] as const;
export type SeededRemoval = (typeof SEEDED_REMOVALS)[number];
export const SEEDED_REMOVAL = {
  keep: "keep",
  delete: "delete",
} as const satisfies Record<SeededRemoval, SeededRemoval>;
/** Seeded files hold project code, so removal keeps them unless asked otherwise. */
export const DEFAULT_SEEDED_REMOVAL: SeededRemoval = SEEDED_REMOVAL.keep;

/** A module's seeded files: the ones a removal may delete, and the ones it always keeps. */
export interface SeededPaths {
  readonly deletable: readonly string[];
  readonly kept: readonly string[];
}

/** The seeded files the manifest records for `moduleId`; an adopted one is always kept. */
export function recordedSeededPaths(
  manifest: Manifest,
  moduleId: string,
): SeededPaths {
  const seeded = seededFilesOf(manifest, moduleId);
  return {
    deletable: seeded.filter((path) => !isAdopted(manifest, path)),
    kept: seeded.filter((path) => isAdopted(manifest, path)),
  };
}

export async function seededContents(
  ctx: Ctx,
  paths: SeededPaths,
): Promise<Map<string, string>> {
  const contents = new Map<string, string>();
  for (const path of [...paths.deletable, ...paths.kept]) {
    const file = join(ctx.cwd, path);
    if (await exists(file)) contents.set(path, await read(file));
  }
  return contents;
}

/** The seeded files a removal keeps: all of them, or with `delete` only the always-kept ones. */
export function keptSeeded(
  paths: SeededPaths,
  contents: ReadonlyMap<string, string>,
  removal: SeededRemoval,
): Map<string, string> {
  if (removal === SEEDED_REMOVAL.keep) return new Map(contents);
  const kept = new Set(paths.kept);
  return new Map([...contents].filter(([path]) => kept.has(path)));
}

/** Puts back the seeded files `revert()` deleted, as untracked project files. */
export async function restoreSeeded(
  ctx: Ctx,
  contents: ReadonlyMap<string, string>,
): Promise<void> {
  for (const [path, content] of contents) {
    const file = join(ctx.cwd, path);
    if (await exists(file)) continue;
    await write(file, content);
    ctx.log.info(`Kept ${path} (project-owned seeded file)`);
  }
}
