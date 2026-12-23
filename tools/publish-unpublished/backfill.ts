import { join, relative, sep } from "node:path";
import type { RegistryPort } from "../publish-drift/registry";
import { readWorkspacePackages } from "./graph";
import { type ReleaseTagPort, releaseTag } from "./release-tag";

export const BACKFILL_STATUS = {
  create: "create",
  exists: "exists",
  notInHistory: "not-in-history",
} as const;
export type BackfillStatus =
  (typeof BACKFILL_STATUS)[keyof typeof BACKFILL_STATUS];

export interface BackfillEntry {
  readonly tag: string;
  readonly status: BackfillStatus;
  /** The first commit on the ref's first-parent line whose manifest has this version. */
  readonly commit?: string;
}

export interface GitHistoryPort {
  /** Commits on the ref's first-parent line that changed the path, oldest first. */
  commitsTouching(ref: string, path: string): Promise<string[]>;
  fileAt(commit: string, path: string): Promise<string | null>;
  /** The commit a ref points at. */
  resolve(ref: string): Promise<string>;
}

export interface BackfillOptions {
  readonly repoRoot: string;
  readonly packagesDir: string;
  readonly scope: string;
  readonly ref: string;
  readonly registry: RegistryPort;
  readonly git: GitHistoryPort;
  readonly tags: ReleaseTagPort;
  /**
   * Considers only the version each package has at the ref, tagged at the ref
   * itself, instead of walking history. Safe to run unattended once the drift
   * check has shown the ref packs to what the registry serves.
   */
  readonly current?: boolean;
}

export async function planBackfill(
  options: BackfillOptions,
): Promise<BackfillEntry[]> {
  const entries: BackfillEntry[] = [];
  const packages = readWorkspacePackages(
    join(options.repoRoot, options.packagesDir),
    options.scope,
  );
  for (const entry of packages.sort((a, b) => a.name.localeCompare(b.name))) {
    const published = Object.keys(
      (await options.registry.versions(entry.name)) ?? {},
    ).sort(Bun.semver.order);
    if (!published.length) {
      continue;
    }
    if (options.current) {
      if (published.includes(entry.version)) {
        const tag = releaseTag(entry);
        const commit = await options.git.resolve(options.ref);
        entries.push(await classify(tag, commit, options.tags));
      }
      continue;
    }
    const manifestPath = relative(
      options.repoRoot,
      join(entry.dir, "package.json"),
    )
      .split(sep)
      .join("/");
    const firstSeen = await firstCommitPerVersion(
      options.git,
      options.ref,
      manifestPath,
      entry.name,
    );
    for (const version of published) {
      const tag = releaseTag({ name: entry.name, version });
      entries.push(await classify(tag, firstSeen.get(version), options.tags));
    }
  }
  return entries;
}

export async function applyBackfill(
  entries: readonly BackfillEntry[],
  tags: ReleaseTagPort,
): Promise<string[]> {
  const created: string[] = [];
  for (const entry of entries) {
    if (entry.status !== BACKFILL_STATUS.create || entry.commit === undefined) {
      continue;
    }
    await tags.create(entry.tag, entry.commit);
    created.push(entry.tag);
  }
  return created;
}

export function createGitHistory(cwd: string): GitHistoryPort {
  return {
    async commitsTouching(ref, path) {
      const output =
        await Bun.$`git log --first-parent --reverse --format=%H ${ref} -- ${path}`
          .cwd(cwd)
          .text();
      return output.split("\n").filter((line) => line !== "");
    },
    async resolve(ref) {
      const output = await Bun.$`git rev-parse --verify ${`${ref}^{commit}`}`
        .cwd(cwd)
        .text();
      return output.trim();
    },
    async fileAt(commit, path) {
      const result = await Bun.$`git show ${`${commit}:${path}`}`
        .cwd(cwd)
        .quiet()
        .nothrow();
      return result.exitCode === 0 ? result.stdout.toString() : null;
    },
  };
}

async function classify(
  tag: string,
  commit: string | undefined,
  tags: ReleaseTagPort,
): Promise<BackfillEntry> {
  if (await tags.exists(tag)) {
    return { tag, status: BACKFILL_STATUS.exists, commit };
  }
  if (commit === undefined) {
    return { tag, status: BACKFILL_STATUS.notInHistory };
  }
  return { tag, status: BACKFILL_STATUS.create, commit };
}

async function firstCommitPerVersion(
  git: GitHistoryPort,
  ref: string,
  manifestPath: string,
  name: string,
): Promise<Map<string, string>> {
  const firstSeen = new Map<string, string>();
  for (const commit of await git.commitsTouching(ref, manifestPath)) {
    const version = versionAt(await git.fileAt(commit, manifestPath), name);
    if (version !== undefined && !firstSeen.has(version)) {
      firstSeen.set(version, commit);
    }
  }
  return firstSeen;
}

function versionAt(content: string | null, name: string): string | undefined {
  if (content === null) {
    return undefined;
  }
  try {
    const manifest: unknown = JSON.parse(content);
    if (typeof manifest !== "object" || manifest === null) {
      return undefined;
    }
    if (!("name" in manifest) || manifest.name !== name) {
      return undefined;
    }
    if (!("version" in manifest) || typeof manifest.version !== "string") {
      return undefined;
    }
    return manifest.version;
  } catch {
    return undefined;
  }
}
