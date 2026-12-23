import { existsSync, statSync } from "node:fs";
import { join } from "node:path";

export function isDirectory(path: string): boolean {
  return existsSync(path) && statSync(path).isDirectory();
}

/**
 * Size travels with mtime because `lastModified` is only millisecond-resolution:
 * two writes inside one millisecond are otherwise indistinguishable, and a
 * snapshot would stay stale for the life of the process.
 */
export function fileStamp(path: string): string {
  const file = Bun.file(path);
  return `${path}:${file.lastModified}:${file.size}`;
}

export async function fingerprintFiles(
  dir: string,
  pattern: string,
): Promise<string> {
  if (!isDirectory(dir)) return "";
  const glob = new Bun.Glob(pattern);
  const entries: string[] = [];
  for await (const path of glob.scan({ cwd: dir, absolute: true })) {
    entries.push(fileStamp(path));
  }
  return entries.sort().join("\n");
}

export async function readJsonObject(
  path: string,
): Promise<Record<string, unknown> | undefined> {
  const file = Bun.file(path);
  if (!(await file.exists())) return undefined;
  try {
    const parsed: unknown = await file.json();
    const isObject =
      typeof parsed === "object" && parsed !== null && !Array.isArray(parsed);
    return isObject ? { ...parsed } : undefined;
  } catch {
    return undefined;
  }
}

export async function readPackageVersion(
  packageDir: string,
): Promise<string | null> {
  const manifest = await readJsonObject(join(packageDir, "package.json"));
  const version = manifest?.version;
  return typeof version === "string" ? version : null;
}
