import { join } from "node:path";
import {
  assertProjectPath,
  deleteDir,
  deleteFile,
  exists,
  read,
  write,
} from "./files";

/**
 * Each owned file as anbase last generated it, committed like a lockfile. It
 * is the common ancestor `anbase upgrade` merges the local copy and a fresh
 * render against.
 */
export const BASE_DIR = ".anbase/base";

export function basePath(cwd: string, path: string): string {
  assertProjectPath(path);
  return join(cwd, BASE_DIR, path);
}

export async function readBase(
  cwd: string,
  path: string,
): Promise<string | null> {
  const file = basePath(cwd, path);
  if (!(await exists(file))) return null;
  return await read(file);
}

export async function writeBase(
  cwd: string,
  path: string,
  content: string,
): Promise<void> {
  await write(basePath(cwd, path), content, { overwrite: true });
}

export async function deleteBase(cwd: string, path: string): Promise<void> {
  await deleteFile(basePath(cwd, path));
}

export async function deleteBaseTree(cwd: string, dir: string): Promise<void> {
  await deleteDir(basePath(cwd, dir));
}
