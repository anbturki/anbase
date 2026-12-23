import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BASE_DIR } from "../src/base";
import { createCtx } from "../src/ctx";
import type { EnvVar } from "../src/env-example";
import { createLogger } from "../src/log";
import { MANIFEST_PATH, type Manifest, readManifest } from "../src/manifest";
import { createGitMerger } from "../src/merge";
import type { Module } from "../src/module";
import { run } from "../src/runner";
import {
  applyUpgrade,
  blockedPatches,
  planUpgrade,
  UpgradeBlockedError,
} from "../src/upgrade";

const CLIENT_PKG = "apps/client/package.json";
const WRANGLER = "apps/backend/wrangler.jsonc";
const ENV = ".env.example";
const MANAGER = "bun@1.2.0";

/** Pre-v2 templates set `packageManager`, a legacy env var and a legacy staging flag; v2 drops all three. */
function wrangler(legacy: boolean, logLevel = "debug"): string {
  const flag = legacy ? '      "legacy": true,\n' : "";
  return [
    "{",
    "  // the Worker",
    '  "name": "t-backend",',
    '  "env": {',
    '    "staging": {',
    `      "vars": { "LOG_LEVEL": "${logLevel}" },`,
    `${flag}    },`,
    "  },",
    "}",
    "",
  ].join("\n");
}

function clientModule(version: string, legacy: boolean, logLevel?: string) {
  const mod: Module = {
    id: "client",
    name: "client",
    description: "",
    category: "frontend",
    version,
    async apply(ctx) {
      await ctx.patchPkg(
        "apps/client",
        (pkg) => {
          pkg.name ??= "client";
          if (legacy) pkg.packageManager = MANAGER;
        },
        { create: true },
      );
      const vars: Record<string, EnvVar> = {
        API_URL: { value: "http://localhost:3901", description: "API" },
      };
      if (legacy) vars.LEGACY_TOKEN = { value: "x", description: "Legacy" };
      await ctx.addEnv(vars);
      if (await ctx.exists(WRANGLER)) await ctx.read(WRANGLER);
      await ctx.write(WRANGLER, wrangler(legacy, logLevel), {
        overwrite: true,
      });
    },
  };
  return mod;
}

const V1 = clientModule("0.1.0", true);
const V2 = clientModule("0.2.0", false, "info");

let dir: string;
const quiet = createLogger({ quiet: true });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-scaffold-removed-keys-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const local = (path: string) => readFileSync(join(dir, path), "utf8");

async function manifest(): Promise<Manifest> {
  const loaded = await readManifest(dir);
  if (!loaded) throw new Error("no manifest");
  return loaded;
}

/** A project on v1 whose wrangler.jsonc came from elsewhere, so it is patched. */
async function init(): Promise<void> {
  mkdirSync(join(dir, "apps/backend"), { recursive: true });
  writeFileSync(join(dir, WRANGLER), "{}\n");
  const ctx = await createCtx({
    cwd: dir,
    scope: "@t",
    appName: "t",
    preset: "web",
    log: quiet,
  });
  ctx.exec = async () => ({ stdout: "", stderr: "", exitCode: 0 });
  await run(ctx, [V1]);
}

interface Resolve {
  keep?: string[];
  take?: string[];
}

async function plan(mod: Module, resolve: Resolve = {}) {
  return await planUpgrade({
    cwd: dir,
    manifest: await manifest(),
    modules: [mod],
    merger: createGitMerger(),
    ...resolve,
  });
}

async function upgrade(mod: Module, resolve: Resolve = {}) {
  const m = await manifest();
  const result = await plan(mod, resolve);
  await applyUpgrade({ cwd: dir, manifest: m, plan: result });
  return result;
}

/** v1 applied through `upgrade --apply`, so every patched file has a stored base. */
async function initWithBases(): Promise<void> {
  await init();
  await upgrade(V1);
}

const patchedOf = (result: Awaited<ReturnType<typeof plan>>, path: string) => {
  const found = result.patched.find((p) => p.path === path);
  if (!found) throw new Error(`no patched entry for ${path}`);
  return found;
};

describe("anbase upgrade removes keys the template dropped", () => {
  test("unedited keys go from package.json, .env.example and wrangler.jsonc", async () => {
    await initWithBases();
    expect(JSON.parse(local(CLIENT_PKG)).packageManager).toBe(MANAGER);

    const result = await upgrade(V2);

    expect(patchedOf(result, CLIENT_PKG).changes).toEqual([
      {
        path: ["packageManager"],
        op: "remove",
        removal: true,
        local: MANAGER,
        resolution: undefined,
      },
    ]);
    expect(JSON.parse(local(CLIENT_PKG))).toEqual({ name: "client" });
    expect(local(ENV)).not.toContain("LEGACY_TOKEN");
    expect(local(ENV)).not.toContain("# Legacy");
    expect(local(ENV)).toContain("API_URL=http://localhost:3901");
    expect(local(WRANGLER)).toBe(wrangler(false, "info"));
    expect(blockedPatches(await plan(V2))).toEqual([]);
  });

  test("a project edit in the same env block merges, comments kept", async () => {
    await initWithBases();
    writeFileSync(
      join(dir, WRANGLER),
      local(WRANGLER).replace(
        '"LOG_LEVEL": "debug" },',
        '"LOG_LEVEL": "debug", "MINE": "1" }, // mine',
      ),
    );

    const result = await upgrade(V2);

    expect(patchedOf(result, WRANGLER).status).toBe("patch");
    expect(local(WRANGLER)).toBe(
      wrangler(false, "info").replace(
        '"LOG_LEVEL": "info" },',
        '"LOG_LEVEL": "info", "MINE": "1" }, // mine',
      ),
    );
  });

  test("an edited key the template dropped blocks the apply", async () => {
    await initWithBases();
    const pkg = JSON.parse(local(CLIENT_PKG));
    pkg.packageManager = "bun@1.3.0";
    writeFileSync(join(dir, CLIENT_PKG), JSON.stringify(pkg));
    const m = await manifest();

    const result = await plan(V2);

    expect(patchedOf(result, CLIENT_PKG).status).toBe("conflict");
    await expect(
      applyUpgrade({ cwd: dir, manifest: m, plan: result }),
    ).rejects.toBeInstanceOf(UpgradeBlockedError);
  });

  test("--take removes the edited key", async () => {
    await initWithBases();
    const pkg = JSON.parse(local(CLIENT_PKG));
    pkg.packageManager = "bun@1.3.0";
    writeFileSync(join(dir, CLIENT_PKG), JSON.stringify(pkg));

    await upgrade(V2, { take: [`${CLIENT_PKG}:packageManager`] });

    expect(JSON.parse(local(CLIENT_PKG)).packageManager).toBeUndefined();
  });

  test("--keep keeps the edited key and settles the next upgrade", async () => {
    await initWithBases();
    const pkg = JSON.parse(local(CLIENT_PKG));
    pkg.packageManager = "bun@1.3.0";
    writeFileSync(join(dir, CLIENT_PKG), JSON.stringify(pkg));

    await upgrade(V2, { keep: [`${CLIENT_PKG}:packageManager`] });

    expect(JSON.parse(local(CLIENT_PKG)).packageManager).toBe("bun@1.3.0");
    expect(patchedOf(await plan(V2), CLIENT_PKG).status).toBe("unchanged");
  });

  test("without a true ancestor nothing is removed", async () => {
    await init();
    const m = await manifest();
    const entry = m.modules.client;
    if (entry) entry.version = "0.0.1";
    writeFileSync(join(dir, MANIFEST_PATH), JSON.stringify(m));
    rmSync(join(dir, BASE_DIR), { recursive: true, force: true });

    const result = await plan(V2);

    const pkg = patchedOf(result, CLIENT_PKG);
    expect(pkg.ancestor).toBe(false);
    expect(pkg.changes).toEqual([]);
    expect(pkg.status).toBe("unchanged");
  });

  test("a key the project added is never removed", async () => {
    await initWithBases();
    const pkg = JSON.parse(local(CLIENT_PKG));
    pkg.private = true;
    writeFileSync(join(dir, CLIENT_PKG), JSON.stringify(pkg));

    await upgrade(V2);

    expect(JSON.parse(local(CLIENT_PKG))).toEqual({
      name: "client",
      private: true,
    });
  });
});
