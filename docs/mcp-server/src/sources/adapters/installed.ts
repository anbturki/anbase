import { existsSync, readdirSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import type { Logger } from "@anbase/logger";
import { type DocPage, readPage } from "../../docs-store";
import { PACKAGE_DOCS_DIR, PACKAGE_DOCS_FILES } from "../../package-docs";
import {
  type DocsLoad,
  type DocsProvider,
  type DocsSourceAdapter,
  INSTALLED_SOURCE,
  type InstalledPackage,
} from "../docs-source-port";
import { fileStamp, isDirectory, readJsonObject } from "../files";

export interface InstalledSourceConfig {
  /** The directory whose imports the docs should match: a project root or a workspace member. */
  projectDir: string;
  /** The package scope to read, e.g. `@anbase`. */
  scope: string;
  /** A larger `index.md` is skipped, with a log line. */
  maxDocBytes: number;
  logger: Logger;
}

const NODE_MODULES = "node_modules";
const MANIFEST = "package.json";
const PARENT_SEGMENT = "..";

interface Candidate {
  id: string;
  dir: string;
  version: string;
  /** Found walking up from the project, not only in a workspace member. */
  nearest: boolean;
}

function walkUp(start: string): string[] {
  const dirs: string[] = [];
  let current = start;
  while (true) {
    dirs.push(current);
    const parent = dirname(current);
    if (parent === current) return dirs;
    current = parent;
  }
}

// npm and Bun take an array; Yarn also takes `{ packages: [...] }`.
function workspaceList(field: unknown): unknown {
  if (Array.isArray(field)) return field;
  if (typeof field === "object" && field !== null && "packages" in field) {
    return field.packages;
  }
  return undefined;
}

function staysInside(pattern: string): boolean {
  const leavesRoot = pattern.split("/").includes(PARENT_SEGMENT);
  return !isAbsolute(pattern) && !leavesRoot && !pattern.startsWith("!");
}

function workspacePatterns(manifest: Record<string, unknown>): string[] {
  const list = workspaceList(manifest.workspaces);
  if (!Array.isArray(list)) return [];
  return list.filter(
    (pattern): pattern is string =>
      typeof pattern === "string" && staysInside(pattern),
  );
}

async function scanMembers(projectDir: string): Promise<string[]> {
  const manifest = await readJsonObject(join(projectDir, MANIFEST));
  if (manifest === undefined) return [];
  const members = new Set<string>();
  for (const pattern of workspacePatterns(manifest)) {
    const glob = new Bun.Glob(`${pattern}/${MANIFEST}`);
    for await (const path of glob.scan({ cwd: projectDir, absolute: true })) {
      if (!path.includes(`/${NODE_MODULES}/`)) members.add(dirname(path));
    }
  }
  return [...members];
}

/** Workspace members of `projectDir`, rescanned only when its `package.json` changes. */
function memberCache(projectDir: string): () => Promise<string[]> {
  let cached: { stamp: string; members: string[] } | undefined;
  return async () => {
    const manifest = join(projectDir, MANIFEST);
    const stamp = existsSync(manifest) ? fileStamp(manifest) : "";
    if (cached?.stamp !== stamp) {
      cached = { stamp, members: await scanMembers(projectDir) };
    }
    return cached.members;
  };
}

async function candidatesIn(
  baseDir: string,
  scope: string,
  nearest: boolean,
): Promise<Candidate[]> {
  const scopeDir = join(baseDir, NODE_MODULES, scope);
  if (!isDirectory(scopeDir)) return [];
  const found: Candidate[] = [];
  for (const id of readdirSync(scopeDir)) {
    if (id.startsWith(".")) continue;
    const dir = join(scopeDir, id);
    const manifest = await readJsonObject(join(dir, MANIFEST));
    const isPackage = manifest?.name === `${scope}/${id}`;
    const version = manifest?.version;
    if (isPackage && typeof version === "string") {
      found.push({ id, dir, version, nearest });
    }
  }
  return found;
}

function newestFirst(a: Candidate, b: Candidate): number {
  try {
    return Bun.semver.order(b.version, a.version);
  } catch {
    return b.version.localeCompare(a.version);
  }
}

function pickPrimary(candidates: readonly Candidate[]): Candidate | undefined {
  const nearest = candidates.find((candidate) => candidate.nearest);
  if (nearest !== undefined) return nearest;
  return [...candidates].sort(newestFirst)[0];
}

function groupById(candidates: readonly Candidate[]): Map<string, Candidate[]> {
  const byId = new Map<string, Candidate[]>();
  for (const candidate of candidates) {
    byId.set(candidate.id, [...(byId.get(candidate.id) ?? []), candidate]);
  }
  return byId;
}

function docsPath(dir: string): string {
  return join(dir, PACKAGE_DOCS_DIR, PACKAGE_DOCS_FILES.index);
}

/** Docs shipped in the `dist/docs` of the project's installed packages. */
export function createInstalledProvider(
  config: InstalledSourceConfig,
): DocsProvider {
  const members = memberCache(config.projectDir);

  /**
   * Node's resolution order: the nearest `node_modules` up from `projectDir`
   * wins (nodejs.org/api/modules.html, "Loading from node_modules folders").
   * A package found only in workspace members of a root `projectDir` is
   * served at its highest version, the others listed.
   */
  async function candidates(): Promise<Candidate[]> {
    const found: Candidate[] = [];
    for (const dir of walkUp(config.projectDir)) {
      found.push(...(await candidatesIn(dir, config.scope, true)));
    }
    for (const dir of await members()) {
      found.push(...(await candidatesIn(dir, config.scope, false)));
    }
    return found;
  }

  async function readInstalledPage(
    primary: Candidate,
    otherVersions: string[],
  ): Promise<DocPage | undefined> {
    const file = Bun.file(docsPath(primary.dir));
    if (file.size > config.maxDocBytes) {
      config.logger.warn(
        { id: primary.id, dir: primary.dir, bytes: file.size },
        "installed docs are larger than maxDocBytes; skipped",
      );
      return undefined;
    }
    try {
      return {
        id: primary.id,
        area: "",
        ...readPage(await file.text(), primary.id),
        version: primary.version,
        source: INSTALLED_SOURCE,
        otherVersions: otherVersions.length ? otherVersions : undefined,
      };
    } catch (error) {
      config.logger.warn(
        { err: error, id: primary.id, dir: primary.dir },
        "installed docs could not be read; skipped",
      );
      return undefined;
    }
  }

  return {
    kind: INSTALLED_SOURCE,
    async fingerprint() {
      const stamps = (await candidates()).flatMap((candidate) => {
        const files = [join(candidate.dir, MANIFEST), docsPath(candidate.dir)];
        return files.filter((path) => existsSync(path)).map(fileStamp);
      });
      return stamps.sort().join("\n");
    },
    async load(): Promise<DocsLoad> {
      const pages: DocPage[] = [];
      const installed: InstalledPackage[] = [];
      for (const [id, group] of groupById(await candidates())) {
        const primary = pickPrimary(group);
        if (primary === undefined) continue;
        const otherVersions = [
          ...new Set(group.map((candidate) => candidate.version)),
        ].filter((version) => version !== primary.version);
        const page = existsSync(docsPath(primary.dir))
          ? await readInstalledPage(primary, otherVersions)
          : undefined;
        if (page !== undefined) pages.push(page);
        installed.push({
          id,
          version: primary.version,
          hasDocs: page !== undefined,
        });
      }
      return { pages, installed };
    },
  };
}

export const installedSource: DocsSourceAdapter = {
  description: "the docs shipped in the project's node_modules",
  resolve({ scope, maxDocBytes, logger }) {
    return {
      kind: INSTALLED_SOURCE,
      create: (projectDir) =>
        createInstalledProvider({ projectDir, scope, maxDocBytes, logger }),
    };
  },
};
