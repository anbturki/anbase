import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const DEPENDENCY_FIELDS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
] as const;
export type DependencyField = (typeof DEPENDENCY_FIELDS)[number];

const ROOT_MANIFEST = "package.json";
// Future-proofing: no tools/* manifest exists today, and one there would not
// be a workspace member, so name it explicitly.
const EXTRA_MEMBER_PATTERNS = ["tools/*"] as const;
const INTERNAL_SCOPE = "@anbase/";
const WORKSPACE_PROTOCOL = "workspace:";
const ALIAS_PROTOCOL = "npm:";
const LISTED_FIELD: DependencyField = "dependencies";

export interface DirectDependency {
  /** A repo-relative manifest path, or the list's own location. */
  readonly location: string;
  readonly field: DependencyField;
  /** The key in the manifest; differs from `name` for an `npm:` alias. */
  readonly declaredName: string;
  /** Undefined for a name installed unversioned (`bun add <name>`). */
  readonly spec?: string;
  /** The package actually installed. */
  readonly name: string;
  readonly range?: string;
}

/** Package names installed somewhere other than a manifest, e.g. into a consumer project. */
export interface DependencyList {
  readonly location: string;
  readonly names: readonly string[];
}

export interface ManifestScan {
  readonly manifests: readonly string[];
  readonly dependencies: readonly DirectDependency[];
  /** Undefined when the root manifest has no `trustedDependencies`. */
  readonly trustedDependencies?: readonly string[];
}

type Manifest = Record<string, unknown>;

export function scanManifests(repoRoot: string): ManifestScan {
  const root = readManifest(join(repoRoot, ROOT_MANIFEST));
  const manifests = [ROOT_MANIFEST, ...memberManifests(repoRoot, root)];
  const dependencies = manifests.flatMap((manifest) =>
    externalDependencies(manifest, readManifest(join(repoRoot, manifest))),
  );
  return {
    manifests,
    dependencies,
    trustedDependencies: Array.isArray(root.trustedDependencies)
      ? stringArray(root.trustedDependencies)
      : undefined,
  };
}

export function listedDependencies(
  lists: readonly DependencyList[],
): DirectDependency[] {
  return lists.flatMap((list) =>
    list.names.map((entry) => listedDependency(list.location, entry)),
  );
}

function listedDependency(location: string, entry: string): DirectDependency {
  const { name, range } = splitVersion(entry);
  return {
    location,
    field: LISTED_FIELD,
    declaredName: name,
    name,
    spec: range,
    range,
  };
}

/** Repo-relative `package.json` paths of the root's workspace members. */
export function workspaceMemberManifests(repoRoot: string): string[] {
  const root = readManifest(join(repoRoot, ROOT_MANIFEST));
  return globManifests(repoRoot, workspacePatterns(root));
}

function memberManifests(repoRoot: string, root: Manifest): string[] {
  return globManifests(repoRoot, [
    ...workspacePatterns(root),
    ...EXTRA_MEMBER_PATTERNS,
  ]);
}

function globManifests(
  repoRoot: string,
  patterns: readonly string[],
): string[] {
  const found = new Set<string>();
  for (const pattern of patterns) {
    const glob = new Bun.Glob(`${pattern}/${ROOT_MANIFEST}`);
    for (const path of glob.scanSync({ cwd: repoRoot })) {
      found.add(path);
    }
  }
  return [...found].sort();
}

// Bun accepts both `"workspaces": [...]` and `"workspaces": { "packages": [...] }`.
function workspacePatterns(root: Manifest): string[] {
  const workspaces = root.workspaces;
  if (Array.isArray(workspaces)) {
    return stringArray(workspaces);
  }
  if (isRecord(workspaces)) {
    return stringArray(workspaces.packages);
  }
  return [];
}

function externalDependencies(
  location: string,
  contents: Manifest,
): DirectDependency[] {
  const found: DirectDependency[] = [];
  for (const field of DEPENDENCY_FIELDS) {
    const declared = contents[field];
    if (!isRecord(declared)) {
      continue;
    }
    for (const [declaredName, value] of Object.entries(declared)) {
      const spec = String(value);
      const { name, range } = resolveAlias(declaredName, spec);
      const isInternal =
        name.startsWith(INTERNAL_SCOPE) || spec.startsWith(WORKSPACE_PROTOCOL);
      if (!isInternal) {
        found.push({ location, field, declaredName, spec, name, range });
      }
    }
  }
  return found;
}

function resolveAlias(
  declaredName: string,
  spec: string,
): { name: string; range: string } {
  if (!spec.startsWith(ALIAS_PROTOCOL)) {
    return { name: declaredName, range: spec };
  }
  const { name, range = "" } = splitVersion(spec.slice(ALIAS_PROTOCOL.length));
  return { name, range };
}

// `@scope/name@^1` -> name and range; the first `@` of a scope is not a
// version separator.
function splitVersion(entry: string): { name: string; range?: string } {
  const versionAt = entry.lastIndexOf("@");
  if (versionAt <= 0) {
    return { name: entry };
  }
  return { name: entry.slice(0, versionAt), range: entry.slice(versionAt + 1) };
}

function readManifest(path: string): Manifest {
  if (!existsSync(path)) {
    return {};
  }
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  return isRecord(parsed) ? parsed : {};
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((entry): entry is string => typeof entry === "string");
}
