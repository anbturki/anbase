import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BASE_DIR } from "../src/base";
import { CTX_TARGET, createCtx } from "../src/ctx";
import { createLogger } from "../src/log";
import { type Manifest, readManifest } from "../src/manifest";
import { createGitMerger } from "../src/merge";
import type { Answers, Module } from "../src/module";
import { run } from "../src/runner";
import { applyUpgrade, planUpgrade } from "../src/upgrade";
import { DROPPED_STATUS } from "../src/upgrade-dropped";
import { DroppedDeleteError } from "../src/upgrade-dropped-apply";

const KEPT = "kept.txt";
const OLD = "old.txt";
const OTHER = "other.txt";
const DISK_ONLY = "migrations/0000.sql";
const UPPER = "ci/Checks.yml";
const LOWER = "ci/checks.yml";
const LOCKED_DIR = "locked";
const LOCKED = `${LOCKED_DIR}/stale.txt`;
const SKIP_OLD: Answers = { skip: OLD };

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-scaffold-dropped-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** Writes each of `files` unless its `skip` answer names it. */
function writer(
  id: string,
  files: readonly string[],
  extra: Partial<Module> = {},
): Module {
  return {
    id,
    name: id,
    description: id,
    category: "base",
    version: "0.1.0",
    async apply(ctx, answers) {
      for (const path of files) {
        if (answers.skip === path) continue;
        await ctx.write(path, `${path} v1\n`);
      }
    },
    ...extra,
  };
}

async function init(modules: Module[]): Promise<void> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@t",
    appName: "t",
    preset: "api",
    log: createLogger({ quiet: true }),
  });
  await run(ctx, modules);
}

async function manifest(): Promise<Manifest> {
  const loaded = await readManifest(dir);
  if (!loaded) throw new Error("no manifest");
  return loaded;
}

async function upgrade(
  modules: Module[],
  answers: Record<string, Answers>,
  options: { apply: boolean; only?: readonly string[]; keep?: string[] },
) {
  const m = await manifest();
  const plan = await planUpgrade({
    cwd: dir,
    manifest: m,
    modules,
    merger: createGitMerger(),
    answers,
    only: options.only,
    keep: options.keep,
  });
  if (options.apply) await applyUpgrade({ cwd: dir, manifest: m, plan });
  return plan;
}

const exists = (path: string) => existsSync(join(dir, path));
const A = writer("a", [KEPT, OLD]);

describe("owned files an answer change stops generating", () => {
  test("an unedited one is listed on a dry run and deleted with its base and entry on apply", async () => {
    await init([A]);

    const dry = await upgrade([A], { a: SKIP_OLD }, { apply: false });
    expect(dry.dropped).toMatchObject([
      { path: OLD, module: "a", status: DROPPED_STATUS.delete },
    ]);
    expect(exists(OLD)).toBe(true);

    await upgrade([A], { a: SKIP_OLD }, { apply: true });
    expect(exists(OLD)).toBe(false);
    expect(exists(join(BASE_DIR, OLD))).toBe(false);
    expect((await manifest()).files[OLD]).toBeUndefined();
    expect(exists(KEPT)).toBe(true);
  });

  test("nothing drops while the answers stay", async () => {
    await init([A]);
    const plan = await upgrade([A], {}, { apply: true });
    expect(plan.dropped).toEqual([]);
    expect(exists(OLD)).toBe(true);
  });

  test("an edited one stays on disk and in the manifest", async () => {
    await init([A]);
    writeFileSync(join(dir, OLD), "mine\n");
    const plan = await upgrade([A], { a: SKIP_OLD }, { apply: true });
    expect(plan.dropped[0]?.status).toBe(DROPPED_STATUS.edited);
    expect(readFileSync(join(dir, OLD), "utf8")).toBe("mine\n");
    expect((await manifest()).files[OLD]?.module).toBe("a");
  });

  test("one with no stored base counts as edited", async () => {
    await init([A]);
    unlinkSync(join(dir, BASE_DIR, OLD));
    const plan = await upgrade([A], { a: SKIP_OLD }, { apply: true });
    expect(plan.dropped[0]?.status).toBe(DROPPED_STATUS.edited);
    expect(exists(OLD)).toBe(true);
  });

  test("one the project already deleted is forgotten", async () => {
    await init([A]);
    unlinkSync(join(dir, OLD));
    const plan = await upgrade([A], { a: SKIP_OLD }, { apply: true });
    expect(plan.dropped[0]?.status).toBe(DROPPED_STATUS.missing);
    expect(exists(join(BASE_DIR, OLD))).toBe(false);
    expect((await manifest()).files[OLD]).toBeUndefined();
  });

  test("a module that retains dropped files keeps them", async () => {
    await init([A]);
    const retaining = { ...A, retainsDropped: () => true };
    const plan = await upgrade([retaining], { a: SKIP_OLD }, { apply: true });
    expect(plan.dropped).toEqual([]);
    expect(exists(OLD)).toBe(true);
  });

  test("a module filter limits it to the named modules' files", async () => {
    const b = writer("b", [OTHER]);
    await init([A, b]);
    const plan = await upgrade(
      [A, b],
      { a: SKIP_OLD, b: { skip: OTHER } },
      { apply: true, only: ["b"] },
    );
    expect(plan.dropped.map((f) => f.path)).toEqual([OTHER]);
    expect(plan.droppedOutsideFilter.map((f) => f.path)).toEqual([OLD]);
    expect(exists(OLD)).toBe(true);
    expect(exists(OTHER)).toBe(false);
  });

  const migrating = writer("a", [KEPT, OLD], {
    async apply(ctx, answers) {
      await A.apply(ctx, answers);
      if (ctx.target === CTX_TARGET.disk) {
        await ctx.write(DISK_ONLY, "CREATE TABLE t ();\n");
      }
    },
  });

  test("a file only a disk apply writes is never dropped", async () => {
    await init([migrating]);
    const plan = await upgrade([migrating], { a: SKIP_OLD }, { apply: true });
    expect(plan.dropped.map((f) => f.path)).toEqual([OLD]);
    expect(exists(DISK_ONLY)).toBe(true);
  });

  test("an edited file no render produces is listed on every upgrade, never deleted", async () => {
    await init([migrating]);
    writeFileSync(join(dir, DISK_ONLY), "-- mine\n");
    for (const apply of [true, true]) {
      const plan = await upgrade([migrating], {}, { apply });
      expect(plan.dropped).toEqual([
        { path: DISK_ONLY, module: "a", status: DROPPED_STATUS.edited },
      ]);
    }
    expect(readFileSync(join(dir, DISK_ONLY), "utf8")).toBe("-- mine\n");
  });

  test("dropsUnrendered deletes a file only a template change dropped", async () => {
    await init([A]);
    const next = writer("a", [KEPT], { version: "0.2.0" });
    const quiet = await upgrade([next], {}, { apply: false });
    expect(quiet.dropped).toEqual([]);

    const plan = await upgrade(
      [{ ...next, dropsUnrendered: true }],
      {},
      {
        apply: true,
      },
    );
    expect(plan.dropped[0]?.status).toBe(DROPPED_STATUS.delete);
    expect(exists(OLD)).toBe(false);
  });

  test("--keep <path> leaves a dropped file on disk and stops tracking it", async () => {
    await init([A]);
    const plan = await upgrade(
      [A],
      { a: SKIP_OLD },
      { apply: true, keep: [OLD] },
    );
    expect(plan.dropped[0]?.status).toBe(DROPPED_STATUS.kept);
    expect(plan.unmatchedResolutions).toEqual([]);
    expect(exists(OLD)).toBe(true);
    expect(exists(join(BASE_DIR, OLD))).toBe(false);
    expect((await manifest()).files[OLD]).toBeUndefined();
  });

  test("--keep of a path that is not dropped still settles nothing", async () => {
    await init([A]);
    const plan = await upgrade([A], {}, { apply: false, keep: [OLD] });
    expect(plan.unmatchedResolutions.map((t) => t.path)).toEqual([OLD]);
  });

  test.skipIf(!caseInsensitiveDisk())(
    "a case-only rename keeps the file the render writes",
    async () => {
      const named = writer("a", [], {
        async apply(ctx, answers) {
          await ctx.write(String(answers.name ?? UPPER), "same\n");
        },
      });
      await init([named]);
      const plan = await upgrade(
        [named],
        { a: { name: LOWER } },
        {
          apply: true,
        },
      );
      expect(plan.dropped).toMatchObject([
        { path: UPPER, status: DROPPED_STATUS.renamed, sameAs: LOWER },
      ]);
      expect(readFileSync(join(dir, LOWER), "utf8")).toBe("same\n");
      expect(exists(join(BASE_DIR, LOWER))).toBe(true);
      const files = (await manifest()).files;
      expect(files[UPPER]).toBeUndefined();
      expect(files[LOWER]?.module).toBe("a");
    },
  );

  test("a file that cannot be deleted fails the apply after everything else is written", async () => {
    const locked = writer("a", [KEPT, LOCKED]);
    await init([locked]);
    chmodSync(join(dir, LOCKED_DIR), 0o555);
    try {
      await expect(
        upgrade([locked], { a: { skip: LOCKED } }, { apply: true }),
      ).rejects.toBeInstanceOf(DroppedDeleteError);
    } finally {
      chmodSync(join(dir, LOCKED_DIR), 0o755);
    }
    const recorded = await manifest();
    expect(recorded.files[LOCKED]?.module).toBe("a");
    expect(recorded.modules.a?.answers).toEqual({ skip: LOCKED });
    expect(exists(LOCKED)).toBe(true);
  });
});

function caseInsensitiveDisk(): boolean {
  const probe = mkdtempSync(join(tmpdir(), "anbase-case-"));
  writeFileSync(join(probe, "A"), "");
  const insensitive = existsSync(join(probe, "a"));
  rmSync(probe, { recursive: true, force: true });
  return insensitive;
}
