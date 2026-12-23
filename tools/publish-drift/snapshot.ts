import { readExports, readSiblingImports, type SiblingImport } from "./exports";
import { extractPackage } from "./tarball";

export interface PackageSnapshot {
  readonly manifest: Record<string, unknown>;
  readonly exports: ReadonlySet<string>;
  readonly siblingImports: readonly SiblingImport[];
}

// Read everything needed out of the tarball while it is still extracted -
// callers only ever see plain data, so the temp directory can be cleaned up
// the moment this returns.
export async function snapshotOf(
  tarballPath: string,
  workDir: string,
): Promise<PackageSnapshot> {
  const { manifest, root } = await extractPackage(tarballPath, workDir);
  const [exports, siblingImports] = await Promise.all([
    readExports(root),
    readSiblingImports(root),
  ]);
  return { manifest, exports, siblingImports };
}
