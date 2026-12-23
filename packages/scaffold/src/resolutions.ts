import type { KeyPath } from "./edit";
import { type FileResolutions, formatKeyPath, type Resolution } from "./patch";

/** `<path>` or `<path>:<key>`; a key is written the way `formatKeyPath` prints it. */
export interface ResolutionTarget {
  raw: string;
  path: string;
  key?: string;
  resolution: Resolution;
}

export class ResolutionTargetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ResolutionTargetError";
  }
}

const KEY_SEPARATOR = ":";

/** Paths hold no `:`, so the first one starts the key (`scripts["db:generate"]` keeps its own). */
export function parseResolutionTarget(
  raw: string,
  resolution: Resolution,
): ResolutionTarget {
  const at = raw.indexOf(KEY_SEPARATOR);
  if (at === -1) return { raw, path: raw, resolution };
  const path = raw.slice(0, at);
  const key = raw.slice(at + 1);
  if (path === "" || key === "") {
    throw new ResolutionTargetError(
      `--${resolution} takes <path> or <path>:<key>, not "${raw}".`,
    );
  }
  return { raw, path, key, resolution };
}

function targetId(target: ResolutionTarget): string {
  return target.key === undefined
    ? target.path
    : `${target.path}${KEY_SEPARATOR}${target.key}`;
}

interface MutableResolutions {
  file?: Resolution;
  keys: Map<string, Resolution>;
}

/** Groups targets by file; naming one file or key with both `--keep` and `--take` is refused. */
export function groupResolutions(
  targets: readonly ResolutionTarget[],
): Map<string, FileResolutions> {
  const seen = new Map<string, Resolution>();
  const byPath = new Map<string, MutableResolutions>();
  for (const target of targets) {
    const id = targetId(target);
    const earlier = seen.get(id);
    if (earlier !== undefined && earlier !== target.resolution) {
      throw new ResolutionTargetError(
        `${id} is named by both --keep and --take; pick one.`,
      );
    }
    seen.set(id, target.resolution);
    const entry: MutableResolutions = byPath.get(target.path) ?? {
      keys: new Map(),
    };
    if (target.key === undefined) entry.file = target.resolution;
    else entry.keys.set(target.key, target.resolution);
    byPath.set(target.path, entry);
  }
  return byPath;
}

/** What a target can match: the file's conflict state and its settled key changes. */
export interface ResolvedFile {
  path: string;
  hasConflict: boolean;
  changes: readonly { path: KeyPath; resolution?: Resolution }[];
}

function matches(target: ResolutionTarget, file: ResolvedFile): boolean {
  if (target.key === undefined) return file.hasConflict;
  return file.changes.some(
    (change) =>
      change.resolution === target.resolution &&
      formatKeyPath(change.path) === target.key,
  );
}

/** Targets that settled nothing: no conflict in that file, or no such key change. */
export function unmatchedTargets(
  targets: readonly ResolutionTarget[],
  files: readonly ResolvedFile[],
): ResolutionTarget[] {
  return targets.filter((target) => {
    const file = files.find((f) => f.path === target.path);
    return file === undefined || !matches(target, file);
  });
}
