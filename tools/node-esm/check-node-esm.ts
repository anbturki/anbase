#!/usr/bin/env bun
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Glob } from "bun";
import {
  exportTargets,
  isJsTarget,
  isTypesTarget,
  isWildcardTarget,
  type PackageManifest,
} from "../../scripts/lib/package-exports";

// A subpath whose `types` file was never emitted resolves to `any` or fails
// with TS2307 in the consumer, while its JS still imports fine.
async function missingDeclarations(
  dir: string,
  manifest: PackageManifest,
): Promise<string[]> {
  const missing: string[] = [];
  for (const target of exportTargets(manifest.exports).filter(isTypesTarget)) {
    const where = [target.subpath, ...target.conditions].join(" > ");
    if (isWildcardTarget(target)) {
      missing.push(
        `exports ${where}: wildcard subpaths are not supported, list each entry`,
      );
    } else if (!(await Bun.file(join(dir, target.file)).exists())) {
      missing.push(`exports ${where}: ${target.file} does not exist`);
    }
  }
  return missing;
}

const packagesDir = fileURLToPath(new URL("../../packages/", import.meta.url));

// Node never reads a declaration file, so TypeScript's node16/nodenext
// resolution of dist/**/*.d.ts is checked statically.
const EXTENSIONLESS_RELATIVE =
  /(?:\bfrom\s*|\bimport\s*\(\s*)"(\.\.?\/[^"]*?)(?<!\.js)"/g;

async function extensionlessDeclarations(dir: string): Promise<string[]> {
  const found: string[] = [];
  const distDir = join(dir, "dist");
  for await (const file of new Glob("**/*.d.ts").scan(distDir)) {
    const source = await Bun.file(join(distDir, file)).text();
    for (const [, specifier] of source.matchAll(EXTENSIONLESS_RELATIVE)) {
      found.push(`dist/${file} imports "${specifier}"`);
    }
  }
  return found;
}

// Bun decodes a `// @bun` file as Latin-1, so any non-ASCII text in one runs
// as mojibake (scripts/strip-bun-pragma.ts).
const BUN_PRAGMA_HEADER = /^(?:#!.*\n)?\/\/ @bun\n/;
const NON_ASCII = /[\u0080-\u{10FFFF}]/u;

async function latin1DecodedScripts(dir: string): Promise<string[]> {
  const found: string[] = [];
  const distDir = join(dir, "dist");
  for await (const file of new Glob("**/*.js").scan(distDir)) {
    const source = await Bun.file(join(distDir, file)).text();
    if (BUN_PRAGMA_HEADER.test(source) && NON_ASCII.test(source)) {
      found.push(`dist/${file} has a // @bun pragma and non-ASCII text`);
    }
  }
  return found;
}

// Importing by the package's own name goes through its `exports` map, the
// way a consumer's Node or Vitest resolves it.
async function importUnderNode(dir: string, name: string): Promise<string> {
  const proc = Bun.spawn(
    [
      "node",
      "--input-type=module",
      "-e",
      `await import(${JSON.stringify(name)});`,
    ],
    { cwd: dir, stdout: "ignore", stderr: "pipe" },
  );
  const [stderr, exitCode] = await Promise.all([
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (exitCode === 0) return "";
  const lines = stderr.trim().split("\n");
  return lines.find((line) => /^\w*Error\b/.test(line)) ?? lines[0] ?? "";
}

const failures: string[] = [];
let checked = 0;

for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const dir = join(packagesDir, entry.name);
  const manifestFile = Bun.file(join(dir, "package.json"));
  if (!(await manifestFile.exists())) continue;
  const manifest: PackageManifest = await manifestFile.json();
  const subpaths = [
    ...new Set(
      exportTargets(manifest.exports)
        .filter(isJsTarget)
        .map((target) => target.subpath),
    ),
  ];
  if (!subpaths.length) continue;

  for (const subpath of subpaths) {
    const specifier = `${manifest.name}${subpath.slice(1)}`;
    checked += 1;
    const error = await importUnderNode(dir, specifier);
    if (error !== "") failures.push(`${specifier}: ${error}`);
  }
  for (const declaration of await missingDeclarations(dir, manifest)) {
    failures.push(`${manifest.name}: ${declaration}`);
  }
  for (const declaration of await extensionlessDeclarations(dir)) {
    failures.push(`${manifest.name}: ${declaration}`);
  }
  for (const script of await latin1DecodedScripts(dir)) {
    failures.push(`${manifest.name}: ${script}`);
  }
}

if (!failures.length) {
  console.log(
    `node esm check: ${checked} entry points import under plain Node`,
  );
  process.exit(0);
}

console.error(
  `node esm check: ${failures.length} of ${checked} entry points fail`,
);
for (const failure of failures) console.error(`  ${failure}`);
process.exit(1);
