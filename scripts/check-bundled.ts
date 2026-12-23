import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
  type BuildMetafile,
  bundledModules,
  type DependencyManifest,
} from "./lib/plain-externals";

// Reads a plain package's `bun build --metafile` output, lists every package
// the build inlined, and fails on an `@anbase/*` module no allowed specifier
// reaches (see BUNDLED_ANBASE_SPECIFIERS).
//
//   bun scripts/check-bundled.ts <metafile> <package-dir>

const [, , metafilePath, packageDir = "."] = process.argv;
if (!metafilePath) {
  console.error("usage: check-bundled.ts <metafile> <package-dir>");
  process.exit(1);
}
const root = resolve(packageDir);
const manifest: DependencyManifest = await Bun.file(
  join(root, "package.json"),
).json();
const metafile: BuildMetafile = await Bun.file(metafilePath).json();

const owners = new Map<string, string | null>();

function manifestName(dir: string): string | null {
  const path = join(dir, "package.json");
  if (!existsSync(path)) return null;
  const name: unknown = JSON.parse(readFileSync(path, "utf8")).name;
  return typeof name === "string" ? name : null;
}

/** The `name` of the nearest package.json above a file; inputs are relative to the package dir. */
function ownerOf(input: string): string | null {
  const start = dirname(resolve(root, input));
  const cached = owners.get(start);
  if (cached !== undefined) return cached;
  let found: string | null = null;
  for (let dir = start; ; dir = dirname(dir)) {
    found = manifestName(dir);
    if (found !== null || dirname(dir) === dir) break;
  }
  owners.set(start, found);
  return found;
}

const { bundled, refused } = bundledModules(manifest, metafile, ownerOf);
if (bundled.length) console.error(`bundling: ${bundled.join(", ")}`);
if (refused.length) {
  console.error(
    `${manifest.name} would bundle @anbase/* modules no allowed specifier reaches:\n  ${refused.join("\n  ")}\nDeclare the package in dependencies (a module with classes must have one copy), or, for plain data only, add its specifier to BUNDLED_ANBASE_SPECIFIERS in scripts/lib/plain-externals.ts.`,
  );
  process.exit(1);
}
