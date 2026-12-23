import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { RegistryPort } from "../publish-drift/registry";
import {
  DependencyCycleError,
  publishOrder,
  readWorkspacePackages,
  type WorkspacePackage,
} from "./graph";
import { planPublish, publishPlan } from "./publish";
import { type ReleaseTagPort, releaseTag } from "./release-tag";

const SCOPE = "@anbase";
const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function workspace(manifests: Record<string, Record<string, unknown>>): string {
  const packagesDir = mkdtempSync(join(tmpdir(), "anbase-publish-order-"));
  created.push(packagesDir);
  for (const [dirName, manifest] of Object.entries(manifests)) {
    mkdirSync(join(packagesDir, dirName));
    writeFileSync(
      join(packagesDir, dirName, "package.json"),
      JSON.stringify(manifest),
    );
  }
  return packagesDir;
}

function fakeRegistry(
  published: Record<string, readonly string[]>,
): RegistryPort {
  return {
    async versions(name) {
      const versions = published[name];
      if (versions === undefined) {
        return null;
      }
      return Object.fromEntries(
        versions.map((version) => [
          version,
          { tarball: `${name}-${version}.tgz` },
        ]),
      );
    },
    async snapshot() {
      throw new Error("planning never downloads a tarball");
    },
  };
}

function memoryTags(existing: readonly string[] = []): ReleaseTagPort & {
  readonly created: Array<[string, string]>;
} {
  const tags = new Set(existing);
  const createdTags: Array<[string, string]> = [];
  return {
    created: createdTags,
    async exists(tag) {
      return tags.has(tag);
    },
    async create(tag, commit) {
      tags.add(tag);
      createdTags.push([tag, commit]);
    },
  };
}

const names = (entries: readonly WorkspacePackage[]) =>
  entries.map((entry) => entry.name);

describe("publishOrder", () => {
  test("puts a devDependency before the packages that depend on it", () => {
    const dir = workspace({
      auth: {
        name: "@anbase/auth",
        version: "1.0.0",
        peerDependencies: { "@anbase/errors": "^1.0.0" },
        devDependencies: { "@anbase/config": "workspace:*" },
      },
      errors: {
        name: "@anbase/errors",
        version: "1.0.0",
        devDependencies: { "@anbase/config": "workspace:*" },
      },
      config: { name: "@anbase/config", version: "1.0.0" },
      cli: {
        name: "@anbase/cli",
        version: "1.0.0",
        dependencies: { "@anbase/auth": "workspace:*", zod: "^4.0.0" },
      },
    });

    expect(names(publishOrder(readWorkspacePackages(dir, SCOPE)))).toEqual([
      "@anbase/config",
      "@anbase/errors",
      "@anbase/auth",
      "@anbase/cli",
    ]);
  });

  test("ignores packages outside the scope and dependencies on them", () => {
    const dir = workspace({
      site: { name: "site", version: "1.0.0" },
      ui: {
        name: "@anbase/ui",
        version: "1.0.0",
        dependencies: { "@other/kit": "^1.0.0" },
      },
    });

    expect(names(publishOrder(readWorkspacePackages(dir, SCOPE)))).toEqual([
      "@anbase/ui",
    ]);
  });

  test("refuses a cycle and names it", () => {
    const dir = workspace({
      a: {
        name: "@anbase/a",
        version: "1.0.0",
        dependencies: { "@anbase/b": "workspace:*" },
      },
      b: {
        name: "@anbase/b",
        version: "1.0.0",
        devDependencies: { "@anbase/a": "workspace:*" },
      },
    });

    const order = () => publishOrder(readWorkspacePackages(dir, SCOPE));
    expect(order).toThrow(DependencyCycleError);
    expect(order).toThrow("@anbase/a -> @anbase/b -> @anbase/a");
  });

  test("this repo's packages have an order, with @anbase/config first", () => {
    const order = names(
      publishOrder(readWorkspacePackages(join(repoRoot, "packages"), SCOPE)),
    );

    expect(order[0]).toBe("@anbase/config");
    expect(order.indexOf("@anbase/errors")).toBeLessThan(
      order.indexOf("@anbase/auth"),
    );
    expect(order.indexOf("@anbase/logger")).toBeLessThan(
      order.indexOf("@anbase/cli"),
    );
  });
});

describe("planPublish", () => {
  const manifests = {
    config: { name: "@anbase/config", version: "1.0.1" },
    errors: {
      name: "@anbase/errors",
      version: "2.0.0",
      devDependencies: { "@anbase/config": "workspace:*" },
    },
    auth: {
      name: "@anbase/auth",
      version: "3.0.0",
      dependencies: { "@anbase/errors": "workspace:*" },
    },
  };

  test("lists only versions the registry lacks, dependencies first", async () => {
    const plan = await planPublish({
      packagesDir: workspace(manifests),
      scope: SCOPE,
      registry: fakeRegistry({
        "@anbase/config": ["1.0.0"],
        "@anbase/errors": ["2.0.0"],
      }),
    });

    expect(names(plan)).toEqual(["@anbase/config", "@anbase/auth"]);
  });

  test("is empty when every version is published", async () => {
    const plan = await planPublish({
      packagesDir: workspace(manifests),
      scope: SCOPE,
      registry: fakeRegistry({
        "@anbase/config": ["1.0.1"],
        "@anbase/errors": ["2.0.0"],
        "@anbase/auth": ["3.0.0"],
      }),
    });

    expect(plan).toEqual([]);
  });
});

describe("publishPlan", () => {
  const plan: WorkspacePackage[] = [
    { name: "@anbase/config", version: "1.0.1", dir: "/c", dependsOn: [] },
    { name: "@anbase/errors", version: "2.0.0", dir: "/e", dependsOn: [] },
    { name: "@anbase/auth", version: "3.0.0", dir: "/a", dependsOn: [] },
  ];

  test("publishes in order and tags each at the commit", async () => {
    const order: string[] = [];
    const tags = memoryTags(["@anbase/errors@2.0.0"]);

    const result = await publishPlan(plan, {
      publish: async (entry) => {
        order.push(entry.name);
      },
      tags,
      commit: "abc123",
    });

    expect(order).toEqual(["@anbase/config", "@anbase/errors", "@anbase/auth"]);
    expect(tags.created).toEqual([
      ["@anbase/config@1.0.1", "abc123"],
      ["@anbase/auth@3.0.0", "abc123"],
    ]);
    expect(result.tagged).toEqual([
      "@anbase/config@1.0.1",
      "@anbase/auth@3.0.0",
    ]);
  });

  test("stops at the first failure and keeps the tags already made", async () => {
    const order: string[] = [];
    const tags = memoryTags();

    const run = publishPlan(plan, {
      publish: async (entry) => {
        if (entry.name === "@anbase/errors") {
          throw new Error("registry said no");
        }
        order.push(entry.name);
      },
      tags,
      commit: "abc123",
    });

    await expect(run).rejects.toThrow("registry said no");
    expect(order).toEqual(["@anbase/config"]);
    expect(tags.created).toEqual([["@anbase/config@1.0.1", "abc123"]]);
  });
});

describe("publish-unpublished CLI", () => {
  async function runCli(
    published: (name: string, version: string) => boolean,
    args: readonly string[],
  ) {
    const versions = new Map(
      readWorkspacePackages(join(repoRoot, "packages"), SCOPE).map((entry) => [
        entry.name,
        entry.version,
      ]),
    );
    const server = Bun.serve({
      port: 0,
      fetch(request) {
        const name = decodeURIComponent(new URL(request.url).pathname.slice(1));
        const version = versions.get(name);
        if (version === undefined || !published(name, version)) {
          return new Response("not found", { status: 404 });
        }
        return Response.json({
          versions: { [version]: { dist: { tarball: `${request.url}.tgz` } } },
        });
      },
    });
    try {
      const child = Bun.spawn(
        [
          "bun",
          join(repoRoot, "tools/publish-unpublished/publish-unpublished.ts"),
          `--registry=${server.url}`,
          ...args,
        ],
        { stdout: "pipe", stderr: "pipe" },
      );
      const [stdout, stderr, exitCode] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
      ]);
      return { stdout, stderr, exitCode };
    } finally {
      server.stop(true);
    }
  }

  test("exits 0 with nothing to do when every version is published", async () => {
    const result = await runCli(() => true, []);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("every package is already on");
  });

  test("--dry-run prints the order and publishes nothing", async () => {
    const result = await runCli(
      (name) => name !== "@anbase/config" && name !== "@anbase/errors",
      ["--dry-run"],
    );

    const packages = readWorkspacePackages(join(repoRoot, "packages"), SCOPE);
    const expected = ["@anbase/config", "@anbase/errors"].map((name) => {
      const entry = packages.find((candidate) => candidate.name === name);
      return entry === undefined ? name : releaseTag(entry);
    });

    expect(result.exitCode).toBe(0);
    expect(result.stdout.trim().split("\n")).toEqual(expected);
  });

  test("refuses an unknown flag", async () => {
    const result = await runCli(() => true, ["--force"]);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("unknown argument --force");
  });
});
