import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, relative } from "node:path";
import {
  CTX_TARGET,
  createCtx,
  createLogger,
  DRY_RUN_SKIPPED_NAMES,
  type FileDefaults,
  type FileOptionsByPath,
  type Manifest,
  type Module,
  type ModuleWarning,
  normalizePath,
  revert,
  type SeededPaths,
  type SeededRemoval,
} from "@anbase/scaffold";
import { COMPOSE_DATA_DIR } from "../modules/paths";
import { type RemoveUninstallData, uninstallsOf } from "./remove";
import {
  type SnapshotSkips,
  snapshotTree,
  type TreeChange,
  treeChanges,
} from "./tree-snapshot";

/** anbase's own records change on every removal; the report lists the project's files. */
const ANBASE_DIR = ".anbase";
const SCRATCH_PREFIX = "anbase-remove-dry-run-";

/** Where a removal's file changes are looked for: everything but installs, history, caches and data. */
export const REMOVE_SNAPSHOT_SKIPS: SnapshotSkips = {
  names: DRY_RUN_SKIPPED_NAMES,
  dirs: [ANBASE_DIR, COMPOSE_DATA_DIR],
};

export interface RemoveDryRunOptions {
  readonly cwd: string;
  readonly manifest: Manifest;
  readonly target: Module;
  readonly modules: readonly Module[];
  readonly seeded: SeededRemoval;
  readonly seededPaths: SeededPaths;
  readonly files?: FileOptionsByPath;
  readonly fileDefaults?: FileDefaults;
}

export interface RemoveDryRun {
  readonly changes: readonly TreeChange[];
  readonly uninstalls: readonly RemoveUninstallData[];
  /** What the revert and its observers warned about. */
  readonly warnings: readonly ModuleWarning[];
}

/** Links are copied as they are, so a render never writes through one into the project. */
function copiedFilter(cwd: string): (source: string) => boolean {
  return (source) => {
    if (source === cwd) return true;
    const path = normalizePath(relative(cwd, source));
    const names: readonly string[] = DRY_RUN_SKIPPED_NAMES;
    return !names.includes(basename(source)) && path !== COMPOSE_DATA_DIR;
  };
}

/**
 * Reverts the module in a scratch copy of the project with a `render` ctx,
 * so nothing in the project changes and no command runs, then compares the
 * copy with the project: what `add --dry-run` does for an apply.
 */
export async function dryRunRemove(
  opts: RemoveDryRunOptions,
): Promise<RemoveDryRun> {
  const scratch = await mkdtemp(join(tmpdir(), SCRATCH_PREFIX));
  try {
    await cp(opts.cwd, scratch, {
      recursive: true,
      verbatimSymlinks: true,
      filter: copiedFilter(opts.cwd),
    });
    const ctx = await createCtx({
      cwd: scratch,
      scope: opts.manifest.scope,
      appName: opts.manifest.appName,
      preset: opts.manifest.preset,
      target: CTX_TARGET.render,
      dependencyDir: opts.cwd,
      manifest: structuredClone(opts.manifest),
      files: opts.files,
      fileDefaults: opts.fileDefaults,
      log: createLogger({ quiet: true }),
    });
    await revert(ctx, opts.target, {
      resolveModule: (id) => opts.modules.find((m) => m.id === id),
      seeded: opts.seeded,
      seededPaths: opts.seededPaths,
    });
    const before = await snapshotTree(opts.cwd, REMOVE_SNAPSHOT_SKIPS);
    const after = await snapshotTree(scratch, REMOVE_SNAPSHOT_SKIPS);
    return {
      changes: treeChanges(before, after),
      uninstalls: uninstallsOf(scratch, ctx.recorded),
      warnings: ctx.warnings,
    };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
