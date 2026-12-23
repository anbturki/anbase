import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  type BuildMetafile,
  bundledModules,
  externalPatterns,
  packageOf,
  RUNTIME_EXTERNALS,
} from "./plain-externals";

describe("externalPatterns", () => {
  test("keeps the runtime's modules and every runtime dependency external, sorted", () => {
    expect(
      externalPatterns({
        dependencies: { zod: "^4.0.0", "@anbase/scaffold": "workspace:*" },
        peerDependencies: { react: "^19.0.0" },
        optionalDependencies: { sharp: "^0.34.0" },
      }),
    ).toEqual([
      "bun",
      "bun:*",
      "cloudflare:*",
      "@anbase/scaffold",
      "@anbase/scaffold/*",
      "react",
      "react/*",
      "sharp",
      "sharp/*",
      "zod",
      "zod/*",
    ]);
  });

  test("leaves devDependencies out, so the bundler inlines them", () => {
    const manifest = {
      dependencies: { picocolors: "^1.1.1" },
      devDependencies: { "@anbase/logger": "workspace:*" },
    };
    expect(externalPatterns(manifest)).toEqual([
      ...RUNTIME_EXTERNALS,
      "picocolors",
      "picocolors/*",
    ]);
  });

  test("lists a package declared in two fields once", () => {
    expect(
      externalPatterns({
        dependencies: { react: "^19.0.0" },
        peerDependencies: { react: "^19.0.0" },
      }),
    ).toEqual([...RUNTIME_EXTERNALS, "react", "react/*"]);
  });

  test("is only the runtime's modules for a package with no runtime dependencies", () => {
    expect(externalPatterns({})).toEqual([...RUNTIME_EXTERNALS]);
  });
});

describe("packageOf", () => {
  test.each([
    ["@anbase/logger/levels", "@anbase/logger"],
    ["zod/v4", "zod"],
    ["picocolors", "picocolors"],
    ["./local", null],
    ["node:fs", null],
    ["fs", null],
    ["fs/promises", null],
    ["bun:test", null],
    ["bun", null],
    ["cloudflare:workers", null],
  ])("%s is %p", (specifier, name) => {
    expect(packageOf(specifier)).toBe(name);
  });
});

// Inputs as the bundler reports them, owned by the package each path names.
const OWNERS: Record<string, string> = {
  "src/index.ts": "@anbase/cli",
  "../logger/dist/levels.js": "@anbase/logger",
  "../logger/dist/chunk-a.js": "@anbase/logger",
  "../logger/dist/index.js": "@anbase/logger",
  "../errors/dist/index.js": "@anbase/errors",
  "node_modules/dev-a/index.js": "dev-a",
};
const ownerOf = (input: string) => OWNERS[input] ?? null;

/** `{ input: [[target, specifier], ...] }` as a metafile. */
function metafile(graph: Record<string, [string, string][]>): BuildMetafile {
  const inputs: BuildMetafile["inputs"] = {};
  for (const [path, list] of Object.entries(graph)) {
    inputs[path] = {
      imports: list.map(([target, original]) => ({ path: target, original })),
    };
  }
  return { inputs };
}

describe("bundledModules", () => {
  const cli = { name: "@anbase/cli" };

  test("the CLI may inline @anbase/logger/levels and its own chunk", () => {
    const graph = metafile({
      "src/index.ts": [["../logger/dist/levels.js", "@anbase/logger/levels"]],
      "../logger/dist/levels.js": [
        ["../logger/dist/chunk-a.js", "./chunk-a.js"],
      ],
      "../logger/dist/chunk-a.js": [],
    });
    expect(bundledModules(cli, graph, ownerOf)).toEqual({
      bundled: ["@anbase/logger"],
      refused: [],
    });
  });

  test("the logger root (pino) is refused even for the CLI: the allowlist is by specifier", () => {
    const graph = metafile({
      "src/index.ts": [["../logger/dist/index.js", "@anbase/logger"]],
      "../logger/dist/index.js": [],
    });
    expect(bundledModules(cli, graph, ownerOf).refused).toEqual([
      "@anbase/logger: ../logger/dist/index.js",
    ]);
  });

  test("another package may not inline @anbase/logger/levels", () => {
    const graph = metafile({
      "src/index.ts": [["../logger/dist/levels.js", "@anbase/logger/levels"]],
      "../logger/dist/levels.js": [],
    });
    const db = { name: "@anbase/db" };
    const dbOwner = (input: string) =>
      input === "src/index.ts" ? db.name : ownerOf(input);
    expect(bundledModules(db, graph, dbOwner).refused).toEqual([
      "@anbase/logger: ../logger/dist/levels.js",
    ]);
  });

  test("an @anbase/* module reached through a devDependency's re-export is refused", () => {
    const graph = metafile({
      "src/index.ts": [["node_modules/dev-a/index.js", "dev-a"]],
      "node_modules/dev-a/index.js": [
        ["../errors/dist/index.js", "@anbase/errors"],
      ],
      "../errors/dist/index.js": [],
    });
    expect(bundledModules(cli, graph, ownerOf)).toEqual({
      bundled: ["@anbase/errors", "dev-a"],
      refused: ["@anbase/errors: ../errors/dist/index.js"],
    });
  });

  test("an allowed module does not carry another package it imports", () => {
    const graph = metafile({
      "src/index.ts": [["../logger/dist/levels.js", "@anbase/logger/levels"]],
      "../logger/dist/levels.js": [
        ["../errors/dist/index.js", "@anbase/errors"],
      ],
      "../errors/dist/index.js": [],
    });
    expect(bundledModules(cli, graph, ownerOf).refused).toEqual([
      "@anbase/errors: ../errors/dist/index.js",
    ]);
  });
});

describe("check-bundled.ts on a real build", () => {
  const repo = join(import.meta.dir, "..", "..");
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "anbase-check-bundled-"));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  function put(path: string, content: string) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }

  function pkg(name: string, source: string) {
    put(
      `node_modules/${name}/package.json`,
      JSON.stringify({ name, type: "module", main: "./index.js" }),
    );
    put(`node_modules/${name}/index.js`, source);
  }

  // Built in a child process: Bun.build inside bun test resolves packages
  // the test process already loaded to their node entry.
  function build(source: string) {
    put("package.json", JSON.stringify({ name: "@anbase/probe" }));
    put("src/index.ts", source);
    const meta = join(dir, "meta.json");
    const bundle = Bun.spawnSync(
      [
        process.execPath,
        "build",
        "src/index.ts",
        "--outdir",
        "out",
        "--target",
        "node",
        "--format",
        "esm",
        ...RUNTIME_EXTERNALS.map((pattern) => `--external=${pattern}`),
        `--metafile=${meta}`,
      ],
      { cwd: dir, stdout: "pipe", stderr: "pipe" },
    );
    expect(bundle.exitCode).toBe(0);
    const check = Bun.spawnSync(
      [process.execPath, join(repo, "scripts/check-bundled.ts"), meta, dir],
      { cwd: dir, stdout: "pipe", stderr: "pipe" },
    );
    return { exitCode: check.exitCode, stderr: check.stderr.toString() };
  }

  test("a transitive @anbase/* import through a devDependency fails the build", () => {
    pkg("@anbase/errors", "export class AppError extends Error {}\n");
    pkg("dev-a", 'export { AppError } from "@anbase/errors";\n');
    const result = build('export { AppError } from "dev-a";\n');
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(
      "@anbase/errors: node_modules/@anbase/errors/index.js",
    );
  });

  test("a dynamic import of an @anbase/* package fails the build", () => {
    pkg("@anbase/errors", "export const x = 1;\n");
    const result = build(
      'export const load = () => import("@anbase/errors");\n',
    );
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("@anbase/errors");
  });

  test("a third-party devDependency is listed and allowed; bun, bun:* and cloudflare:* stay imports", () => {
    pkg("dev-a", "export const a = 1;\n");
    const result = build(
      'import { file } from "bun";\nimport { Database } from "bun:sqlite";\nimport { env } from "cloudflare:workers";\nexport { a } from "dev-a";\nexport const y = [file, Database, env];\n',
    );
    expect(result.exitCode).toBe(0);
    expect(result.stderr).toContain("bundling: dev-a");
  });
});
