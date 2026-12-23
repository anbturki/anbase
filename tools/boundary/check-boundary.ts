#!/usr/bin/env bun
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { scanBoundaries } from "./scan";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const result = scanBoundaries({
  repoRoot,
  packagesDir: join(repoRoot, "packages"),
});

const summary = `${result.packages.length} packages, ${result.filesScanned} files`;

if (result.violations.length === 0) {
  console.log(`boundary check: ${summary}, 0 violations`);
  process.exit(0);
}

console.error(
  `boundary check: ${summary}, ${result.violations.length} violations`,
);
for (const violation of result.violations) {
  console.error(`  ${violation.file}: [${violation.kind}] ${violation.detail}`);
}
process.exit(1);
