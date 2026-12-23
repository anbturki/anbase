import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { checkDrift, type DriftResult } from "./drift";
import type { SiblingImport } from "./exports";
import { diffManifests } from "./manifest";

const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const DIST_EXPORTS = {
  ".": { types: "./dist/index.d.ts", default: "./dist/index.js" },
};
const SOURCE_EXPORTS = {
  ".": {
    bun: "./src/index.ts",
    types: "./src/index.ts",
    default: "./dist/index.js",
  },
};

interface Scenario {
  readonly onDisk: Record<string, Record<string, unknown>>;
  readonly packed?: Record<string, Record<string, unknown>>;
  /** package name -> version -> the manifest inside that version's tarball. */
  readonly registry: Record<string, Record<string, Record<string, unknown>>>;
  /** package dir -> the `@anbase/*` names its built code imports. */
  readonly imports?: Record<string, readonly SiblingImport[]>;
  /** package name -> the names its published build exports. */
  readonly publishedExports?: Record<string, readonly string[]>;
}

async function run(scenario: Scenario): Promise<DriftResult> {
  const packagesDir = mkdtempSync(join(tmpdir(), "anbase-publish-drift-"));
  created.push(packagesDir);

  const byDir = new Map<string, Record<string, unknown>>();
  for (const [dirName, manifest] of Object.entries(scenario.onDisk)) {
    const dir = join(packagesDir, dirName);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "package.json"), JSON.stringify(manifest), "utf8");
    byDir.set(dir, scenario.packed?.[dirName] ?? manifest);
  }

  const byTarball = new Map<
    string,
    { manifest: Record<string, unknown>; exports: readonly string[] }
  >();
  for (const [name, versions] of Object.entries(scenario.registry)) {
    for (const [version, published] of Object.entries(versions)) {
      byTarball.set(`${name}/-/${version}.tgz`, {
        manifest: published,
        exports: scenario.publishedExports?.[name] ?? [],
      });
    }
  }

  return checkDrift({
    packagesDir,
    registry: {
      versions: async (name) => {
        const versions = scenario.registry[name];
        if (versions === undefined) {
          return null;
        }
        return Object.fromEntries(
          Object.keys(versions).map((version) => [
            version,
            { tarball: `${name}/-/${version}.tgz` },
          ]),
        );
      },
      snapshot: async (url) => {
        const entry = byTarball.get(url);
        return {
          manifest: entry?.manifest ?? {},
          exports: new Set(entry?.exports ?? []),
          siblingImports: [],
        };
      },
    },
    pack: async (dir) => ({
      manifest: byDir.get(dir) ?? {},
      exports: new Set<string>(),
      siblingImports: scenario.imports?.[basename(dir)] ?? [],
    }),
  });
}

function manifest(
  name: string,
  version: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return { name, version, private: true, exports: DIST_EXPORTS, ...extra };
}

describe("checkDrift", () => {
  test("a package whose published manifest matches is not drifted", async () => {
    const result = await run({
      onDisk: { logger: manifest("@anbase/logger", "0.1.3") },
      registry: {
        "@anbase/logger": {
          "0.1.3": {
            name: "@anbase/logger",
            version: "0.1.3",
            exports: DIST_EXPORTS,
          },
        },
      },
    });

    expect(result.drifted).toEqual([]);
    expect(result.unpublished).toEqual([]);
    expect(result.checked).toEqual(["@anbase/logger"]);
  });

  test("a changed exports map is caught - the real 8da686c regression", async () => {
    const result = await run({
      onDisk: { logger: manifest("@anbase/logger", "0.1.3") },
      registry: {
        "@anbase/logger": {
          "0.1.3": {
            name: "@anbase/logger",
            version: "0.1.3",
            exports: SOURCE_EXPORTS,
          },
        },
      },
    });

    expect(result.drifted).toHaveLength(1);
    expect(result.drifted[0]?.name).toBe("@anbase/logger");
    expect(result.drifted[0]?.version).toBe("0.1.3");
    expect(result.drifted[0]?.diffs.map((diff) => diff.key)).toEqual([
      "exports",
    ]);
    expect(result.drifted[0]?.diffs[0]?.published).toContain("./src/index.ts");
  });

  test("a version the registry has never seen is unpublished, not drifted", async () => {
    const result = await run({
      onDisk: { logger: manifest("@anbase/logger", "0.1.4") },
      registry: {
        "@anbase/logger": {
          "0.1.3": {
            name: "@anbase/logger",
            version: "0.1.3",
            exports: SOURCE_EXPORTS,
          },
        },
      },
    });

    expect(result.unpublished).toEqual(["@anbase/logger@0.1.4"]);
    expect(result.drifted).toEqual([]);
  });

  test("a package absent from the registry entirely is unpublished", async () => {
    const result = await run({
      onDisk: { cli: manifest("@anbase/cli", "0.1.0") },
      registry: {},
    });

    expect(result.unpublished).toEqual(["@anbase/cli@0.1.0"]);
    expect(result.drifted).toEqual([]);
  });

  test("the packed manifest is compared, not the on-disk one", async () => {
    const result = await run({
      onDisk: {
        auth: manifest("@anbase/auth", "0.2.3", {
          dependencies: { "@anbase/errors": "workspace:*" },
        }),
      },
      packed: {
        auth: manifest("@anbase/auth", "0.2.3", {
          dependencies: { "@anbase/errors": "0.1.1" },
        }),
      },
      registry: {
        "@anbase/auth": {
          "0.2.3": {
            name: "@anbase/auth",
            version: "0.2.3",
            exports: DIST_EXPORTS,
            dependencies: { "@anbase/errors": "0.1.1" },
          },
        },
      },
    });

    expect(result.drifted).toEqual([]);
  });

  test("a stale packed pin is caught", async () => {
    const result = await run({
      onDisk: { auth: manifest("@anbase/auth", "0.2.3") },
      packed: {
        auth: manifest("@anbase/auth", "0.2.3", {
          dependencies: { "@anbase/errors": "0.1.0" },
        }),
      },
      registry: {
        "@anbase/auth": {
          "0.2.3": {
            name: "@anbase/auth",
            version: "0.2.3",
            exports: DIST_EXPORTS,
            dependencies: { "@anbase/errors": "0.1.1" },
          },
        },
      },
    });

    expect(result.drifted[0]?.diffs.map((diff) => diff.key)).toEqual([
      "dependencies",
    ]);
  });

  // A published package's devDependencies are never installed downstream, so a
  // stale dev-only sibling pin (@anbase/config is one for all 27 packages)
  // must not fail the check - otherwise bumping it reddens every other package
  // for a difference no consumer can observe.
  test("dev-only drift is reported separately and does not count as drifted", async () => {
    const result = await run({
      onDisk: { ui: manifest("@anbase/ui", "0.2.1") },
      packed: {
        ui: manifest("@anbase/ui", "0.2.1", {
          devDependencies: { "@anbase/config": "0.1.1" },
        }),
      },
      registry: {
        "@anbase/ui": {
          "0.2.1": {
            name: "@anbase/ui",
            version: "0.2.1",
            exports: DIST_EXPORTS,
            devDependencies: { "@anbase/config": "0.1.0" },
          },
        },
      },
    });

    expect(result.drifted).toEqual([]);
    expect(result.inertOnly.map((entry) => entry.name)).toEqual(["@anbase/ui"]);
  });

  test("a package with both inert and real drift still counts as drifted", async () => {
    const result = await run({
      onDisk: { elysia: manifest("@anbase/elysia", "0.3.7") },
      packed: {
        elysia: manifest("@anbase/elysia", "0.3.7", {
          devDependencies: { "@anbase/config": "0.1.1" },
          dependencies: { "@anbase/rate-limit": "0.1.2" },
        }),
      },
      registry: {
        "@anbase/elysia": {
          "0.3.7": {
            name: "@anbase/elysia",
            version: "0.3.7",
            exports: DIST_EXPORTS,
            devDependencies: { "@anbase/config": "0.1.0" },
            dependencies: { "@anbase/rate-limit": "0.1.1" },
          },
        },
      },
    });

    expect(result.inertOnly).toEqual([]);
    expect(result.drifted.map((entry) => entry.name)).toEqual([
      "@anbase/elysia",
    ]);
  });

  // The task-20 regression: components@0.1.2 shipped importing a symbol that
  // only existed in an unpublished working tree. Its pin on hooks was
  // satisfied by version number, so nothing in the manifest comparison could
  // see it - the consumer installed cleanly and then failed to build.
  test("an import the published sibling does not export is unresolved", async () => {
    const result = await run({
      onDisk: {
        hooks: manifest("@anbase/hooks", "0.1.1"),
        components: manifest("@anbase/components", "0.1.2", {
          dependencies: { "@anbase/hooks": "0.1.1" },
        }),
      },
      imports: {
        components: [
          { dependency: "@anbase/hooks", name: "useCopyToClipboard" },
          { dependency: "@anbase/hooks", name: "useMediaQuery" },
        ],
      },
      publishedExports: { "@anbase/hooks": ["useMediaQuery"] },
      registry: {
        "@anbase/hooks": {
          "0.1.1": {
            name: "@anbase/hooks",
            version: "0.1.1",
            exports: DIST_EXPORTS,
          },
        },
        "@anbase/components": {
          "0.1.2": {
            name: "@anbase/components",
            version: "0.1.2",
            exports: DIST_EXPORTS,
            dependencies: { "@anbase/hooks": "0.1.1" },
          },
        },
      },
    });

    expect(result.drifted).toEqual([]);
    expect(result.unresolved).toHaveLength(1);
    expect(result.unresolved[0]?.name).toBe("@anbase/components");
    expect(result.unresolved[0]?.missing.map((entry) => entry.name)).toEqual([
      "useCopyToClipboard",
    ]);
  });

  test("imports the published sibling does export are not unresolved", async () => {
    const result = await run({
      onDisk: {
        hooks: manifest("@anbase/hooks", "0.1.1"),
        components: manifest("@anbase/components", "0.1.2"),
      },
      imports: {
        components: [{ dependency: "@anbase/hooks", name: "useMediaQuery" }],
      },
      publishedExports: {
        "@anbase/hooks": ["useMediaQuery", "useCopyToClipboard"],
      },
      registry: {
        "@anbase/hooks": {
          "0.1.1": {
            name: "@anbase/hooks",
            version: "0.1.1",
            exports: DIST_EXPORTS,
          },
        },
        "@anbase/components": {
          "0.1.2": {
            name: "@anbase/components",
            version: "0.1.2",
            exports: DIST_EXPORTS,
          },
        },
      },
    });

    expect(result.unresolved).toEqual([]);
  });

  test("a directory without an @anbase/ manifest is skipped", async () => {
    const result = await run({
      onDisk: {
        site: { name: "site", version: "0.1.0" },
        unnamed: { version: "0.1.0" },
        unversioned: { name: "@anbase/thing" },
      },
      registry: {},
    });

    expect(result.checked).toEqual([]);
  });

  test("results are sorted by package name", async () => {
    const drifting = (name: string) => ({
      [name]: manifest(`@anbase/${name}`, "0.1.0"),
    });
    const publishedAsSource = (name: string) => ({
      [`@anbase/${name}`]: {
        "0.1.0": {
          name: `@anbase/${name}`,
          version: "0.1.0",
          exports: SOURCE_EXPORTS,
        },
      },
    });

    const result = await run({
      onDisk: { ...drifting("mcp"), ...drifting("cache"), ...drifting("db") },
      registry: {
        ...publishedAsSource("mcp"),
        ...publishedAsSource("cache"),
        ...publishedAsSource("db"),
      },
    });

    expect(result.drifted.map((entry) => entry.name)).toEqual([
      "@anbase/cache",
      "@anbase/db",
      "@anbase/mcp",
    ]);
  });
});

describe("diffManifests", () => {
  test("private is local-only and never reads as drift", () => {
    const diffs = diffManifests(
      { name: "@anbase/logger", private: true },
      { name: "@anbase/logger" },
    );

    expect(diffs).toEqual([]);
  });

  // GitHub Packages' packument omits exports/type/types and injects
  // _npmUser/author/bugs/directories/repository. Comparing against it produced
  // eight false diffs per package. The fix is reading the tarball instead, so
  // what is pinned here is that those fields are NOT special-cased away - a
  // packument accidentally reaching diffManifests must look obviously wrong,
  // not quietly clean.
  test("a packument is not silently tolerated in place of a tarball manifest", () => {
    const diffs = diffManifests(
      { name: "@anbase/auth", type: "module", exports: { ".": "./dist/x.js" } },
      { name: "@anbase/auth", _npmUser: { name: "someone" }, bugs: {} },
    );

    expect(diffs.map((diff) => diff.key)).toEqual([
      "_npmUser",
      "bugs",
      "exports",
      "type",
    ]);
  });

  test("a reordered manifest is not drift, but a changed value is", () => {
    const reordered = diffManifests(
      { exports: { ".": { types: "./a.d.ts", default: "./a.js" } } },
      { exports: { ".": { default: "./a.js", types: "./a.d.ts" } } },
    );
    expect(reordered).toEqual([]);

    const changed = diffManifests(
      { exports: { ".": { types: "./a.d.ts", default: "./a.js" } } },
      { exports: { ".": { types: "./src/a.ts", default: "./a.js" } } },
    );
    expect(changed.map((diff) => diff.key)).toEqual(["exports"]);
  });

  test("a key present on only one side is drift", () => {
    expect(diffManifests({ bin: { anbase: "./x.js" } }, {})).toEqual([
      {
        key: "bin",
        local: '{"anbase":"./x.js"}',
        published: "undefined",
        inert: false,
      },
    ]);
    expect(diffManifests({}, { bin: { anbase: "./x.js" } })).toEqual([
      {
        key: "bin",
        local: "undefined",
        published: '{"anbase":"./x.js"}',
        inert: false,
      },
    ]);
  });
});
