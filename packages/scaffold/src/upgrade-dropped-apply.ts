import { join } from "node:path";
import { BASE_DIR, basePath, deleteBase } from "./base";
import { deleteFile, read } from "./files";
import { forgetFile, type Manifest } from "./manifest";
import { DROPPED_STATUS, type DroppedFile } from "./upgrade-dropped";
import {
  DISK_ENTRY,
  diskEntry,
  pruneEmptyParents,
  sameFile,
} from "./upgrade-dropped-disk";

export interface DroppedFailure {
  readonly path: string;
  readonly reason: string;
}

/**
 * Thrown by `applyUpgrade` after everything else ran when a dropped file
 * could not be deleted; each one stays on disk and in the manifest, so a
 * re-run retries it. `after` is an error the rest of the apply threw.
 */
export class DroppedDeleteError extends Error {
  constructor(
    readonly failures: readonly DroppedFailure[],
    readonly after?: unknown,
  ) {
    const list = failures.map((f) => `${f.path} (${f.reason})`).join(", ");
    const later = after instanceof Error ? `; then: ${after.message}` : "";
    super(`Could not delete files anbase no longer generates: ${list}${later}`);
    this.name = "DroppedDeleteError";
  }
}

const CHANGED_SINCE_PLAN =
  "it changed after the upgrade was planned; re-run anbase upgrade";

// Re-checked right before deleting: the file could have changed, or become
// a symlink, since the plan read it.
async function stillAsPlanned(
  cwd: string,
  file: DroppedFile,
): Promise<boolean> {
  const path = join(cwd, file.path);
  if ((await diskEntry(path)) !== DISK_ENTRY.file) return false;
  return (await read(path)) === file.content;
}

async function deleteDropped(cwd: string, file: DroppedFile): Promise<void> {
  if (!(await stillAsPlanned(cwd, file))) throw new Error(CHANGED_SINCE_PLAN);
  await deleteFile(join(cwd, file.path));
  await pruneEmptyParents(cwd, file.path);
}

// On a case-sensitive disk the old spelling's base is its own file; on a
// case-insensitive one it is the new spelling's base, which must stay.
async function forgetRenamed(
  cwd: string,
  manifest: Manifest,
  file: DroppedFile,
): Promise<void> {
  const oldBase = basePath(cwd, file.path);
  const newBase = file.sameAs === undefined ? null : basePath(cwd, file.sameAs);
  const shared = newBase !== null && (await sameFile(oldBase, newBase));
  if (!shared) await deleteBase(cwd, file.path);
  forgetFile(manifest, file.path);
}

async function settle(
  cwd: string,
  manifest: Manifest,
  file: DroppedFile,
): Promise<void> {
  switch (file.status) {
    case DROPPED_STATUS.edited:
      return;
    case DROPPED_STATUS.renamed:
      return await forgetRenamed(cwd, manifest, file);
    case DROPPED_STATUS.delete:
      await deleteDropped(cwd, file);
      break;
    case DROPPED_STATUS.missing:
    case DROPPED_STATUS.kept:
      break;
  }
  await deleteBase(cwd, file.path);
  await pruneEmptyParents(join(cwd, BASE_DIR), file.path);
  forgetFile(manifest, file.path);
}

/**
 * Deletes the unedited files, and stops tracking them, the kept, the missing
 * and the renamed ones. A file that cannot be deleted is left tracked and
 * returned, so the rest of the upgrade still runs.
 */
export async function applyDropped(
  cwd: string,
  manifest: Manifest,
  dropped: readonly DroppedFile[],
): Promise<DroppedFailure[]> {
  const failures: DroppedFailure[] = [];
  for (const file of dropped) {
    try {
      await settle(cwd, manifest, file);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      failures.push({ path: file.path, reason });
    }
  }
  return failures;
}
