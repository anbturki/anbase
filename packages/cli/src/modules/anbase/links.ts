import { readlink, realpath, stat } from "node:fs/promises";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  parse,
  relative,
  sep,
} from "node:path";

const MISSING_TARGET_CODES: readonly string[] = ["ENOENT", "ELOOP"];
const READLINK_CODE = {
  /** The path exists and is not a link. */
  notALink: "EINVAL",
  nothingThere: "ENOENT",
  /** A file stands where a directory would. */
  parentNotADirectory: "ENOTDIR",
} as const;

/** Linux's MAXSYMLINKS: a chain longer than this is treated as a loop. */
const MAX_LINK_HOPS = 40;

function errorCode(err: unknown): string | undefined {
  if (!(err instanceof Error) || !("code" in err)) return undefined;
  return String(err.code);
}

export function isMissingTarget(err: unknown): boolean {
  const code = errorCode(err);
  return code !== undefined && MISSING_TARGET_CODES.includes(code);
}

export const LANDING_KIND = {
  inside: "inside",
  outside: "outside",
  loop: "loop",
  noDirectory: "noDirectory",
} as const;

/** Where a project path leads once every link on the way is followed. */
export type Landing =
  | { readonly kind: typeof LANDING_KIND.inside; readonly path: string }
  | { readonly kind: typeof LANDING_KIND.outside }
  | { readonly kind: typeof LANDING_KIND.loop }
  | { readonly kind: typeof LANDING_KIND.noDirectory };

interface Resolved {
  /** Absolute, with every link on the way followed. */
  readonly path: string;
  /** Writing `path` would need a directory that does not exist, or one that is a file. */
  readonly unreachable: boolean;
}

function partsOf(path: string): string[] {
  return path.split(sep).filter((part) => part !== "" && part !== ".");
}

/**
 * `path` with every link followed part by part, so a link anywhere on the
 * way (a directory link, a link to nothing yet) is resolved, never kept as
 * a name: Python's `os.path.realpath(strict=False)` walk. Null on a loop.
 */
async function resolveLinks(path: string): Promise<Resolved | null> {
  const pending = partsOf(path);
  let resolved = parse(path).root;
  let missing = false;
  let unreachable = false;
  let hops = 0;
  for (let part = pending.shift(); part !== undefined; part = pending.shift()) {
    if (missing) unreachable = true;
    if (part === "..") {
      resolved = dirname(resolved);
      continue;
    }
    resolved = join(resolved, part);
    if (missing) continue;
    let target: string;
    try {
      target = await readlink(resolved);
    } catch (err) {
      const code = errorCode(err);
      if (code === READLINK_CODE.notALink) continue;
      const underAFile = code === READLINK_CODE.parentNotADirectory;
      if (code !== READLINK_CODE.nothingThere && !underAFile) throw err;
      missing = true;
      unreachable ||= underAFile;
      continue;
    }
    hops++;
    if (hops > MAX_LINK_HOPS) return null;
    pending.unshift(...partsOf(target));
    resolved = isAbsolute(target) ? parse(target).root : dirname(resolved);
  }
  return { path: resolved, unreachable };
}

/**
 * Where the project file `name` really is: a project-relative path with
 * every link resolved, so a caller reads, writes and deletes that one file
 * and never a link name; or why it cannot be (a loop, a path outside, a
 * directory a link leads into that does not exist).
 */
export async function landingOf(cwd: string, name: string): Promise<Landing> {
  const root = await realpath(cwd);
  const end = await resolveLinks(join(root, name));
  if (end === null) return { kind: LANDING_KIND.loop };
  const path = relative(root, end.path);
  const leaves = path === ".." || path.startsWith(`..${sep}`);
  if (path === "" || leaves || isAbsolute(path)) {
    return { kind: LANDING_KIND.outside };
  }
  if (end.unreachable) return { kind: LANDING_KIND.noDirectory };
  return { kind: LANDING_KIND.inside, path: path.split(sep).join("/") };
}

async function identity(path: string): Promise<string | null> {
  try {
    const found = await stat(path);
    return `${found.dev}:${found.ino}`;
  } catch {
    return null;
  }
}

function swapCase(name: string): string {
  const upper = name.toUpperCase();
  return upper === name ? name.toLowerCase() : upper;
}

/** Whether `dir` (which exists) treats names that differ only in case as one, read off its own entries. */
async function caseInsensitive(dir: string): Promise<boolean> {
  for (let current = dir; current !== dirname(current); ) {
    const name = basename(current);
    const swapped = swapCase(name);
    if (swapped !== name) {
      const other = await identity(join(dirname(current), swapped));
      return other !== null && other === (await identity(current));
    }
    current = dirname(current);
  }
  return false;
}

/**
 * Whether two `inside` landings are one file: the same path, the same inode
 * (a hard link), or, for files not created yet, names one case-insensitive
 * file system would store as one.
 */
export async function sameFile(
  cwd: string,
  a: string,
  b: string,
): Promise<boolean> {
  if (a === b) return true;
  const root = await realpath(cwd);
  const first = await identity(join(root, a));
  if (first !== null) return first === (await identity(join(root, b)));
  if (a.toLowerCase() !== b.toLowerCase()) return false;
  return caseInsensitive(root);
}
