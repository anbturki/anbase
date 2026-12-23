import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BASE_DIR } from "../src/base";
import { createCtx } from "../src/ctx";
import { createLogger } from "../src/log";
import { MANIFEST_PATH, readManifest } from "../src/manifest";
import type { Module } from "../src/module";
import {
  OWNERSHIP_MODE,
  type OwnershipMode,
  ownershipPolicyOf,
} from "../src/ownership";
import { revert, run } from "../src/runner";

const quiet = createLogger({ quiet: true });
const BARREL = "src/routes/index.ts";
const SEED = "src/routes/app.ts";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-ownership-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const routes: Module = {
  id: "routes",
  name: "routes",
  description: "",
  category: "backend",
  version: "0.1.0",
  async apply(ctx) {
    await ctx.write(BARREL, 'export * from "./app";\n', { overwrite: true });
    await ctx.seed(SEED, "export const appRoutes = [];\n");
    await ctx.addScript(".", "dev", "bun src/routes/index.ts");
  },
  async revert(ctx) {
    await ctx.deleteDir("src");
  },
};

async function ctxFor(ownership?: OwnershipMode) {
  writeFileSync(join(dir, "package.json"), '{ "name": "app" }\n');
  return await createCtx({
    cwd: dir,
    scope: "@app",
    appName: "app",
    preset: "empty",
    log: quiet,
    ownership,
  });
}

describe("create-once ownership", () => {
  test("a run records modules and answers, but no file kinds and no base", async () => {
    const ctx = await ctxFor(OWNERSHIP_MODE.createOnce);
    await run(ctx, [routes], { answers: { routes: { port: 1 } } });

    expect(existsSync(join(dir, BARREL))).toBe(true);
    expect(existsSync(join(dir, BASE_DIR))).toBe(false);
    const manifest = await readManifest(dir);
    expect(manifest?.ownership).toBe("create-once");
    expect(manifest?.files).toEqual({});
    expect(manifest?.modules.routes?.answers).toEqual({ port: 1 });
    const written = JSON.parse(readFileSync(join(dir, MANIFEST_PATH), "utf8"));
    expect("files" in written).toBe(false);
  });

  test("a managed run still records kinds and stores the owned base", async () => {
    const ctx = await ctxFor();
    await run(ctx, [routes]);

    const manifest = await readManifest(dir);
    expect(manifest?.ownership).toBeUndefined();
    expect(manifest?.files[BARREL]?.kind).toBe("owned");
    expect(manifest?.files[SEED]?.kind).toBe("seeded");
    expect(manifest?.files["package.json"]?.kind).toBe("patched");
    expect(existsSync(join(dir, BASE_DIR, BARREL))).toBe(true);
  });

  test("a failed managed run stores bases for the modules it recorded, so a resumed run needs none", async () => {
    let fail = true;
    const broken: Module = {
      id: "broken",
      name: "broken",
      description: "",
      category: "backend",
      version: "0.1.0",
      requires: ["routes"],
      async apply(ctx) {
        if (fail) throw new Error("boom");
        await ctx.write("src/broken.ts", "export {};\n");
      },
    };
    await expect(run(await ctxFor(), [routes, broken])).rejects.toThrow("boom");
    expect(existsSync(join(dir, BASE_DIR, BARREL))).toBe(true);

    fail = false;
    await run(await ctxFor(), [routes, broken], { skipApplied: true });
    expect(readFileSync(join(dir, BASE_DIR, BARREL), "utf8")).toBe(
      readFileSync(join(dir, BARREL), "utf8"),
    );
    expect(existsSync(join(dir, BASE_DIR, "src/broken.ts"))).toBe(true);
  });

  test("an existing manifest keeps its mode whatever the ctx asks for", async () => {
    await run(await ctxFor(), [routes]);
    const ctx = await ctxFor(OWNERSHIP_MODE.createOnce);
    expect(ownershipPolicyOf(ctx.manifest).mode).toBe("managed");
  });

  test("remove keeps the seeded files a render finds, with no files record", async () => {
    const ctx = await ctxFor(OWNERSHIP_MODE.createOnce);
    await run(ctx, [routes]);
    writeFileSync(join(dir, SEED), "export const appRoutes = ['mine'];\n");

    const removing = await createCtx({
      cwd: dir,
      scope: "@app",
      appName: "app",
      preset: "empty",
      log: quiet,
    });
    const seededPaths = await ownershipPolicyOf(removing.manifest).seededPaths({
      cwd: dir,
      manifest: removing.manifest,
      moduleId: routes.id,
      modules: [routes],
    });
    expect(seededPaths).toEqual({ deletable: [], kept: [SEED] });

    await revert(removing, routes, { seededPaths, seeded: "delete" });
    expect(existsSync(join(dir, BARREL))).toBe(false);
    expect(readFileSync(join(dir, SEED), "utf8")).toContain("'mine'");
    expect((await readManifest(dir))?.modules.routes).toBeUndefined();
  });
});
