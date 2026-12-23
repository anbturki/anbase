import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { BASE_DIR, readBase, writeBase } from "../src/base";
import { createCtx, SeedConflictError } from "../src/ctx";
import { PathOutsideProjectError } from "../src/files";
import { createLogger } from "../src/log";
import {
  filesOfKind,
  MANIFEST_PATH,
  type Manifest,
  ManifestShapeError,
  readManifest,
  recordFile,
} from "../src/manifest";
import { createGitMerger } from "../src/merge";
import type { Module } from "../src/module";
import { ModuleRevertError, revert, run } from "../src/runner";
import {
  applyUpgrade,
  planUpgrade,
  UPGRADE_STATUS,
  type UpgradePlan,
} from "../src/upgrade";

const BARREL = "src/routes/index.ts";
const SEED = "src/routes/app.ts";
const SEED_CONTENT = "export const appRoutes = {};\n";
const quiet = createLogger({ quiet: true });

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-seeded-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function routesModule(seeds: boolean): Module {
  return {
    id: "routes",
    name: "routes",
    description: "",
    category: "backend",
    version: "0.1.0",
    async apply(ctx) {
      const barrel = seeds
        ? `import { appRoutes } from "./app";\nexport const routes = [appRoutes];\n`
        : "export const routes = [];\n";
      if (!(await ctx.exists(BARREL))) await ctx.write(BARREL, barrel);
      if (seeds) await ctx.seed(SEED, SEED_CONTENT);
    },
    async revert(ctx) {
      await ctx.deleteDir("src");
    },
  };
}

async function newCtx() {
  return await createCtx({
    cwd: dir,
    scope: "@t",
    appName: "t",
    preset: "api",
    log: quiet,
  });
}

async function manifest(): Promise<Manifest> {
  const loaded = await readManifest(dir);
  if (!loaded) throw new Error("no manifest");
  return loaded;
}

function local(path: string): string {
  return readFileSync(join(dir, path), "utf8");
}

async function plan(mod: Module, only?: string[]) {
  return await planUpgrade({
    cwd: dir,
    manifest: await manifest(),
    modules: [mod],
    merger: createGitMerger(),
    only,
  });
}

describe("ctx.seed", () => {
  test("writes an absent file once, records it as seeded and stores no base", async () => {
    await run(await newCtx(), [routesModule(true)]);
    expect(local(SEED)).toBe(SEED_CONTENT);
    expect((await manifest()).files[SEED]).toEqual({
      module: "routes",
      kind: "seeded",
    });
    expect(await readBase(dir, SEED)).toBeNull();
    expect(await readBase(dir, BARREL)).not.toBeNull();
  });

  test("keeps an existing file as it is and records it as seeded", async () => {
    mkdirSync(join(dir, "src/routes"), { recursive: true });
    writeFileSync(join(dir, SEED), "mine\n");
    await run(await newCtx(), [routesModule(true)]);
    expect(local(SEED)).toBe("mine\n");
    expect(filesOfKind(await manifest(), "seeded")).toEqual([SEED]);
    expect((await manifest()).files[SEED]?.adopted).toBe(true);
  });

  test("a file anbase seeded is not adopted when the module applies again", async () => {
    const ctx = await newCtx();
    await run(ctx, [routesModule(true)]);
    await run(ctx, [routesModule(true)], { forceIds: new Set(["routes"]) });
    expect((await manifest()).files[SEED]?.adopted).toBeUndefined();
  });

  test("refuses to seed a path a module records as generated", async () => {
    const ctx = await newCtx();
    recordFile(ctx.manifest, SEED, "other", "owned");
    await expect(ctx.seed(SEED, SEED_CONTENT)).rejects.toBeInstanceOf(
      SeedConflictError,
    );
    expect(existsSync(join(dir, SEED))).toBe(false);
  });

  test("a seeded path never reads as owned again", async () => {
    const ctx = await newCtx();
    recordFile(ctx.manifest, SEED, "routes", "seeded");
    recordFile(ctx.manifest, SEED, "routes", "owned");
    recordFile(ctx.manifest, SEED, "routes", "patched");
    expect(ctx.manifest.files[SEED]?.kind).toBe("seeded");
  });
});

describe("upgrade and seeded files", () => {
  test("a file the project already had at a newly seeded path is adopted, not claimed", async () => {
    await run(await newCtx(), [routesModule(false)]);
    writeFileSync(join(dir, SEED), "mine\n");
    const result = await plan(routesModule(true));
    expect(result.seeded.map((f) => [f.status, f.adopted])).toEqual([
      ["present", true],
    ]);

    await applyUpgrade({ cwd: dir, manifest: await manifest(), plan: result });
    expect(local(SEED)).toBe("mine\n");
    expect((await manifest()).files[SEED]).toEqual({
      module: "routes",
      kind: "seeded",
      adopted: true,
    });
  });

  test("an existing project gains the seeded file and the barrel's import", async () => {
    await run(await newCtx(), [routesModule(false)]);
    const result = await plan(routesModule(true));
    expect(result.seeded).toEqual([
      {
        path: SEED,
        module: "routes",
        status: "new",
        write: SEED_CONTENT,
        adopted: false,
      },
    ]);
    expect(result.files.find((f) => f.path === BARREL)?.status).toBe(
      "fast-forward",
    );

    await applyUpgrade({ cwd: dir, manifest: await manifest(), plan: result });
    expect(local(SEED)).toBe(SEED_CONTENT);
    expect(local(BARREL)).toContain('from "./app"');
    expect((await manifest()).files[SEED]?.kind).toBe("seeded");
    expect(existsSync(join(dir, BASE_DIR, SEED))).toBe(false);
  });

  test("an edited seeded file is present and never written", async () => {
    await run(await newCtx(), [routesModule(true)]);
    writeFileSync(join(dir, SEED), "export const appRoutes = { mine: 1 };\n");
    const result = await plan(routesModule(true));
    expect(result.seeded.map((f) => f.status)).toEqual(["present"]);
    expect(result.files.map((f) => f.path)).toEqual([BARREL]);
    await applyUpgrade({ cwd: dir, manifest: await manifest(), plan: result });
    expect(local(SEED)).toBe("export const appRoutes = { mine: 1 };\n");
  });

  test("a seeded file the project deleted stays deleted", async () => {
    await run(await newCtx(), [routesModule(true)]);
    rmSync(join(dir, SEED));
    const result = await plan(routesModule(true));
    expect(result.seeded.map((f) => f.status)).toEqual(["missing"]);
    await applyUpgrade({ cwd: dir, manifest: await manifest(), plan: result });
    expect(existsSync(join(dir, SEED))).toBe(false);
  });

  test("a module filter limits seeded files like owned ones", async () => {
    await run(await newCtx(), [routesModule(false)]);
    expect((await plan(routesModule(true), ["other"])).seeded).toEqual([]);
  });
});

describe("remove and seeded files", () => {
  test("revert keeps seeded files by default, untracked", async () => {
    const ctx = await newCtx();
    await run(ctx, [routesModule(true)]);
    writeFileSync(join(dir, SEED), "project code\n");
    await revert(ctx, routesModule(true));
    expect(local(SEED)).toBe("project code\n");
    expect(existsSync(join(dir, BARREL))).toBe(false);
    expect((await manifest()).files[SEED]).toBeUndefined();
  });

  test("revert deletes seeded files when asked", async () => {
    const ctx = await newCtx();
    await run(ctx, [routesModule(true)]);
    await revert(ctx, routesModule(true), { seeded: "delete" });
    expect(existsSync(join(dir, SEED))).toBe(false);
  });

  test("delete never removes a file the project had before anbase seeded it", async () => {
    mkdirSync(join(dir, "src/routes"), { recursive: true });
    writeFileSync(join(dir, SEED), "mine\n");
    const ctx = await newCtx();
    await run(ctx, [routesModule(true)]);
    await revert(ctx, routesModule(true), { seeded: "delete" });
    expect(local(SEED)).toBe("mine\n");
    expect(existsSync(join(dir, BARREL))).toBe(false);
  });

  test("a revert that fails after deleting the tree puts the seeded files back", async () => {
    const failing: Module = {
      ...routesModule(true),
      async revert(ctx) {
        await ctx.deleteDir("src");
        throw new Error("revert broke halfway");
      },
    };
    const ctx = await newCtx();
    await run(ctx, [failing]);
    writeFileSync(join(dir, SEED), "project code\n");

    await expect(revert(ctx, failing)).rejects.toBeInstanceOf(
      ModuleRevertError,
    );
    expect(local(SEED)).toBe("project code\n");
    expect((await manifest()).files[SEED]?.kind).toBe("seeded");
  });
});

describe("paths outside the project", () => {
  test("a manifest recording a file outside the project is refused", async () => {
    mkdirSync(join(dir, ".anbase"), { recursive: true });
    const recording = (path: string) =>
      writeFileSync(
        join(dir, MANIFEST_PATH),
        JSON.stringify({
          version: 2,
          scope: "@t",
          appName: "t",
          preset: "api",
          createdAt: "2026-09-24T00:00:00.000Z",
          modules: {},
          files: { [path]: { module: "routes", kind: "seeded" } },
        }),
      );
    recording(SEED);
    expect(Object.keys((await manifest()).files)).toEqual([SEED]);
    for (const path of ["../../x", "/etc/passwd", "a/../../x"]) {
      recording(path);
      await expect(readManifest(dir)).rejects.toBeInstanceOf(
        ManifestShapeError,
      );
    }
  });

  test("ctx refuses to delete outside the project", async () => {
    const ctx = await newCtx();
    await expect(ctx.deleteFile("../x")).rejects.toBeInstanceOf(
      PathOutsideProjectError,
    );
    await expect(ctx.deleteDir("/tmp")).rejects.toBeInstanceOf(
      PathOutsideProjectError,
    );
  });
});

describe("writes outside the project", () => {
  let outside: string;

  beforeEach(() => {
    outside = mkdtempSync(join(tmpdir(), "anbase-outside-"));
  });

  afterEach(() => {
    rmSync(outside, { recursive: true, force: true });
  });

  test("ctx.write, seed and addImport refuse a path that leaves the project and record nothing", async () => {
    const ctx = await newCtx();
    const escaped = `../${basename(outside)}/escaped.ts`;
    const escapes = [
      () => ctx.write(escaped, "x"),
      () => ctx.write(`a/../${escaped}`, "x", { overwrite: true }),
      () => ctx.seed(escaped, "x"),
      () => ctx.addImport(escaped, { from: "x", named: ["y"] }),
    ];
    for (const attempt of escapes) {
      await expect(attempt()).rejects.toBeInstanceOf(PathOutsideProjectError);
    }
    expect(existsSync(join(outside, "escaped.ts"))).toBe(false);
    expect(ctx.ledger.take()).toEqual([]);
  });

  test("a symlink leading out of the project is refused; one inside is followed", async () => {
    symlinkSync(outside, join(dir, "out"));
    mkdirSync(join(dir, "real"));
    symlinkSync(join(dir, "real"), join(dir, "in"));
    const ctx = await newCtx();

    await expect(ctx.write("out/x.ts", "x")).rejects.toBeInstanceOf(
      PathOutsideProjectError,
    );
    expect(existsSync(join(outside, "x.ts"))).toBe(false);

    await ctx.write("in/x.ts", "x");
    expect(readFileSync(join(dir, "real", "x.ts"), "utf8")).toBe("x");
  });

  test("a project directory not created yet can be written into", async () => {
    const ctx = await createCtx({
      cwd: join(dir, "new-app"),
      scope: "@t",
      appName: "t",
      preset: "api",
      log: quiet,
    });
    await ctx.write("src/x.ts", "x");
    expect(readFileSync(join(dir, "new-app", "src", "x.ts"), "utf8")).toBe("x");
  });

  test("a stored base outside .anbase/base is refused", async () => {
    await expect(writeBase(dir, "../../escaped", "x")).rejects.toBeInstanceOf(
      PathOutsideProjectError,
    );
  });

  test("applyUpgrade refuses a plan naming a path outside the project before writing anything", async () => {
    const ctx = await newCtx();
    await ctx.saveManifest();
    const plan = {
      files: [
        {
          path: "inside.ts",
          module: "m",
          status: UPGRADE_STATUS.new,
          write: "x",
          conflicts: 0,
          adopted: false,
        },
        {
          path: `../${basename(outside)}/escaped.ts`,
          module: "m",
          status: UPGRADE_STATUS.new,
          write: "x",
          conflicts: 0,
          adopted: false,
        },
      ],
      patched: [],
      unrendered: [],
      seeded: [],
      dropped: [],
      droppedOutsideFilter: [],
      keepNoops: [],
      installs: [],
      bumps: [],
      versions: {},
      pinned: [],
      unmatchedAdopt: [],
      unmatchedResolutions: [],
      rendered: {},
      scope: "@t",
      answers: {},
      staleScope: [],
      hooks: [],
      warnings: [],
    } satisfies UpgradePlan;
    await expect(
      applyUpgrade({ cwd: dir, manifest: await manifest(), plan }),
    ).rejects.toBeInstanceOf(PathOutsideProjectError);
    expect(existsSync(join(dir, "inside.ts"))).toBe(false);
    expect(existsSync(join(outside, "escaped.ts"))).toBe(false);
  });
});

describe("module runs and patched bases", () => {
  test("a module touching a patched file keeps the base upgrade stored", async () => {
    const envModule: Module = {
      id: "env",
      name: "env",
      description: "",
      category: "backend",
      version: "0.1.0",
      async apply(ctx) {
        await ctx.addEnv({ PORT: { description: "port", value: "1" } });
      },
    };
    await run(await newCtx(), [envModule]);
    await writeBase(dir, ".env.example", "PORT=1\n");

    const extra: Module = {
      ...envModule,
      id: "extra",
      async apply(ctx) {
        await ctx.addEnv({ HOST: { description: "host", value: "h" } });
      },
    };
    await run(await newCtx(), [extra]);
    expect(await readBase(dir, ".env.example")).toBe("PORT=1\n");
  });
});
