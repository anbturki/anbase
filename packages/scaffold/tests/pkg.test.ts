import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addDevDep, addScript, patchPkg, readPkg, writePkg } from "../src/pkg";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-scaffold-pkg-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function pkg(): string {
  return join(dir, "package.json");
}

describe("pkg", () => {
  test("writePkg sorts top-level keys in canonical order", async () => {
    await writePkg(pkg(), {
      dependencies: { foo: "^1" },
      name: "demo",
      version: "0.0.0",
      scripts: { build: "tsc" },
    });
    const text = await Bun.file(pkg()).text();
    const keys = Object.keys(JSON.parse(text));
    expect(keys.indexOf("name")).toBeLessThan(keys.indexOf("version"));
    expect(keys.indexOf("version")).toBeLessThan(keys.indexOf("scripts"));
    expect(keys.indexOf("scripts")).toBeLessThan(keys.indexOf("dependencies"));
  });

  test("writePkg sorts script and dep keys alphabetically", async () => {
    await writePkg(pkg(), {
      name: "demo",
      scripts: { test: "bun test", build: "tsc", check: "biome check" },
      dependencies: { zod: "^4", elysia: "latest" },
    });
    const json = JSON.parse(await Bun.file(pkg()).text());
    expect(Object.keys(json.scripts)).toEqual(["build", "check", "test"]);
    expect(Object.keys(json.dependencies)).toEqual(["elysia", "zod"]);
  });

  test("writePkg drops empty record sections", async () => {
    await writePkg(pkg(), { name: "demo", scripts: {}, dependencies: {} });
    const json = JSON.parse(await Bun.file(pkg()).text());
    expect("scripts" in json).toBe(false);
    expect("dependencies" in json).toBe(false);
  });

  test("addScript is idempotent on identical calls", async () => {
    await writePkg(pkg(), { name: "demo" });
    await addScript(pkg(), "lint", "biome check .");
    await addScript(pkg(), "lint", "biome check .");
    const p = await readPkg(pkg());
    expect(p.scripts).toEqual({ lint: "biome check ." });
  });

  test("patchPkg lets the callback mutate then re-sorts on write", async () => {
    await writePkg(pkg(), { name: "demo", scripts: { a: "1" } });
    await patchPkg(pkg(), (p) => {
      p.scripts ??= {};
      p.scripts.z = "2";
      p.scripts.b = "3";
    });
    const p = await readPkg(pkg());
    expect(Object.keys(p.scripts ?? {})).toEqual(["a", "b", "z"]);
  });

  test("addDevDep adds to devDependencies", async () => {
    await writePkg(pkg(), { name: "demo" });
    await addDevDep(pkg(), "typescript", "^6");
    const p = await readPkg(pkg());
    expect(p.devDependencies).toEqual({ typescript: "^6" });
  });
});
