import { join } from "node:path";
import { readBase } from "./base";
import { read } from "./files";
import { FILE_KIND, type Manifest } from "./manifest";
import type { Module } from "./module";
import { DISK_ENTRY, diskEntry } from "./upgrade-dropped-disk";
import { RenderedFiles } from "./upgrade-dropped-renames";
import type { UpgradeScope } from "./upgrade-scope";

/**
 * An owned file the manifest records that the upgrade's render does not produce.
 * - `delete`: a regular file still as anbase wrote it (equal to its stored base); `--apply` deletes it.
 * - `edited`: changed since, no stored base to prove otherwise, not a regular file (a symlink, a directory), or dropped by a template newer than this module; left in place, listed on every upgrade.
 * - `missing`: already gone; `--apply` stops tracking it.
 * - `kept`: `--keep <path>` names it; `--apply` leaves it on disk and stops tracking it.
 * - `renamed`: the same file as a rendered path (a case-only or Unicode-normalisation rename the disk folds, or a rendered path linked to it); `--apply` stops tracking the old path.
 */
export const DROPPED_STATUS = {
  delete: "delete",
  edited: "edited",
  missing: "missing",
  kept: "kept",
  renamed: "renamed",
} as const;
export type DroppedStatus =
  (typeof DROPPED_STATUS)[keyof typeof DROPPED_STATUS];
export const DROPPED_STATUSES: readonly DroppedStatus[] =
  Object.values(DROPPED_STATUS);

export interface DroppedFile {
  readonly path: string;
  readonly module: string;
  readonly status: DroppedStatus;
  /** For `renamed`: the rendered path it is the same file as. */
  readonly sameAs?: string;
  /** For `delete`: the content the plan saw, re-checked right before deleting. */
  readonly content?: string;
}

export interface DroppedInput {
  readonly cwd: string;
  readonly manifest: Manifest;
  readonly modules: readonly Module[];
  /** The files the upgrade's render produces. */
  readonly rendered: Readonly<Record<string, unknown>>;
  /** The files the render with only the recorded answers produces. */
  readonly recorded: Readonly<Record<string, unknown>>;
  readonly covered: UpgradeScope;
  /** Paths `--keep <path>` names. */
  readonly keep: ReadonlySet<string>;
  readonly toScope: (text: string) => string;
}

export interface DroppedPlan {
  /** Dropped files the module filter covers. */
  readonly dropped: DroppedFile[];
  /** Dropped files of modules the filter leaves out: listed, never acted on. */
  readonly outsideFilter: DroppedFile[];
  /** `--keep` paths naming an owned file anbase would not delete anyway: accepted, nothing to do. */
  readonly keepNoops: string[];
}

// Only an owner at least as new as the one that recorded the file may
// delete what its render no longer produces: an older CLI cannot know the
// newer template still writes it.
function trustsItsRender(input: DroppedInput, owner: Module): boolean {
  if (owner.dropsUnrendered !== true) return false;
  const recorded = input.manifest.modules[owner.id]?.version ?? "";
  const comparable = SEMVER.test(recorded) && SEMVER.test(owner.version);
  return comparable && Bun.semver.order(owner.version, recorded) >= 0;
}

const SEMVER = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;

async function contentStatus(
  input: DroppedInput,
  path: string,
): Promise<{ status: DroppedStatus; content?: string }> {
  const content = await read(join(input.cwd, path));
  const base = await readBase(input.cwd, path);
  if (base === null) return { status: DROPPED_STATUS.edited };
  const unedited = input.toScope(content) === input.toScope(base);
  if (!unedited) return { status: DROPPED_STATUS.edited };
  return { status: DROPPED_STATUS.delete, content };
}

/**
 * One owned file the render left out, or `null` to leave it unlisted. A
 * file no render produces (one a module writes only on disk, such as a
 * migration after `exec`) is deleted only for a module that declares
 * `dropsUnrendered`; otherwise it is listed while edited and never deleted.
 */
async function droppedFile(
  input: DroppedInput,
  path: string,
  owner: Module,
  renderedFiles: RenderedFiles,
): Promise<DroppedFile | null> {
  const file = { path, module: owner.id };
  const sameAs = await renderedFiles.sameFileAs(path);
  if (sameAs !== undefined) {
    return { ...file, status: DROPPED_STATUS.renamed, sameAs };
  }
  const entry = await diskEntry(join(input.cwd, path));
  if (entry === DISK_ENTRY.absent) {
    return { ...file, status: DROPPED_STATUS.missing };
  }
  const keptOr = (status: DroppedStatus): DroppedStatus =>
    input.keep.has(path) ? DROPPED_STATUS.kept : status;
  if (entry === DISK_ENTRY.other) {
    return { ...file, status: keptOr(DROPPED_STATUS.edited) };
  }
  const { status, content } = await contentStatus(input, path);
  if (status === DROPPED_STATUS.edited)
    return { ...file, status: keptOr(status) };
  if (path in input.recorded || trustsItsRender(input, owner)) {
    return { ...file, status: keptOr(status), content };
  }
  if (owner.dropsUnrendered !== true) return null;
  return { ...file, status: keptOr(DROPPED_STATUS.edited) };
}

// Only a module this run loaded and the manifest records can have dropped a
// file: an unloaded module renders nothing, so every file it owns would look
// dropped.
function ownerOf(
  input: DroppedInput,
  path: string,
  byId: ReadonlyMap<string, Module>,
): Module | null {
  const entry = input.manifest.files[path];
  if (entry?.kind !== FILE_KIND.owned || path in input.rendered) return null;
  const owner = byId.get(entry.module);
  if (!owner || !(owner.id in input.manifest.modules)) return null;
  const answers = input.manifest.modules[owner.id]?.answers ?? {};
  return owner.retainsDropped?.(path, answers) ? null : owner;
}

export async function planDropped(input: DroppedInput): Promise<DroppedPlan> {
  const byId = new Map(input.modules.map((m) => [m.id, m]));
  const renderedFiles = await RenderedFiles.of(input.cwd, input.rendered);
  const dropped: DroppedFile[] = [];
  const outsideFilter: DroppedFile[] = [];
  const keepNoops: string[] = [];
  for (const path of Object.keys(input.manifest.files).sort()) {
    const owner = ownerOf(input, path, byId);
    const file =
      owner && (await droppedFile(input, path, owner, renderedFiles));
    if (input.keep.has(path) && keepChangesNothing(input, path, file)) {
      keepNoops.push(path);
    }
    if (!owner || !file) continue;
    if (input.covered.covers(path, owner.id)) dropped.push(file);
    else outsideFilter.push(file);
  }
  return { dropped, outsideFilter, keepNoops };
}

const NOTHING_TO_KEEP: ReadonlySet<DroppedStatus> = new Set([
  DROPPED_STATUS.missing,
  DROPPED_STATUS.renamed,
]);

// `--keep` of an owned file anbase no longer generates but would not delete
// anyway (already gone, the same file as a rendered one, retained or
// written only on disk) is accepted: there is nothing to keep it from.
function keepChangesNothing(
  input: DroppedInput,
  path: string,
  file: DroppedFile | null,
): boolean {
  if (file) return NOTHING_TO_KEEP.has(file.status);
  const entry = input.manifest.files[path];
  return entry?.kind === FILE_KIND.owned && !(path in input.rendered);
}
