import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCtx } from "../src/ctx";
import type { Module, ProjectView } from "../src/module";
import { refreshModules, staleRefreshes } from "../src/refresh";
import { revert, run } from "../src/runner";
import { SCAFFOLD_WARNING_CODE } from "../src/warnings";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-scaffold-refresh-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const NOTES = "NOTES.md";

function makeModule(id: string, opts: Partial<Module> = {}): Module {
  return {
    id,
    name: id,
    description: "",
    category: "base",
    version: "0.1.0",
    async apply() {},
    ...opts,
  };
}

/** Writes one line per applied module into NOTES.md, the shape a managed block takes. */
const listing = makeModule("listing", {
  async refresh(project: ProjectView) {
    const ids = Object.keys(project.manifest.modules).sort();
    return new Map([[NOTES, `${ids.join("\n")}\n`]]);
  },
  async revert(ctx) {
    await ctx.deleteFile(NOTES);
  },
});

async function newCtx() {
  return createCtx({ cwd: dir, scope: "@x", appName: "x", preset: "p" });
}

describe("refresh", () => {
  test("a run brings managed content current after every apply, in either order", async () => {
    const ctx = await newCtx();
    await run(ctx, [listing, makeModule("other")]);
    expect(await ctx.read(NOTES)).toBe("listing\nother\n");

    const later = makeModule("later");
    await run(ctx, [later], {
      skipApplied: true,
      resolveModule: (id) => (id === listing.id ? listing : undefined),
    });
    expect(await ctx.read(NOTES)).toBe("later\nlisting\nother\n");
  });

  test("a removal refreshes the modules that stay", async () => {
    const ctx = await newCtx();
    const other = makeModule("other", { async revert() {} });
    await run(ctx, [listing, other]);
    await revert(ctx, other, {
      resolveModule: (id) => (id === listing.id ? listing : undefined),
    });
    expect(await ctx.read(NOTES)).toBe("listing\n");
  });

  test("null deletes the file, and staleRefreshes lists what would change without writing", async () => {
    const ctx = await newCtx();
    let wanted: string | null = "one\n";
    const module = makeModule("m", {
      async refresh() {
        return new Map([[NOTES, wanted]]);
      },
    });
    await run(ctx, [module]);
    const lookup = () => module;
    expect(await staleRefreshes(ctx, lookup)).toEqual([]);

    wanted = "two\n";
    expect(await staleRefreshes(ctx, lookup)).toEqual([
      { module: "m", path: NOTES },
    ]);
    expect(await ctx.read(NOTES)).toBe("one\n");

    wanted = null;
    expect(await refreshModules(ctx, lookup)).toEqual([
      { module: "m", path: NOTES },
    ]);
    expect(await ctx.exists(NOTES)).toBe(false);
    expect(await refreshModules(ctx, lookup)).toEqual([]);
  });

  test("a refresh that throws is a warning, and the run still succeeds", async () => {
    const ctx = await newCtx();
    const broken = makeModule("broken", {
      async refresh() {
        throw new Error("no docs");
      },
    });
    await run(ctx, [broken]);
    expect(ctx.warnings.map((w) => w.code)).toEqual([
      SCAFFOLD_WARNING_CODE.REFRESH_FAILED,
    ]);
    expect(ctx.manifest.modules.broken).toBeDefined();
  });

  test("a refreshed file that cannot be written is a warning naming it, and the other files are still written", async () => {
    const outside = mkdtempSync(join(tmpdir(), "anbase-scaffold-outside-"));
    try {
      writeFileSync(join(outside, "target.md"), "outside\n");
      symlinkSync(join(outside, "target.md"), join(dir, NOTES));
      const module = makeModule("m", {
        async refresh() {
          return new Map([
            [NOTES, "inside\n"],
            ["OTHER.md", "written\n"],
          ]);
        },
      });
      const ctx = await newCtx();
      await run(ctx, [module]);
      expect(ctx.manifest.modules.m).toBeDefined();
      expect(readFileSync(join(outside, "target.md"), "utf8")).toBe(
        "outside\n",
      );
      expect(await ctx.read("OTHER.md")).toBe("written\n");
      const failed = ctx.warnings.filter(
        (w) => w.code === SCAFFOLD_WARNING_CODE.REFRESH_FAILED,
      );
      expect(failed).toHaveLength(1);
      expect(failed[0]?.message).toContain(NOTES);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });
});
