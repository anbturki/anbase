import { readdir, readlink } from "node:fs/promises";
import { join } from "node:path";
import {
  DRY_RUN_CHANGE,
  type DryRunChange,
  normalizePath,
} from "@anbase/scaffold";

/** What a snapshot leaves out: directory names at any depth, and directories by their path from the root. */
export interface SnapshotSkips {
  readonly names: readonly string[];
  readonly dirs: readonly string[];
}

/** Each file's path from the root, with a hash of its bytes (a link: of its target). */
export type TreeSnapshot = ReadonlyMap<string, number | bigint>;

export interface TreeChange {
  readonly path: string;
  readonly change: DryRunChange;
}

async function walk(
  root: string,
  dir: string,
  skips: SnapshotSkips,
  into: Map<string, number | bigint>,
): Promise<void> {
  const entries = await readdir(join(root, dir), { withFileTypes: true });
  for (const entry of entries) {
    const path = dir === "" ? entry.name : `${dir}/${entry.name}`;
    const skipped =
      skips.names.includes(entry.name) || skips.dirs.includes(path);
    if (skipped) continue;
    const full = join(root, path);
    if (entry.isDirectory()) {
      await walk(root, path, skips, into);
    } else if (entry.isSymbolicLink()) {
      into.set(normalizePath(path), Bun.hash(await readlink(full)));
    } else if (entry.isFile()) {
      into.set(normalizePath(path), Bun.hash(await Bun.file(full).bytes()));
    }
  }
}

export async function snapshotTree(
  root: string,
  skips: SnapshotSkips,
): Promise<TreeSnapshot> {
  const files = new Map<string, number | bigint>();
  await walk(root, "", skips, files);
  return files;
}

function changeOf(
  before: number | bigint | undefined,
  after: number | bigint | undefined,
): DryRunChange | null {
  if (before === after) return null;
  if (before === undefined) return DRY_RUN_CHANGE.create;
  if (after === undefined) return DRY_RUN_CHANGE.delete;
  return DRY_RUN_CHANGE.update;
}

/** Every file that differs between two snapshots, sorted by path. */
export function treeChanges(
  before: TreeSnapshot,
  after: TreeSnapshot,
): TreeChange[] {
  const paths = [...new Set([...before.keys(), ...after.keys()])].sort();
  const changes: TreeChange[] = [];
  for (const path of paths) {
    const change = changeOf(before.get(path), after.get(path));
    if (change !== null) changes.push({ path, change });
  }
  return changes;
}
