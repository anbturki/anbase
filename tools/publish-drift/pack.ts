import { join } from "node:path";
import type { PackageSnapshot } from "./snapshot";
import { snapshotOf } from "./snapshot";
import { withTempDir } from "./tarball";

export type PackPort = (packageDir: string) => Promise<PackageSnapshot>;

// A real pack, not a read of packages/<x>/package.json: packing rewrites
// `workspace:*` dependency specifiers to concrete versions, so only the packed
// manifest is comparable with what the registry holds.
export function createBunPack(): PackPort {
  return (packageDir) =>
    withTempDir(async (dir) => {
      const tarball = join(dir, "package.tgz");
      await Bun.$`bun pm pack --quiet --ignore-scripts --filename ${tarball}`
        .cwd(packageDir)
        .quiet();
      return snapshotOf(tarball, dir);
    });
}
