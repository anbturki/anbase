import { join } from "node:path";
import { readBase } from "./base";
import { exists, read } from "./files";
import { FILE_KIND, filesOfKind, type Manifest } from "./manifest";
import type { TemplateMerger } from "./merge";
import type { Module } from "./module";
import {
  type FileResolutions,
  isAncestor,
  type KeyChange,
  PATCH_BASE_SOURCE,
  PATCH_STATUS,
  type PatchBase,
  type PatchFileOptions,
  type PatchFormat,
  type PatchStatus,
  patchFormatOf,
  RESOLUTION,
  type Resolution,
  selectPatchAdapter,
} from "./patch";
import type { Render } from "./render";

export interface PatchedFile {
  path: string;
  module: string;
  format: PatchFormat;
  status: PatchStatus;
  changes: KeyChange[];
  /** What `--apply` writes to the project file; `undefined` leaves it alone. */
  write?: string;
  /** Unified diff of a text file's change, for the report. */
  diff?: string;
  /** Stored on apply as the ancestor the next upgrade compares against: the render, unless a kept value with no true ancestor replaces it. */
  base: string;
  /** How `--keep`/`--take` settled the file as a whole (a text file, or a deleted one). */
  resolution?: Resolution;
  /** A conflict no `--keep`/`--take` settled; `--apply` refuses while one is. */
  blocked: boolean;
  /** Compared against a true ancestor (stored or reconstructed), not a guess at one. */
  ancestor: boolean;
}

/** A `patched` manifest entry the render does not produce, so the upgrade cannot compare it. */
export interface UnrenderedPatch {
  path: string;
  module: string;
  /** Whether the project keeps a stored base for it. */
  ancestor: boolean;
}

type Rescope = (text: string) => string;

export async function readOptional(path: string): Promise<string | null> {
  if (!(await exists(path))) return null;
  return await read(path);
}

export interface PatchedInput {
  path: string;
  module: string;
  local: string | null;
  next: string;
  base: PatchBase | null;
  resolutions: FileResolutions;
  /** Read and write it as these say instead of by its name. */
  options?: PatchFileOptions;
}

type PatchedEntry = Pick<
  PatchedFile,
  "path" | "module" | "format" | "base" | "ancestor"
>;

/**
 * A stored ancestor means the file existed after the last apply, so its
 * absence is the project's deletion: kept while the template has not moved,
 * a conflict when it has. With no ancestor it is created.
 */
async function planMissing(
  input: PatchedInput,
  entry: PatchedEntry,
  merger: TemplateMerger,
): Promise<PatchedFile> {
  const { path, next, base } = input;
  const diff = await merger.diff("", next, path);
  const created: PatchedFile = {
    ...entry,
    status: PATCH_STATUS.patch,
    changes: [],
    write: next,
    diff,
    blocked: false,
  };
  if (!isAncestor(base)) return created;
  if (base.text === next) {
    return {
      ...entry,
      status: PATCH_STATUS.unchanged,
      changes: [],
      blocked: false,
    };
  }
  const resolution = input.resolutions.file;
  const conflict: PatchedFile = {
    ...entry,
    status: PATCH_STATUS.conflict,
    changes: [],
    diff,
    resolution,
    blocked: resolution === undefined,
  };
  if (resolution === RESOLUTION.take) return { ...conflict, write: next };
  return conflict;
}

export async function planPatched(
  input: PatchedInput,
  merger: TemplateMerger,
  toScope: Rescope,
): Promise<PatchedFile> {
  const { path, module, next } = input;
  const format = patchFormatOf(path, input.options);
  const entry: PatchedEntry = {
    path,
    module,
    format,
    base: next,
    ancestor: isAncestor(input.base),
  };
  if (input.local === null) return await planMissing(input, entry, merger);
  const outcome = await selectPatchAdapter(path, input.options).plan({
    path,
    local: input.local,
    base: input.base,
    next,
    toScope,
    merger,
    resolutions: input.resolutions,
  });
  return { ...entry, ...outcome, base: outcome.base ?? next };
}

export async function readRendered(
  render: Render | null,
  path: string,
): Promise<string | null> {
  if (!render) return null;
  return await readOptional(join(render.dir, path));
}

/**
 * Only the templates of this CLI can be rendered, so the recorded render is
 * the one the project got exactly when the manifest records this CLI version
 * (renders also read CLI-wide inputs such as pinned package versions), no
 * module moved since, and every module's answers were recorded (an older
 * manifest's missing answers are guessed defaults).
 */
export function atRecordedVersions(
  manifest: Manifest,
  modules: readonly Module[],
  cliVersion: string | undefined,
): boolean {
  if (cliVersion === undefined || manifest.cliVersion !== cliVersion) {
    return false;
  }
  return Object.entries(manifest.modules).every(([id, entry]) => {
    const current = modules.find((m) => m.id === id);
    return current?.version === entry.version && entry.answers !== undefined;
  });
}

/** Stored ancestor first; otherwise the render with the recorded answers, a true ancestor at the recorded versions. */
export async function patchBaseFor(
  cwd: string,
  path: string,
  recordedRender: Render,
  reconstructable: boolean,
): Promise<PatchBase | null> {
  const stored = await readBase(cwd, path);
  if (stored !== null)
    return { source: PATCH_BASE_SOURCE.stored, text: stored };
  const recorded = await readRendered(recordedRender, path);
  if (recorded === null) return null;
  const source = reconstructable
    ? PATCH_BASE_SOURCE.reconstructed
    : PATCH_BASE_SOURCE.recordedAnswers;
  return { source, text: recorded };
}

/** Every `patched` manifest entry not in `planned`, so the report accounts for all of them. */
export async function unrenderedPatches(
  cwd: string,
  manifest: Manifest,
  planned: ReadonlySet<string>,
): Promise<UnrenderedPatch[]> {
  const unrendered: UnrenderedPatch[] = [];
  for (const path of filesOfKind(manifest, FILE_KIND.patched)) {
    if (planned.has(path)) continue;
    unrendered.push({
      path,
      module: manifest.files[path]?.module ?? "",
      ancestor: (await readBase(cwd, path)) !== null,
    });
  }
  return unrendered;
}
