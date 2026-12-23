import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BASE_DIR } from "../src/base";
import { createCtx } from "../src/ctx";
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
const NESTED = "gone/deep/old.txt";
const SKIP: Answers = { skip: OLD };

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-scaffold-dropped-edges-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** Writes each of `files` unless its `skip` answer names it, or the one its `name` answer names. */
function writer(files: readonly string[], extra: Partial<Module> = {}): Module {
  return {
    id: "a",
    name: "a",
    description: "a",
    category: "base",
    version: "0.1.0",
    async apply(ctx, answers) {
      const named = answers.name === undefined ? [] : [String(answers.name)];
      for (const path of [...files, ...named]) {
        if (answers.skip === path) continue;
        await ctx.write(path, "same\n");
      }
    },
    ...extra,
  };
}

async function init(module: Module, answers: Answers = {}): Promise<void> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@t",
    appName: "t",
    preset: "api",
    log: createLogger({ quiet: true }),
  });
  await run(ctx, [module], { answers: { a: answers } });
}

async function manifest(): Promise<Manifest> {
  const loaded = await readManifest(dir);
  if (!loaded) throw new Error("no manifest");
  return loaded;
}

async function plan(module: Module, answers: Answers, keep: string[] = []) {
  return await planUpgrade({
    cwd: dir,
    manifest: await manifest(),
    modules: [module],
    merger: createGitMerger(),
    answers: { a: answers },
    keep,
  });
}

async function upgrade(module: Module, answers: Answers) {
  const m = await manifest();
  const planned = await planUpgrade({
    cwd: dir,
    manifest: m,
    modules: [module],
    merger: createGitMerger(),
    answers: { a: answers },
  });
  await applyUpgrade({ cwd: dir, manifest: m, plan: planned });
  return planned;
}

const at = (path: string) => join(dir, path);

function diskNormalises(): boolean {
  const probe = mkdtempSync(join(tmpdir(), "anbase-nfd-"));
  writeFileSync(join(probe, "café"), "");
  const folds = existsSync(join(probe, "café"));
  rmSync(probe, { recursive: true, force: true });
  return folds;
}

describe("dropped files on disks and links", () => {
  test("a rendered path the project linked to the dropped file keeps it", async () => {
    const module = writer([KEPT, OLD]);
    await init(module);
    unlinkSync(at(KEPT));
    symlinkSync(OLD, at(KEPT));
    const planned = await upgrade(module, SKIP);
    expect(planned.dropped).toMatchObject([
      { path: OLD, status: DROPPED_STATUS.renamed, sameAs: KEPT },
    ]);
    expect(existsSync(at(OLD))).toBe(true);
  });

  test("a dropped path that is a symlink is never deleted through", async () => {
    const module = writer([KEPT, OLD]);
    await init(module);
    writeFileSync(at("target.txt"), "same\n");
    unlinkSync(at(OLD));
    symlinkSync("target.txt", at(OLD));
    const planned = await upgrade(module, SKIP);
    expect(planned.dropped[0]?.status).toBe(DROPPED_STATUS.edited);
    expect(readFileSync(at(OLD), "utf8")).toBe("same\n");
  });

  test("a dropped path that is now a directory is edited and a dry run does not throw", async () => {
    const module = writer([KEPT, OLD]);
    await init(module);
    unlinkSync(at(OLD));
    mkdirSync(at(OLD));
    const planned = await plan(module, SKIP);
    expect(planned.dropped[0]?.status).toBe(DROPPED_STATUS.edited);
  });

  test.skipIf(!diskNormalises())(
    "a Unicode-normalisation rename keeps the file the render writes",
    async () => {
      const nfc = "café.txt";
      const nfd = "café.txt";
      const module = writer([]);
      await init(module, { name: nfc });
      const planned = await upgrade(module, { name: nfd });
      expect(planned.dropped).toMatchObject([
        { path: nfc, status: DROPPED_STATUS.renamed },
      ]);
      expect(readFileSync(at(nfd), "utf8")).toBe("same\n");
    },
  );
});

describe("dropped files and versions", () => {
  test("an older module never deletes what a newer template stopped writing", async () => {
    await init(writer([KEPT, OLD], { version: "0.2.0" }));
    const older = writer([KEPT], { version: "0.1.0", dropsUnrendered: true });
    const planned = await upgrade(older, {});
    expect(planned.dropped[0]?.status).toBe(DROPPED_STATUS.edited);
    expect(existsSync(at(OLD))).toBe(true);
  });
});

describe("applying dropped files", () => {
  test("a file changed after the plan is not deleted", async () => {
    const module = writer([KEPT, OLD]);
    await init(module);
    const m = await manifest();
    const planned = await planUpgrade({
      cwd: dir,
      manifest: m,
      modules: [module],
      merger: createGitMerger(),
      answers: { a: SKIP },
    });
    writeFileSync(at(OLD), "mine\n");
    await expect(
      applyUpgrade({ cwd: dir, manifest: m, plan: planned }),
    ).rejects.toBeInstanceOf(DroppedDeleteError);
    expect(readFileSync(at(OLD), "utf8")).toBe("mine\n");
  });

  test("directories a deletion left empty go, bottom-up, and no further", async () => {
    const module = writer([KEPT, NESTED, "gone/other.txt"]);
    await init(module);
    await upgrade(module, { skip: NESTED });
    expect(existsSync(at("gone/deep"))).toBe(false);
    expect(existsSync(at("gone/other.txt"))).toBe(true);
    expect(existsSync(at(join(BASE_DIR, "gone/deep")))).toBe(false);
  });

  test("a later failure is reported with the delete failure", async () => {
    const failing = writer([KEPT, "locked/old.txt"], {
      upgrade: {
        plan: async () => ["fails"],
        apply: async () => {
          throw new Error("hook broke");
        },
      },
    });
    await init(failing);
    chmodSync(at("locked"), 0o555);
    try {
      const err = await upgrade(failing, { skip: "locked/old.txt" }).catch(
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(DroppedDeleteError);
      expect(String(err)).toContain("hook broke");
    } finally {
      chmodSync(at("locked"), 0o755);
    }
  });

  test("--keep of a path anbase would not delete is accepted with nothing to do", async () => {
    const module = writer([KEPT, OLD]);
    await init(module);
    unlinkSync(at(OLD));
    const planned = await plan(module, SKIP, [OLD]);
    expect(planned.keepNoops).toEqual([OLD]);
    expect(planned.unmatchedResolutions).toEqual([]);
  });
});
