import { join } from "node:path";
import {
  type DependencyManifest,
  externalPatterns,
} from "./lib/plain-externals";

// Prints one `--external=<pattern>` flag per line for a plain package's
// `bun build`: the runtime's modules and its runtime dependencies stay
// imports, devDependencies the source imports are bundled into dist.
// scripts/check-bundled.ts then checks what was bundled.

const [, , packageDir = "."] = process.argv;
const manifest: DependencyManifest = await Bun.file(
  join(packageDir, "package.json"),
).json();

for (const pattern of externalPatterns(manifest)) {
  console.log(`--external=${pattern}`);
}
