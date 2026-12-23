import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { alg, Graph } from "@dagrejs/graphlib";

/**
 * Every field that pins a sibling at publish time. devDependencies count: a
 * dependent packed before its devDependency was bumped records the old pin.
 */
export const DEPENDENCY_FIELDS = [
  "dependencies",
  "peerDependencies",
  "optionalDependencies",
  "devDependencies",
] as const;

export interface WorkspacePackage {
  readonly name: string;
  readonly version: string;
  readonly dir: string;
  /** Sibling packages in the same scope this one depends on, in any field. */
  readonly dependsOn: readonly string[];
}

export class DependencyCycleError extends Error {
  readonly cycle: readonly string[];

  constructor(cycle: readonly string[]) {
    super(
      `packages depend on each other in a cycle, so no publish order exists: ${cycle.join(" -> ")}`,
    );
    this.name = "DependencyCycleError";
    this.cycle = cycle;
  }
}

export function readWorkspacePackages(
  packagesDir: string,
  scope: string,
): WorkspacePackage[] {
  const prefix = `${scope}/`;
  const packages: WorkspacePackage[] = [];
  for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) {
      continue;
    }
    const dir = join(packagesDir, entry.name);
    const manifest = readManifest(join(dir, "package.json"));
    if (manifest === null) {
      continue;
    }
    const { name, version } = manifest;
    if (typeof name !== "string" || !name.startsWith(prefix)) {
      continue;
    }
    if (typeof version !== "string") {
      continue;
    }
    packages.push({
      name,
      version,
      dir,
      dependsOn: scopedDependencies(manifest, prefix),
    });
  }
  return packages;
}

/** Dependencies first; ties broken by name so the order is stable. */
export function publishOrder(
  packages: readonly WorkspacePackage[],
): WorkspacePackage[] {
  const byName = new Map(packages.map((entry) => [entry.name, entry]));
  const graph = dependencyGraph(byName);
  if (!alg.isAcyclic(graph)) {
    throw new DependencyCycleError(cyclePath(graph));
  }
  return alg.topsort(graph).flatMap((name) => byName.get(name) ?? []);
}

function dependencyGraph(byName: ReadonlyMap<string, WorkspacePackage>): Graph {
  const graph = new Graph();
  for (const name of [...byName.keys()].sort()) {
    graph.setNode(name);
  }
  for (const name of graph.nodes()) {
    for (const dependency of byName.get(name)?.dependsOn ?? []) {
      if (byName.has(dependency)) {
        graph.setEdge(dependency, name);
      }
    }
  }
  return graph;
}

function cyclePath(graph: Graph): string[] {
  const members = [...(alg.findCycles(graph)[0] ?? [])].sort();
  const path: string[] = [];
  let current = members[0];
  while (current !== undefined && !path.includes(current)) {
    path.push(current);
    current = (graph.predecessors(current) ?? [])
      .filter((name) => members.includes(name))
      .sort()[0];
  }
  if (current !== undefined) {
    path.push(current);
  }
  return path;
}

function scopedDependencies(
  manifest: Record<string, unknown>,
  prefix: string,
): string[] {
  const names = new Set<string>();
  for (const field of DEPENDENCY_FIELDS) {
    const section = manifest[field];
    if (typeof section !== "object" || section === null) {
      continue;
    }
    for (const name of Object.keys(section)) {
      if (name.startsWith(prefix) && name !== manifest.name) {
        names.add(name);
      }
    }
  }
  return [...names].sort();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readManifest(path: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
