import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface PackageContents {
  readonly manifest: Record<string, unknown>;
  /** Absolute path to the extracted `package/` directory. */
  readonly root: string;
}

export async function withTempDir<T>(
  use: (dir: string) => Promise<T>,
): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), "anbase-publish-drift-"));
  try {
    return await use(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function extractPackage(
  tarballPath: string,
  workDir: string,
): Promise<PackageContents> {
  await Bun.$`tar -xzf ${tarballPath} -C ${workDir}`.quiet();

  const root = join(workDir, "package");
  const parsed: unknown = await Bun.file(join(root, "package.json")).json();
  if (typeof parsed !== "object" || parsed === null) {
    throw new Error(`${tarballPath}: packaged manifest is not an object`);
  }
  return { manifest: parsed as Record<string, unknown>, root };
}
