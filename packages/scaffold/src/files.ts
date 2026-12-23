import { access, lstat, mkdir, realpath, rm } from "node:fs/promises";
import { basename, dirname, join, posix, sep, win32 } from "node:path";

export interface WriteOptions {
  overwrite?: boolean;
}

export class FileConflictError extends Error {
  constructor(readonly path: string) {
    super(`File already exists: ${path} (pass overwrite: true to replace)`);
    this.name = "FileConflictError";
  }
}

/** Thrown when a module or manifest names a path outside the project. */
export class PathOutsideProjectError extends Error {
  constructor(readonly path: string) {
    super(`Refusing ${path}: not a path inside the project`);
    this.name = "PathOutsideProjectError";
  }
}

export function normalizePath(path: string): string {
  return posix.normalize(path.replaceAll("\\", "/")).replace(/^\.\//, "");
}

/** A relative path that stays inside the directory it is resolved against. */
export function isProjectPath(path: string): boolean {
  if (path === "" || posix.isAbsolute(path) || win32.isAbsolute(path)) {
    return false;
  }
  const normalized = normalizePath(path);
  return normalized !== ".." && !normalized.startsWith("../");
}

export function assertProjectPath(path: string): void {
  if (!isProjectPath(path)) throw new PathOutsideProjectError(path);
}

async function isPresent(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch {
    return false;
  }
}

// Where a write to `path` would really land: its deepest existing part with
// symlinks resolved, plus the parts not created yet. A link that resolves
// nowhere throws.
async function landingPath(path: string): Promise<string> {
  let existing = path;
  const missing: string[] = [];
  while (!(await isPresent(existing))) {
    const parent = dirname(existing);
    if (parent === existing) break;
    missing.unshift(basename(existing));
    existing = parent;
  }
  return join(await realpath(existing), ...missing);
}

/**
 * `assertProjectPath`, plus: no symlink along `path` leads out of `root`.
 * Every file a module or an upgrade writes or deletes passes through it.
 */
export async function assertInsideProject(
  root: string,
  path: string,
): Promise<void> {
  assertProjectPath(path);
  const realRoot = await landingPath(root);
  const target = await landingPath(join(root, path)).catch(() => null);
  const inside =
    target === realRoot || target?.startsWith(`${realRoot}${sep}`) === true;
  if (!inside) throw new PathOutsideProjectError(path);
}

export async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export async function ensureDir(path: string): Promise<void> {
  await mkdir(path, { recursive: true });
}

export async function write(
  path: string,
  content: string | Uint8Array,
  opts: WriteOptions = {},
): Promise<void> {
  if (!opts.overwrite && (await exists(path))) {
    throw new FileConflictError(path);
  }
  await ensureDir(dirname(path));
  await Bun.write(path, content);
}

export async function read(path: string): Promise<string> {
  return await Bun.file(path).text();
}

/**
 * Delete a file if it exists. No-op if the path doesn't exist or is a
 * directory; that idempotency is the point - module.revert() can call this
 * unconditionally without checking exists() first. Throws on permission errors.
 */
export async function deleteFile(path: string): Promise<void> {
  await rm(path, { force: true });
}

/**
 * Delete a directory tree if it exists. No-op if the path doesn't exist.
 * Used by module.revert() for module-owned dirs (e.g. `apps/backend/src/lib/foo`).
 * Caller is responsible for not deleting dirs that contain user content.
 */
export async function deleteDir(path: string): Promise<void> {
  await rm(path, { recursive: true, force: true });
}

export function interpolate(
  template: string,
  vars: Record<string, string>,
): string {
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key: string) => {
    const value = vars[key];
    if (value === undefined) {
      throw new Error(`Missing template variable: ${key}`);
    }
    return value;
  });
}

export async function copyTemplate(
  from: string,
  to: string,
  vars: Record<string, string> = {},
  opts: WriteOptions = {},
): Promise<void> {
  const template = await read(from);
  await write(to, interpolate(template, vars), opts);
}
