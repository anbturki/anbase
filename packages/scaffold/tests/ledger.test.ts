import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readBase } from "../src/base";
import { type Ctx, createCtx } from "../src/ctx";
import { applyTouches } from "../src/ledger";
import { createLogger } from "../src/log";
import { newManifest } from "../src/manifest";
import type { Module } from "../src/module";
import { revert, run } from "../src/runner";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-scaffold-ledger-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function diskCtx(): Promise<Ctx> {
  return await createCtx({
    cwd: dir,
    scope: "@t",
    appName: "t",
    preset: "empty",
    log: createLogger({ quiet: true }),
  });
}

describe("applyTouches", () => {
  test("classifies writes, rewrites, patches and deletes", () => {
    const m = newManifest({ scope: "@t", appName: "t", preset: "empty" });
    applyTouches(m, "a", [
      { op: "write", path: "owned.ts" },
      { op: "rewrite", path: "owned.ts" },
      { op: "rewrite", path: "generated-upstream.ts" },
      { op: "patch", path: "package.json" },
      { op: "write", path: "apps/x/one.ts" },
      { op: "write", path: "gone.ts" },
      { op: "delete", path: "gone.ts" },
    ]);
    applyTouches(m, "b", [
      { op: "patch", path: "owned.ts" },
      { op: "delete-tree", path: "apps/x" },
    ]);
    expect(m.files).toEqual({
      "owned.ts": { module: "a", kind: "patched" },
      "generated-upstream.ts": { module: "a", kind: "patched" },
      "package.json": { module: "a", kind: "patched" },
    });
  });
});

describe("ctx ledger", () => {
  test("a write after a read counts as a rewrite, and reads reset per take", async () => {
    const ctx = await diskCtx();
    writeFileSync(join(dir, "a.txt"), "x");
    await ctx.read("a.txt");
    await ctx.write("a.txt", "y", { overwrite: true });
    expect(ctx.ledger.take()).toEqual([{ op: "rewrite", path: "a.txt" }]);
    await ctx.write("./a.txt", "z", { overwrite: true });
    expect(ctx.ledger.take()).toEqual([{ op: "write", path: "a.txt" }]);
    expect(ctx.ledger.preImage("a.txt")).toBe("x");
  });

  test("a write refused for an existing file records no touch", async () => {
    const ctx = await diskCtx();
    writeFileSync(join(dir, "a.txt"), "x");
    await expect(ctx.write("a.txt", "y")).rejects.toThrow("already exists");
    expect(ctx.ledger.take()).toEqual([]);
  });
});

describe("runner base snapshot", () => {
  const FILE = "config.txt";

  function owner(content: string): Module {
    return {
      id: "owner",
      name: "owner",
      description: "",
      category: "base",
      version: "0.1.0",
      async apply(ctx) {
        if (!(await ctx.exists(FILE))) await ctx.write(FILE, content);
      },
      async revert(ctx) {
        await ctx.deleteFile(FILE);
      },
    };
  }

  const appender: Module = {
    id: "appender",
    name: "appender",
    description: "",
    category: "base",
    version: "0.1.0",
    requires: ["owner"],
    async apply(ctx) {
      const current = await ctx.read(FILE);
      await ctx.write(FILE, `${current}appended\n`, { overwrite: true });
    },
  };

  test("a module editing an untouched owned file advances the base", async () => {
    await run(await diskCtx(), [owner("one\n")]);
    await run(await diskCtx(), [owner("one\n"), appender], {
      skipApplied: true,
    });
    expect(await readBase(dir, FILE)).toBe("one\nappended\n");
  });

  test("a module editing a user-edited owned file keeps the old base", async () => {
    await run(await diskCtx(), [owner("one\n")]);
    writeFileSync(join(dir, FILE), "one\nmine\n");
    await run(await diskCtx(), [owner("one\n"), appender], {
      skipApplied: true,
    });
    expect(await readBase(dir, FILE)).toBe("one\n");
  });

  test("revert drops the file entry and its base", async () => {
    const mod = owner("one\n");
    await run(await diskCtx(), [mod]);
    const ctx = await diskCtx();
    await revert(ctx, mod);
    expect(ctx.manifest.files[FILE]).toBeUndefined();
    expect(await readBase(dir, FILE)).toBeNull();
  });

  test("a render ctx writes no base", async () => {
    const ctx = await createCtx({
      cwd: dir,
      scope: "@t",
      appName: "t",
      preset: "empty",
      target: "render",
      log: createLogger({ quiet: true }),
    });
    await run(ctx, [owner("one\n")]);
    expect(ctx.manifest.files[FILE]?.kind).toBe("owned");
    expect(await readBase(dir, FILE)).toBeNull();
  });
});
