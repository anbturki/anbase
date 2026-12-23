import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type MissingExport, missingExports } from "./exports";
import { diffManifests, type ManifestDiff } from "./manifest";
import type { PackPort } from "./pack";
import type { RegistryPort } from "./registry";

export interface DriftOptions {
  readonly packagesDir: string;
  readonly registry: RegistryPort;
  readonly pack: PackPort;
  /** Restrict the scan to one package, for the pre-publish gate. */
  readonly only?: string;
  /** The npm scope whose packages are checked, without the trailing slash. */
  readonly scope?: string;
}

export const DEFAULT_SCOPE = "@anbase";

export interface DriftedPackage {
  readonly name: string;
  readonly version: string;
  readonly diffs: readonly ManifestDiff[];
}

export interface UnresolvedImports {
  readonly name: string;
  readonly version: string;
  readonly missing: readonly MissingExport[];
}

export interface DriftResult {
  readonly checked: readonly string[];
  readonly unpublished: readonly string[];
  /** Drift a consumer can observe. These fail the check. */
  readonly drifted: readonly DriftedPackage[];
  /** Drift only in fields no consumer installs. Reported, never fatal. */
  readonly inertOnly: readonly DriftedPackage[];
  /**
   * Packages whose built code imports a name its sibling's PUBLISHED build does
   * not export. The manifest pin is satisfied by version number while the
   * symbol is absent, so a consumer's build breaks with the pins looking right.
   */
  readonly unresolved: readonly UnresolvedImports[];
}

export interface CandidatePackage {
  readonly name: string;
  readonly version: string;
  readonly dir: string;
}

export interface ComparablePackage extends CandidatePackage {
  readonly tarball: string;
}

export interface PublishStatus {
  readonly discovered: readonly CandidatePackage[];
  readonly candidates: readonly CandidatePackage[];
  readonly unpublished: readonly CandidatePackage[];
  readonly published: readonly ComparablePackage[];
}

/** Splits the workspace packages by whether the registry has their current version. Packs nothing. */
export async function findUnpublished(
  options: Pick<DriftOptions, "packagesDir" | "registry" | "only" | "scope">,
): Promise<PublishStatus> {
  const discovered = readCandidates(
    options.packagesDir,
    options.scope ?? DEFAULT_SCOPE,
  );
  const candidates =
    options.only === undefined
      ? discovered
      : discovered.filter((candidate) => candidate.name === options.only);
  const unpublished: CandidatePackage[] = [];
  const published: ComparablePackage[] = [];

  for (const candidate of candidates) {
    const versions = await options.registry.versions(candidate.name);
    const entry = versions?.[candidate.version];
    if (entry === undefined) {
      unpublished.push(candidate);
      continue;
    }
    published.push({ ...candidate, tarball: entry.tarball });
  }
  return { discovered, candidates, unpublished, published };
}

export async function checkDrift(options: DriftOptions): Promise<DriftResult> {
  const status = await findUnpublished(options);
  const { discovered, candidates } = status;
  const unpublished = status.unpublished.map(
    (candidate) => `${candidate.name}@${candidate.version}`,
  );
  const comparable = status.published;

  const compared = await mapWithLimit(comparable, async (entry) => {
    const [local, published] = await Promise.all([
      options.pack(entry.dir),
      options.registry.snapshot(entry.tarball),
    ]);
    return {
      name: entry.name,
      version: entry.version,
      diffs: diffManifests(local.manifest, published.manifest),
      siblingImports: local.siblingImports,
      publishedExports: published.exports,
    };
  });

  // Resolve each package's imports against what its siblings actually PUBLISH,
  // not against the workspace - that is the difference a version pin cannot see.
  const publishedExports = new Map<string, ReadonlySet<string>>(
    compared.map((entry) => [entry.name, entry.publishedExports]),
  );
  // With --package the scan holds one entry, so siblings must be fetched
  // explicitly or the gate silently checks nothing at exactly the moment it
  // matters - just before a publish.
  await addMissingSiblings(compared, discovered, publishedExports, options);
  const unresolved = compared
    .map((entry) => ({
      name: entry.name,
      version: entry.version,
      missing: missingExports(
        entry.name,
        entry.siblingImports,
        publishedExports,
      ),
    }))
    .filter((entry) => entry.missing.length > 0)
    .sort((left, right) => left.name.localeCompare(right.name));

  const withDiffs = compared
    .filter((entry) => entry.diffs.length > 0)
    .sort((left, right) => left.name.localeCompare(right.name));

  return {
    checked: candidates.map((candidate) => candidate.name),
    unpublished,
    drifted: withDiffs.filter((entry) =>
      entry.diffs.some((diff) => !diff.inert),
    ),
    inertOnly: withDiffs.filter((entry) =>
      entry.diffs.every((diff) => diff.inert),
    ),
    unresolved,
  };
}

async function addMissingSiblings(
  compared: ReadonlyArray<{
    siblingImports: readonly { dependency: string }[];
  }>,
  discovered: readonly CandidatePackage[],
  publishedExports: Map<string, ReadonlySet<string>>,
  options: DriftOptions,
): Promise<void> {
  const needed = new Set<string>();
  for (const entry of compared) {
    for (const imported of entry.siblingImports) {
      if (!publishedExports.has(imported.dependency)) {
        needed.add(imported.dependency);
      }
    }
  }

  await mapWithLimit([...needed], async (name) => {
    const sibling = discovered.find((candidate) => candidate.name === name);
    if (sibling === undefined) return;
    const versions = await options.registry.versions(name);
    const published = versions?.[sibling.version];
    if (published === undefined) return;
    const snapshot = await options.registry.snapshot(published.tarball);
    publishedExports.set(name, snapshot.exports);
  });
}

// Each item spawns a `bun pm pack`, a tarball download and a `tar` - running
// all 27 at once intermittently fails the shell steps and hammers the
// registry.
const CONCURRENCY = 4;

async function mapWithLimit<T, R>(
  items: readonly T[],
  run: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from(
    { length: Math.min(CONCURRENCY, items.length) },
    async () => {
      while (next < items.length) {
        const index = next++;
        const item = items[index];
        if (item !== undefined) results[index] = await run(item);
      }
    },
  );
  await Promise.all(workers);
  return results;
}

function readCandidates(
  packagesDir: string,
  scope: string,
): CandidatePackage[] {
  const candidates: CandidatePackage[] = [];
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
    if (typeof name !== "string" || !name.startsWith(`${scope}/`)) {
      continue;
    }
    if (typeof version !== "string") {
      continue;
    }
    candidates.push({ name, version, dir });
  }
  return candidates.sort((left, right) => left.name.localeCompare(right.name));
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
