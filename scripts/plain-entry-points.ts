import { existsSync } from "node:fs";
import { join } from "node:path";
import type { PackageManifest } from "./lib/package-exports";
import { plainEntries } from "./lib/plain-entries";

// Prints the source entry point behind every JS target in a plain package's
// `exports` map, one per line, root entry first: `./dist/levels.js` is built
// from `./src/levels.ts`. `exports` is what consumers can import, so it is
// also the one list of what has to be built.

const [, , packageDir = "."] = process.argv;
const manifest: PackageManifest = await Bun.file(
  join(packageDir, "package.json"),
).json();

const { sources, problems } = plainEntries(manifest, (source) =>
  existsSync(join(packageDir, source)),
);

if (problems.length) {
  console.error(
    `cannot build every exports entry:\n  ${problems.join("\n  ")}`,
  );
  process.exit(1);
}

console.log(sources.join("\n"));
