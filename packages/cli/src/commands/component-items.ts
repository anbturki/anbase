import {
  type Ctx,
  DEPENDENCY_FIELDS,
  type Manifest,
  specName,
} from "@anbase/scaffold";
import type { RegistrySource, RegistrySourceItem } from "../registry/source";

export async function availableComponents(
  source: RegistrySource,
): Promise<string> {
  const index = await source.index();
  return index.map((entry) => entry.id).join(", ");
}

/** The first CLI module an item needs that the manifest does not record. */
export function missingModule(
  manifest: Manifest,
  items: readonly RegistrySourceItem[],
): string | undefined {
  for (const item of items) {
    for (const moduleId of item.requiresModules ?? []) {
      if (!manifest.modules[moduleId]) return moduleId;
    }
  }
  return undefined;
}

export interface ResolvedItems {
  readonly requested: readonly RegistrySourceItem[];
  readonly unknown: readonly string[];
}

/** Looks every name up once; duplicates collapse, unknown names are returned, not thrown. */
export async function resolveRequested(
  source: RegistrySource,
  names: readonly string[],
): Promise<ResolvedItems> {
  const requested: RegistrySourceItem[] = [];
  const unknown: string[] = [];
  for (const name of new Set(names)) {
    const item = await source.item(name);
    if (item) requested.push(item);
    else unknown.push(name);
  }
  return { requested, unknown };
}

/**
 * Depth-first resolution of `requires` across every requested item, deepest
 * first. A requested item is never its own or another's prerequisite: it is
 * written as requested, so `--force` applies to it.
 */
export async function collectPrerequisites(
  source: RegistrySource,
  requested: readonly RegistrySourceItem[],
): Promise<RegistrySourceItem[]> {
  const seen = new Set(requested.map((item) => item.id));
  const collected: RegistrySourceItem[] = [];
  const visit = async (ids: readonly string[]): Promise<void> => {
    for (const id of ids) {
      if (seen.has(id)) continue;
      seen.add(id);
      const item = await source.item(id);
      if (!item) continue;
      await visit(item.requires ?? []);
      collected.push(item);
    }
  };
  for (const item of requested) await visit(item.requires ?? []);
  return collected;
}

/** Targets more than one requested item writes, which would overwrite each other. */
export function sharedTargets(items: readonly RegistrySourceItem[]): string[] {
  const seen = new Set<string>();
  const shared = new Set<string>();
  for (const item of items) {
    for (const file of item.files) {
      if (seen.has(file.target)) shared.add(file.target);
      seen.add(file.target);
    }
  }
  return [...shared];
}

export function itemPath(targetDir: string, target: string): string {
  return `${targetDir}/${target}`;
}

export async function existingPaths(
  ctx: Ctx,
  targetDir: string,
  items: readonly RegistrySourceItem[],
): Promise<string[]> {
  const found: string[] = [];
  for (const item of items) {
    for (const file of item.files) {
      const path = itemPath(targetDir, file.target);
      if (await ctx.exists(path)) found.push(path);
    }
  }
  return found;
}

/** A prerequisite with every file present is left alone, never rewritten over edits. */
export async function missingPrerequisites(
  ctx: Ctx,
  targetDir: string,
  prerequisites: readonly RegistrySourceItem[],
): Promise<RegistrySourceItem[]> {
  const missing: RegistrySourceItem[] = [];
  for (const prereq of prerequisites) {
    const files = [];
    for (const file of prereq.files) {
      if (!(await ctx.exists(itemPath(targetDir, file.target)))) {
        files.push(file);
      }
    }
    if (files.length) missing.push({ ...prereq, files });
  }
  return missing;
}

export function uniqueDependencies(
  items: readonly RegistrySourceItem[],
): string[] {
  return [...new Set(items.flatMap((item) => item.dependencies))];
}

/** Replaces each table spec whose package an override names with the override. */
export function withOverrides(
  dependencies: readonly string[],
  overrides: readonly string[],
): string[] {
  const byName = new Map(overrides.map((entry) => [specName(entry), entry]));
  return dependencies.map((entry) => byName.get(specName(entry)) ?? entry);
}

export type DeclaredPackages =
  | { readonly names: ReadonlySet<string> }
  | { readonly problem: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Package names the write root's package.json already declares, in any dependency field. */
export async function declaredPackages(
  ctx: Ctx,
  targetDir: string,
): Promise<DeclaredPackages> {
  const manifestPath = `${targetDir}/package.json`;
  if (!(await ctx.exists(manifestPath))) return { names: new Set() };
  let pkg: unknown;
  try {
    pkg = JSON.parse(await ctx.read(manifestPath));
  } catch {
    return { problem: `${manifestPath} is not valid JSON` };
  }
  if (!isRecord(pkg))
    return { problem: `${manifestPath} is not a JSON object` };
  const names = new Set<string>();
  for (const field of DEPENDENCY_FIELDS) {
    const declared = pkg[field];
    if (declared === undefined) continue;
    if (!isRecord(declared)) {
      return { problem: `${manifestPath} "${field}" is not an object` };
    }
    for (const name of Object.keys(declared)) names.add(name);
  }
  return { names };
}
