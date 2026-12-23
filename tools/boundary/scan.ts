import { readdirSync, readFileSync } from "node:fs";
import { extname, join, relative, resolve, sep } from "node:path";
import {
  FOREIGN_SCOPES,
  MANIFEST_DEPENDENCY_FIELDS,
  PRODUCT_TERMS,
  SCANNED_EXTENSIONS,
  SKIPPED_DIRECTORIES,
  type ViolationKind,
  VOCABULARY_EXEMPTIONS,
} from "./rules";
import {
  isRelative,
  isRuntimeBuiltin,
  packageNameOf,
  scopeOf,
} from "./specifier";
import { tokenize } from "./tokenize";

export type Violation = {
  kind: ViolationKind;
  file: string;
  detail: string;
};

export type ScanOptions = {
  repoRoot: string;
  packagesDir: string;
};

export type ScanResult = {
  packages: string[];
  filesScanned: number;
  violations: Violation[];
};

type PackageUnderScan = {
  name: string;
  root: string;
  declared: Set<string>;
  manifestPath: string;
};

const transpiler = new Bun.Transpiler({ loader: "tsx" });

const skipped = new Set<string>(SKIPPED_DIRECTORIES);
const scannedExtensions = new Set<string>(SCANNED_EXTENSIONS);
const foreignScopes = new Set<string>(FOREIGN_SCOPES);
const productTerms = new Set<string>(PRODUCT_TERMS);

export function scanBoundaries(options: ScanOptions): ScanResult {
  const packages = readPackages(options.packagesDir);
  const violations: Violation[] = [];
  let filesScanned = 0;

  for (const pkg of packages) {
    violations.push(...checkManifest(pkg, options.repoRoot));
    for (const file of sourceFilesIn(pkg.root)) {
      filesScanned += 1;
      violations.push(...checkFile(file, pkg, options.repoRoot));
    }
  }

  return {
    packages: packages.map((pkg) => pkg.name),
    filesScanned,
    violations: violations.sort(byFileThenKind),
  };
}

function byFileThenKind(left: Violation, right: Violation): number {
  return (
    left.file.localeCompare(right.file) ||
    left.kind.localeCompare(right.kind) ||
    left.detail.localeCompare(right.detail)
  );
}

function readPackages(packagesDir: string): PackageUnderScan[] {
  const packages: PackageUnderScan[] = [];
  for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || skipped.has(entry.name)) {
      continue;
    }
    const root = join(packagesDir, entry.name);
    const manifestPath = join(root, "package.json");
    const manifest = readManifest(manifestPath);
    if (manifest === null) {
      continue;
    }
    packages.push({
      name: typeof manifest.name === "string" ? manifest.name : entry.name,
      root,
      declared: declaredDependencies(manifest),
      manifestPath,
    });
  }
  return packages.sort((left, right) => left.name.localeCompare(right.name));
}

function readManifest(path: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (typeof parsed !== "object" || parsed === null) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function declaredDependencies(manifest: Record<string, unknown>): Set<string> {
  const declared = new Set<string>();
  for (const field of MANIFEST_DEPENDENCY_FIELDS) {
    const value = manifest[field];
    if (typeof value !== "object" || value === null) {
      continue;
    }
    for (const name of Object.keys(value)) {
      declared.add(name);
    }
  }
  return declared;
}

function checkManifest(pkg: PackageUnderScan, repoRoot: string): Violation[] {
  const file = relative(repoRoot, pkg.manifestPath);
  const violations: Violation[] = [];
  for (const name of pkg.declared) {
    const scope = scopeOf(name);
    if (scope !== null && foreignScopes.has(scope)) {
      violations.push({
        kind: "foreign-scope-dependency",
        file,
        detail: `declares a dependency on ${name}`,
      });
    }
  }
  return violations;
}

function* sourceFilesIn(root: string): Generator<string> {
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (skipped.has(entry.name)) {
      continue;
    }
    const path = join(root, entry.name);
    if (entry.isDirectory()) {
      yield* sourceFilesIn(path);
      continue;
    }
    if (scannedExtensions.has(extname(entry.name))) {
      yield path;
    }
  }
}

function checkFile(
  path: string,
  pkg: PackageUnderScan,
  repoRoot: string,
): Violation[] {
  const source = stripShebang(readFileSync(path, "utf8"));
  const file = relative(repoRoot, path);
  return [
    ...checkImports(source, path, file, pkg, repoRoot),
    ...checkVocabulary(source, file, pkg.name),
  ];
}

// Bun the runtime accepts a leading `#!` in an executable entrypoint, but
// Bun.Transpiler.scanImports rejects it as a parse error - drop the line
// before scanning.
function stripShebang(source: string): string {
  if (!source.startsWith("#!")) {
    return source;
  }
  const lineEnd = source.indexOf("\n");
  return lineEnd === -1 ? "" : source.slice(lineEnd + 1);
}

function checkImports(
  source: string,
  path: string,
  file: string,
  pkg: PackageUnderScan,
  repoRoot: string,
): Violation[] {
  const violations: Violation[] = [];
  for (const imported of transpiler.scanImports(source)) {
    const specifier = imported.path;
    if (isRelative(specifier)) {
      const escaped = relativeEscape(path, specifier, pkg.root, repoRoot);
      if (escaped !== null) {
        violations.push({
          kind: escaped,
          file,
          detail: `imports ${specifier}`,
        });
      }
      continue;
    }
    if (isRuntimeBuiltin(specifier)) {
      continue;
    }
    const name = packageNameOf(specifier);
    const scope = scopeOf(name);
    if (scope !== null && foreignScopes.has(scope)) {
      violations.push({
        kind: "foreign-scope-import",
        file,
        detail: `imports ${specifier}`,
      });
      continue;
    }
    if (name !== pkg.name && !pkg.declared.has(name)) {
      violations.push({
        kind: "undeclared-dependency",
        file,
        detail: `imports ${specifier}, which ${pkg.name} does not declare`,
      });
    }
  }
  return violations;
}

function relativeEscape(
  fromFile: string,
  specifier: string,
  packageRoot: string,
  repoRoot: string,
): ViolationKind | null {
  const target = resolve(fromFile, "..", specifier);
  if (!isInside(target, repoRoot)) {
    return "escapes-repo";
  }
  if (!isInside(target, packageRoot)) {
    return "escapes-package";
  }
  return null;
}

function isInside(target: string, root: string): boolean {
  const rooted = resolve(root);
  return target === rooted || target.startsWith(`${rooted}${sep}`);
}

function checkVocabulary(
  source: string,
  file: string,
  packageName: string,
): Violation[] {
  const tokens = tokenize(source);
  const exempted = new Set<string>(VOCABULARY_EXEMPTIONS[packageName] ?? []);
  const found = [...productTerms]
    .filter((term) => tokens.has(term) && !exempted.has(term))
    .sort();
  return found.map((term) => ({
    kind: "product-vocabulary" as const,
    file,
    detail: `uses the product term "${term}"`,
  }));
}
