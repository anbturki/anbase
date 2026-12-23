import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dryRunModules } from "../src/dry-run";
import { MANIFEST_PATH, newManifest, writeManifest } from "../src/manifest";
import type { Module } from "../src/module";
import { OWNERSHIP_MODE } from "../src/ownership";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-dry-run-test-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const extra: Module = {
  id: "extra",
  name: "extra",
  description: "",
  category: "backend",
  version: "0.1.0",
  async apply(ctx) {
    await ctx.write("src/extra.ts", "export const extra = 1;\n");
    await ctx.seed("src/mine.ts", "export {};\n");
    await ctx.write("README.md", "# replaced\n", { overwrite: true });
    await ctx.deleteFile("old.txt");
    await ctx.bunAdd("apps/web", ["@anbase/env@^0.2.0"]);
    await ctx.bunAddDev(".", ["typescript@^5"]);
    await ctx.exec("bunx", ["biome", "check", "--write"]);
    await ctx.addEnv({ EXTRA: { value: "1", description: "extra" } });
  },
};

function snapshot(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (rel: string) => {
    for (const entry of readdirSync(join(root, rel), { withFileTypes: true })) {
      const path = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(path);
      else out[path] = readFileSync(join(root, path), "utf8");
    }
  };
  walk("");
  return out;
}

async function project() {
  writeFileSync(join(dir, "package.json"), '{ "name": "app" }\n');
  writeFileSync(join(dir, "README.md"), "# app\n");
  writeFileSync(join(dir, "old.txt"), "old\n");
  mkdirSync(join(dir, "apps/web"), { recursive: true });
  writeFileSync(join(dir, "apps/web/package.json"), '{ "name": "web" }\n');
  mkdirSync(join(dir, "node_modules/pkg"), { recursive: true });
  writeFileSync(join(dir, "node_modules/pkg/index.js"), "");
  const manifest = newManifest({
    scope: "@app",
    appName: "app",
    preset: "empty",
    ownership: OWNERSHIP_MODE.createOnce,
  });
  await writeManifest(dir, manifest);
  return manifest;
}

describe("dryRunModules", () => {
  test("reports files, installs, commands and answers, and writes nothing", async () => {
    const manifest = await project();
    const before = snapshot(dir);

    const result = await dryRunModules({
      cwd: dir,
      manifest,
      modules: [extra],
      run: { answers: { extra: { flavour: "plain" } } },
    });

    expect(snapshot(dir)).toEqual(before);
    expect(result.files).toEqual([
      {
        path: "src/extra.ts",
        change: "create",
        modules: ["extra"],
        seeded: false,
      },
      {
        path: "src/mine.ts",
        change: "create",
        modules: ["extra"],
        seeded: true,
      },
      {
        path: "README.md",
        change: "update",
        modules: ["extra"],
        seeded: false,
      },
      { path: "old.txt", change: "delete", modules: ["extra"], seeded: false },
      {
        path: ".env.example",
        change: "create",
        modules: ["extra"],
        seeded: false,
      },
    ]);
    expect(result.installs).toEqual([
      { workspace: "apps/web", dev: false, specs: ["@anbase/env@^0.2.0"] },
      { workspace: ".", dev: true, specs: ["typescript@^5"] },
    ]);
    expect(result.commands).toEqual([
      { workspace: ".", cmd: "bunx", args: ["biome", "check", "--write"] },
    ]);
    expect(result.manifest.modules.extra?.answers).toEqual({
      flavour: "plain",
    });
  });

  test("leaves no scratch copy behind and never copies node_modules", async () => {
    const manifest = await project();
    const seen: string[] = [];
    const probe: Module = {
      ...extra,
      id: "probe",
      async apply(ctx) {
        seen.push(ctx.cwd);
        seen.push(String(existsSync(join(ctx.cwd, "node_modules"))));
        seen.push(String(existsSync(join(ctx.cwd, MANIFEST_PATH))));
      },
    };
    const result = await dryRunModules({
      cwd: dir,
      manifest,
      modules: [probe],
    });
    expect(result.files).toEqual([]);
    expect(seen[1]).toBe("false");
    expect(seen[2]).toBe("true");
    expect(existsSync(seen[0] ?? "")).toBe(false);
  });

  test("skips directories by root path, names at any depth, and copies links as they are", async () => {
    const manifest = await project();
    mkdirSync(join(dir, "volumes/postgres"), { recursive: true });
    writeFileSync(join(dir, "volumes/postgres/data"), "db\n");
    mkdirSync(join(dir, "src/volumes"), { recursive: true });
    writeFileSync(join(dir, "src/volumes/keep.ts"), "export {};\n");
    mkdirSync(join(dir, "apps/web/.turbo"), { recursive: true });
    writeFileSync(join(dir, "apps/web/.turbo/cache"), "c\n");
    symlinkSync("../README.md", join(dir, "apps/readme-link"));
    const seen: Record<string, string> = {};
    const probe: Module = {
      id: "probe",
      name: "probe",
      description: "",
      category: "backend",
      version: "0.1.0",
      async apply(ctx) {
        seen.volumes = String(existsSync(join(ctx.cwd, "volumes")));
        seen.nested = String(existsSync(join(ctx.cwd, "src/volumes/keep.ts")));
        seen.turbo = String(existsSync(join(ctx.cwd, "apps/web/.turbo")));
        seen.link = readlinkSync(join(ctx.cwd, "apps/readme-link"));
      },
    };
    await dryRunModules({
      cwd: dir,
      manifest,
      modules: [probe],
      skippedDirs: ["volumes"],
    });
    expect(seen).toEqual({
      volumes: "false",
      nested: "true",
      turbo: "false",
      link: "../README.md",
    });
  });
});
