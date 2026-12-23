import type { Stats } from "node:fs";
import { lstat, rmdir, stat } from "node:fs/promises";
import { dirname, join } from "node:path";

/** What a dropped path is on disk, read without following a symlink. */
export const DISK_ENTRY = {
  absent: "absent",
  file: "file",
  /** A symlink, directory or anything else anbase never deletes or reads. */
  other: "other",
} as const;
export type DiskEntry = (typeof DISK_ENTRY)[keyof typeof DISK_ENTRY];

async function statOrNull(
  path: string,
  read: typeof stat,
): Promise<Stats | null> {
  try {
    return await read(path);
  } catch {
    return null;
  }
}

export async function diskEntry(path: string): Promise<DiskEntry> {
  const entry = await statOrNull(path, lstat);
  if (entry === null) return DISK_ENTRY.absent;
  return entry.isFile() ? DISK_ENTRY.file : DISK_ENTRY.other;
}

/** `dev:ino` of what `path` resolves to, or null when nothing is there. */
export async function fileIdentity(path: string): Promise<string | null> {
  const resolved = await statOrNull(path, stat);
  if (resolved === null) return null;
  return `${resolved.dev}:${resolved.ino}`;
}

export async function sameFile(a: string, b: string): Promise<boolean> {
  const first = await fileIdentity(a);
  return first !== null && first === (await fileIdentity(b));
}

/**
 * Removes the directories `path` sat in that are now empty, from the
 * deepest up, stopping at `root` and at the first one that still holds
 * anything (`rmdir` refuses those).
 */
export async function pruneEmptyParents(
  root: string,
  path: string,
): Promise<void> {
  let dir = dirname(path);
  while (dir !== "." && dir !== "/") {
    try {
      await rmdir(join(root, dir));
    } catch {
      return;
    }
    dir = dirname(dir);
  }
}
