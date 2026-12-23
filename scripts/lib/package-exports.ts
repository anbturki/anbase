export type PackageExports =
  | string
  | readonly unknown[]
  | Record<string, unknown>;

export interface PackageManifest {
  name: string;
  exports?: PackageExports;
}

export interface ExportTarget {
  subpath: string;
  /** Condition keys from the subpath down to the file, outermost first. */
  conditions: readonly string[];
  file: string;
}

const ROOT_SUBPATH = ".";
const TYPES_CONDITION = "types";
const WILDCARD = "*";
const JS_FILE = /\.[cm]?js$/;

function targetsUnder(
  subpath: string,
  conditions: readonly string[],
  value: unknown,
): ExportTarget[] {
  if (typeof value === "string") return [{ subpath, conditions, file: value }];
  if (Array.isArray(value)) {
    return value.flatMap((fallback) =>
      targetsUnder(subpath, conditions, fallback),
    );
  }
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([condition, nested]) =>
    targetsUnder(subpath, [...conditions, condition], nested),
  );
}

// `"exports": "./x.js"`, a fallback array, or a conditions object with no
// "." keys is Node's sugar for `{ ".": value }`.
function isFallbackArray(value: PackageExports): value is readonly unknown[] {
  return Array.isArray(value);
}

function bySubpath(exportsField: PackageExports): Record<string, unknown> {
  if (typeof exportsField === "string" || isFallbackArray(exportsField)) {
    return { [ROOT_SUBPATH]: exportsField };
  }
  const keys = Object.keys(exportsField);
  if (keys.some((key) => key.startsWith(ROOT_SUBPATH))) return exportsField;
  return { [ROOT_SUBPATH]: exportsField };
}

export function exportTargets(
  exportsField: PackageExports | undefined,
): ExportTarget[] {
  if (exportsField === undefined) return [];
  return Object.entries(bySubpath(exportsField)).flatMap(([subpath, value]) =>
    targetsUnder(subpath, [], value),
  );
}

export function isTypesTarget(target: ExportTarget): boolean {
  return target.conditions.at(-1) === TYPES_CONDITION;
}

export function isJsTarget(target: ExportTarget): boolean {
  return !isTypesTarget(target) && JS_FILE.test(target.file);
}

export function isWildcardTarget(target: ExportTarget): boolean {
  return target.subpath.includes(WILDCARD) || target.file.includes(WILDCARD);
}
