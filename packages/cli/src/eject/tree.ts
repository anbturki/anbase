import { mkdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { EJECT_DEFAULTS } from "./constants";

const ALL_FILES = "**/*";

function isIgnored(path: string): boolean {
  const ignored: readonly string[] = EJECT_DEFAULTS.ignoredDirs;
  return path.split("/").some((segment) => ignored.includes(segment));
}

/** The files under `dir`, `/`-separated and sorted, leaving out the ignored directories and symlinks. */
export async function listTree(dir: string): Promise<string[]> {
  const files: string[] = [];
  for await (const path of new Bun.Glob(ALL_FILES).scan({
    cwd: dir,
    dot: true,
    onlyFiles: true,
  })) {
    const normalized = path.replaceAll("\\", "/");
    if (!isIgnored(normalized)) files.push(normalized);
  }
  return files.sort();
}

export async function copyTree(from: string, to: string): Promise<void> {
  await copyFiles(from, await listTree(from), to);
}

async function copyFiles(
  from: string,
  files: readonly string[],
  to: string,
): Promise<void> {
  for (const path of files) {
    await mkdir(dirname(join(to, path)), { recursive: true });
    await Bun.write(join(to, path), Bun.file(join(from, path)));
  }
}

/** Replaces `to`'s tracked content with `from`'s, so a staged diff shows exactly `from`. */
export async function overlayTree(
  from: string,
  to: string,
  files?: readonly string[],
): Promise<void> {
  const copied = files ?? (await listTree(from));
  await rm(to, { recursive: true, force: true });
  await copyFiles(from, copied, to);
}

/** SHA-256 over every file's path and bytes, in path order. */
export async function contentHash(dir: string): Promise<string> {
  const hasher = new Bun.CryptoHasher("sha256");
  for (const path of await listTree(dir)) {
    hasher.update(path);
    hasher.update("\0");
    hasher.update(await Bun.file(join(dir, path)).arrayBuffer());
    hasher.update("\0");
  }
  return hasher.digest("hex");
}
