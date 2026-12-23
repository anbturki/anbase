import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readBase } from "../src/base";
import { createCtx } from "../src/ctx";
import { createLogger } from "../src/log";
import { MANIFEST_PATH, type Manifest, readManifest } from "../src/manifest";
import { createGitMerger } from "../src/merge";
import type { Module } from "../src/module";
import {
  groupResolutions,
  parseResolutionTarget,
  ResolutionTargetError,
} from "../src/resolutions";
import { run } from "../src/runner";
import { applyUpgrade, blockedPatches, planUpgrade } from "../src/upgrade";

const ENV = ".env.example";
const PKG = "package.json";
const CONFIG = "config.ts";
const OLD_ORIGINS = "";
const CLI_VERSION = "1.0.0";
const NEW_ORIGINS = "http://localhost:3900";
const quiet = createLogger({ quiet: true });

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-resolutions-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

// A template default that moved: 0.1.0 wrote an empty TRUSTED_ORIGINS, 0.2.0
// defaults it to the web origin, and the project never touched the value.
function sharedModule(version: string, origins: string): Module {
  return {
    id: "shared",
    name: "shared",
    description: "",
    category: "shared",
    version,
    async apply(ctx) {
      await ctx.addEnv({
        LOG_LEVEL: { description: "level", value: "info" },
        TRUSTED_ORIGINS: { description: "origins", value: origins },
      });
      await ctx.patchPkg(
        ".",
        (pkg) => {
          pkg.name ??= "root";
          pkg.scripts = { ...pkg.scripts, dev: `serve ${origins || "none"}` };
        },
        { create: true },
      );
      if (!(await ctx.exists(CONFIG))) await ctx.write(CONFIG, "export {};\n");
      await ctx.addImport(CONFIG, {
        from: `./origins-${version}`,
        named: ["origins"],
      });
    },
  };
}

const OLD = sharedModule("0.1.0", OLD_ORIGINS);
const NEW = sharedModule("0.2.0", NEW_ORIGINS);

function local(path: string): string {
  return readFileSync(join(dir, path), "utf8");
}

async function manifest(): Promise<Manifest> {
  const loaded = await readManifest(dir);
  if (!loaded) throw new Error("no manifest");
  return loaded;
}

async function scaffold(mod: Module): Promise<void> {
  writeFileSync(join(dir, CONFIG), "export {};\n");
  const ctx = await createCtx({
    cwd: dir,
    scope: "@t",
    appName: "t",
    preset: "api",
    cliVersion: CLI_VERSION,
    log: quiet,
  });
  await run(ctx, [mod]);
}

type Targets = { keep?: string[]; take?: string[] };

async function plan(mod: Module, targets: Targets = {}) {
  return await planUpgrade({
    cwd: dir,
    manifest: await manifest(),
    modules: [mod],
    merger: createGitMerger(),
    cliVersion: CLI_VERSION,
    ...targets,
  });
}

async function apply(mod: Module, targets: Targets = {}) {
  const m = await manifest();
  const result = await plan(mod, targets);
  await applyUpgrade({ cwd: dir, manifest: m, plan: result });
  return result;
}

function envFile(result: Awaited<ReturnType<typeof plan>>) {
  return result.patched.find((f) => f.path === ENV);
}

describe("first upgrade of a patched file with no stored base", () => {
  test("an old render's untouched value is a conflict at a newer module version", async () => {
    await scaffold(OLD);
    const result = await plan(NEW);
    const env = envFile(result);
    expect(env?.status).toBe("conflict");
    expect(env?.changes).toEqual([
      {
        path: ["TRUSTED_ORIGINS"],
        op: "conflict",
        next: NEW_ORIGINS,
        local: OLD_ORIGINS,
        resolution: undefined,
      },
    ]);
    expect(blockedPatches(result).map((f) => f.path)).toContain(ENV);
  });

  test("--keep keeps the local value and records it as the base, so the next upgrade offers the new one", async () => {
    await scaffold(OLD);
    await apply(NEW, { keep: [ENV, PKG, CONFIG] });
    expect(local(ENV)).toContain(`TRUSTED_ORIGINS=${OLD_ORIGINS}\n`);
    expect(await readBase(dir, ENV)).toContain(
      `TRUSTED_ORIGINS=${OLD_ORIGINS}\n`,
    );

    const next = envFile(await plan(NEW));
    expect(next?.status).toBe("patch");
    expect(next?.changes).toEqual([
      {
        path: ["TRUSTED_ORIGINS"],
        op: "update",
        next: NEW_ORIGINS,
        local: OLD_ORIGINS,
        resolution: undefined,
      },
    ]);
  });

  test("--take writes anbase's value and settles the next upgrade", async () => {
    await scaffold(OLD);
    await apply(NEW, { take: [ENV, PKG, CONFIG] });
    expect(local(ENV)).toContain(`TRUSTED_ORIGINS=${NEW_ORIGINS}\n`);
    expect(local(CONFIG)).toContain("./origins-0.2.0");

    const next = await plan(NEW);
    expect(envFile(next)?.status).toBe("unchanged");
    expect(blockedPatches(next)).toEqual([]);
  });

  test("a key-level --take settles one key; a key-level --keep makes an offered update permanent", async () => {
    await scaffold(OLD);
    await apply(NEW, {
      take: [`${PKG}:scripts.dev`, CONFIG],
      keep: [`${ENV}:TRUSTED_ORIGINS`],
    });
    expect(JSON.parse(local(PKG)).scripts.dev).toBe(`serve ${NEW_ORIGINS}`);

    await apply(NEW, { keep: [`${ENV}:TRUSTED_ORIGINS`] });
    expect(local(ENV)).toContain(`TRUSTED_ORIGINS=${OLD_ORIGINS}\n`);
    const settled = await plan(NEW);
    expect(envFile(settled)?.status).toBe("unchanged");
    expect(settled.unmatchedResolutions).toEqual([]);
  });

  test("a text file kept with no ancestor stores the render, so upstream lines are never replaced", async () => {
    await scaffold(OLD);
    await apply(NEW, { keep: [ENV, PKG, CONFIG] });
    const config = (await plan(NEW)).patched.find((f) => f.path === CONFIG);
    expect(config?.status).toBe("unchanged");
    expect(local(CONFIG)).toContain("./origins-0.1.0");
  });

  test("at the recorded module version the render is a true ancestor, so an edit is no conflict", async () => {
    await scaffold(NEW);
    writeFileSync(
      join(dir, ENV),
      local(ENV).replace(NEW_ORIGINS, "https://mine.test"),
    );
    const env = envFile(await plan(NEW));
    expect(env?.status).toBe("unchanged");
    expect(env?.blocked).toBe(false);
  });

  test("a module version the manifest does not match falls back to guessing", async () => {
    await scaffold(NEW);
    const m = await manifest();
    const entry = m.modules.shared;
    if (entry) entry.version = "0.1.9";
    writeFileSync(join(dir, MANIFEST_PATH), JSON.stringify(m));
    writeFileSync(
      join(dir, ENV),
      local(ENV).replace(NEW_ORIGINS, "https://mine.test"),
    );
    expect(envFile(await plan(NEW))?.status).toBe("conflict");
  });

  test("a CLI version the manifest does not record falls back to guessing", async () => {
    await scaffold(NEW);
    const m = await manifest();
    m.cliVersion = "0.9.0";
    writeFileSync(join(dir, MANIFEST_PATH), JSON.stringify(m));
    writeFileSync(
      join(dir, ENV),
      local(ENV).replace(NEW_ORIGINS, "https://mine.test"),
    );
    expect(envFile(await plan(NEW))?.status).toBe("conflict");
  });

  test("a module with no recorded answers is not reconstructed", async () => {
    await scaffold(NEW);
    const m = await manifest();
    const entry = m.modules.shared;
    if (entry) delete entry.answers;
    writeFileSync(join(dir, MANIFEST_PATH), JSON.stringify(m));
    writeFileSync(
      join(dir, ENV),
      local(ENV).replace(NEW_ORIGINS, "https://mine.test"),
    );
    expect(envFile(await plan(NEW))?.status).toBe("conflict");
  });

  test("targets that settle nothing are reported", async () => {
    await scaffold(NEW);
    const result = await plan(NEW, {
      keep: [ENV, `${ENV}:NOPE`],
      take: ["missing.json"],
    });
    expect(result.unmatchedResolutions.map((t) => t.raw)).toEqual([
      ENV,
      `${ENV}:NOPE`,
      "missing.json",
    ]);
  });
});

describe("resolution targets", () => {
  test("the first colon starts the key", () => {
    expect(
      parseResolutionTarget(
        'packages/db/package.json:scripts["db:generate"]',
        "take",
      ),
    ).toEqual({
      raw: 'packages/db/package.json:scripts["db:generate"]',
      path: "packages/db/package.json",
      key: 'scripts["db:generate"]',
      resolution: "take",
    });
  });

  test("an empty path or key is refused", () => {
    expect(() => parseResolutionTarget(":KEY", "keep")).toThrow(
      ResolutionTargetError,
    );
    expect(() => parseResolutionTarget(".env:", "keep")).toThrow(
      ResolutionTargetError,
    );
  });

  test("one target named by both --keep and --take is refused", () => {
    const targets = [
      parseResolutionTarget(ENV, "keep"),
      parseResolutionTarget(ENV, "take"),
    ];
    expect(() => groupResolutions(targets)).toThrow(ResolutionTargetError);
  });

  test("a file-level and a key-level choice combine", () => {
    const grouped = groupResolutions([
      parseResolutionTarget(ENV, "keep"),
      parseResolutionTarget(`${ENV}:PORT`, "take"),
    ]);
    expect(grouped.get(ENV)?.file).toBe("keep");
    expect(grouped.get(ENV)?.keys.get("PORT")).toBe("take");
  });
});
