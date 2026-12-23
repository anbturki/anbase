#!/usr/bin/env bun
// Writes a package's dist/docs/ from its skill, so every tarball carries the
// docs for exactly its own version; --check verifies they are all there.
//
//   bun scripts/build-package-docs.ts <package-dir>           (build-package.sh)
//   bun scripts/build-package-docs.ts --check <package-dir>   (publish.sh)
//
// The skill is plugins/anbase-kit/skills/anbase-<name>/SKILL.md, <name> being
// the package name without its scope. A package without one (a new package
// whose skill comes last) builds with a warning and no dist/docs; --check is
// what refuses a tarball without docs.
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { missingPackageDocs, writePackageDocs } from "./lib/package-docs-build";

const USAGE = "usage: build-package-docs.ts [--check] <package-dir>";

const { values, positionals } = parseArgs({
  args: Bun.argv.slice(2),
  options: { check: { type: "boolean" } },
  allowPositionals: true,
});

const packageArg = positionals[0];
if (packageArg === undefined) {
  console.error(USAGE);
  process.exit(2);
}
const packageDir = resolve(packageArg);

if (values.check) {
  const missing = missingPackageDocs(packageDir);
  if (missing.length) {
    console.error(
      `${packageDir}: ${missing.join(", ")} missing after build - write the package's skill at plugins/anbase-kit/skills/anbase-<name>/SKILL.md (anbase-repo, section 5), then build again`,
    );
    process.exit(1);
  }
} else {
  const result = await writePackageDocs(packageDir);
  if (!result.written) {
    console.error(
      `warn ${packageDir} has no skill at ${result.skillPath}, so dist/docs was not written; publish.sh refuses to publish it until the skill exists (anbase-repo, section 5).`,
    );
  }
}
