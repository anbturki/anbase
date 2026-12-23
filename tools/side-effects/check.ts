import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { readWorkspacePackages } from "../publish-unpublished/graph";

export const VIOLATION_KIND = {
  missing: "missing",
  invalid: "invalid",
  outsideFiles: "outside-files",
} as const;
export type ViolationKind =
  (typeof VIOLATION_KIND)[keyof typeof VIOLATION_KIND];

export interface Violation {
  readonly kind: ViolationKind;
  readonly detail: string;
  readonly fix: string;
}

export interface CheckOptions {
  readonly repoRoot: string;
  readonly packagesDir: string;
  readonly scope: string;
}

const RELATIVE_PREFIX = "./";
const PARENT_SEGMENT = "..";

const SET_FALSE = "bun pm pkg set sideEffects=false --json";
const SET_FILES = `bun pm pkg set 'sideEffects=["./dist/<file>.js"]' --json`;

/**
 * Every published package declares `sideEffects`, so a bundler can drop the
 * modules behind a barrel the consumer never imports from.
 */
export function checkSideEffects(options: CheckOptions): Violation[] {
  const scopePrefix = `${options.scope}/`;
  const known = new Set(
    readWorkspacePackages(options.packagesDir, options.scope).map(
      (pkg) => pkg.dir,
    ),
  );
  const violations: Violation[] = [];
  for (const entry of readdirSync(options.packagesDir, {
    withFileTypes: true,
  })) {
    if (!entry.isDirectory()) {
      continue;
    }
    const dir = join(options.packagesDir, entry.name);
    const manifestPath = join(dir, "package.json");
    if (!existsSync(manifestPath)) {
      continue;
    }
    const where = relative(options.repoRoot, dir);
    const manifest: unknown = JSON.parse(readFileSync(manifestPath, "utf8"));
    if (typeof manifest !== "object" || manifest === null) {
      throw new Error(`${where}/package.json is not a JSON object`);
    }
    const { name } = manifest as { name?: unknown };
    if (typeof name !== "string" || !name.startsWith(scopePrefix)) {
      continue;
    }
    if (!known.has(dir)) {
      throw new Error(
        `${where}/package.json is named "${name}" but readWorkspacePackages could not read it (missing or non-string "version"?); fix the manifest instead of letting the side-effects check skip it`,
      );
    }
    violations.push(...manifestViolations(where, manifest));
  }
  return violations;
}

function manifestViolations(where: string, manifest: unknown): Violation[] {
  if (typeof manifest !== "object" || manifest === null) {
    return [];
  }
  if (!("sideEffects" in manifest)) {
    return [
      {
        kind: VIOLATION_KIND.missing,
        detail: `${where}/package.json has no "sideEffects" field, so bundlers keep every module behind its barrel`,
        fix: `in ${where}: ${SET_FALSE}, or list the files that run code on import: ${SET_FILES}`,
      },
    ];
  }
  const { sideEffects } = manifest;
  if (sideEffects === false) {
    return [];
  }
  if (!isStringList(sideEffects) || !sideEffects.length) {
    return [
      {
        kind: VIOLATION_KIND.invalid,
        detail: `${where}/package.json "sideEffects" is ${JSON.stringify(sideEffects)}; it must be false or a non-empty list of package-relative files`,
        fix: `in ${where}: ${SET_FALSE}, or ${SET_FILES}`,
      },
    ];
  }
  const rawFiles = "files" in manifest ? manifest.files : undefined;
  // No "files" field means npm ships the whole package (minus .npmignore
  // rules); `shipped: undefined` tells entryViolations to allow every entry
  // rather than flag it as outside a (nonexistent) files list.
  const shipped = isStringList(rawFiles) ? rawFiles : undefined;
  return sideEffects.flatMap((entry) => entryViolations(where, entry, shipped));
}

function entryViolations(
  where: string,
  entry: string,
  shipped: readonly string[] | undefined,
): Violation[] {
  const isPackageRelative = entry.startsWith(RELATIVE_PREFIX);
  const path = isPackageRelative ? entry.slice(RELATIVE_PREFIX.length) : entry;
  const hasParentSegment = path.split(/[/\\]/).includes(PARENT_SEGMENT);
  if (!isPackageRelative || hasParentSegment) {
    return [
      {
        kind: VIOLATION_KIND.invalid,
        detail: `${where}/package.json "sideEffects" entry "${entry}" is not a path inside the package starting with ./`,
        fix: `in ${where}: write the entry as ./<path from the package root>`,
      },
    ];
  }
  const isShipped =
    shipped === undefined ||
    shipped.some((root) => path === root || path.startsWith(`${root}/`));
  if (isShipped) {
    return [];
  }
  return [
    {
      kind: VIOLATION_KIND.outsideFiles,
      detail: `${where}/package.json "sideEffects" entry "${entry}" is not under any "files" entry (${shipped.join(", ")}), so the tarball never ships it`,
      fix: `in ${where}: name the file as it ships (usually ./dist/...)`,
    },
  ];
}

function isStringList(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === "string")
  );
}
