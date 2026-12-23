import { join } from "node:path";
import type { PackageSnapshot } from "./snapshot";
import { snapshotOf } from "./snapshot";
import { withTempDir } from "./tarball";

/** The registry every publish tool targets when none is named. */
export const DEFAULT_REGISTRY_URL = "https://registry.npmjs.org";

export interface PublishedVersion {
  readonly tarball: string;
}

export interface RegistryPort {
  versions(
    packageName: string,
  ): Promise<Record<string, PublishedVersion> | null>;
  snapshot(tarballUrl: string): Promise<PackageSnapshot>;
}

export interface HttpRegistryOptions {
  readonly url: string;
  readonly token?: string;
}

// The packument is a registry-rendered view, not the artifact: registries
// add and drop manifest fields in it. The tarball is what the consumer installs, so that is what we read.
export function createHttpRegistry(options: HttpRegistryOptions): RegistryPort {
  const base = options.url.endsWith("/") ? options.url : `${options.url}/`;
  const headers: Record<string, string> = { accept: "application/json" };
  if (options.token !== undefined && options.token !== "") {
    headers.authorization = `Bearer ${options.token}`;
  }

  return {
    async versions(packageName) {
      const response = await fetch(
        new URL(encodeURIComponent(packageName), base),
        { headers },
      );
      if (response.status === 404) {
        return null;
      }
      if (!response.ok) {
        throw new Error(
          `registry ${base} returned ${response.status} for ${packageName}`,
        );
      }
      return readVersions(await response.json());
    },

    async snapshot(tarballUrl) {
      const response = await fetch(tarballUrl, { headers });
      if (!response.ok) {
        throw new Error(
          `registry ${base} returned ${response.status} for ${tarballUrl}`,
        );
      }
      const bytes = await response.arrayBuffer();

      return withTempDir(async (dir) => {
        const tarball = join(dir, "published.tgz");
        await Bun.write(tarball, bytes);
        return snapshotOf(tarball, dir);
      });
    },
  };
}

function readVersions(body: unknown): Record<string, PublishedVersion> | null {
  if (typeof body !== "object" || body === null || !("versions" in body)) {
    return null;
  }
  const { versions } = body;
  if (typeof versions !== "object" || versions === null) {
    return null;
  }

  const published: Record<string, PublishedVersion> = {};
  for (const [version, entry] of Object.entries(versions)) {
    const tarball = tarballUrl(entry);
    if (tarball !== undefined) {
      published[version] = { tarball };
    }
  }
  return published;
}

function tarballUrl(entry: unknown): string | undefined {
  if (typeof entry !== "object" || entry === null || !("dist" in entry)) {
    return undefined;
  }
  const { dist } = entry;
  if (typeof dist !== "object" || dist === null || !("tarball" in dist)) {
    return undefined;
  }
  return typeof dist.tarball === "string" ? dist.tarball : undefined;
}
