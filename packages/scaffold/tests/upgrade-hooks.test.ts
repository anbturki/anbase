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
import { createCtx } from "../src/ctx";
import { createLogger } from "../src/log";
import { MANIFEST_PATH, type Manifest, readManifest } from "../src/manifest";
import { createGitMerger } from "../src/merge";
import type { Module, ProjectView } from "../src/module";
import { run, UpgradeHookError } from "../src/runner";
import { applyUpgrade, planUpgrade } from "../src/upgrade";
import { UpgradeRefusedError } from "../src/upgrade-hooks";

const STATE = "state.txt";
const quiet = createLogger({ quiet: true });

let dir: string;
let order: string[];
let commands: string[][];
let seen: { step: string; recorded: unknown }[];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-upgrade-hooks-"));
  order = [];
  commands = [];
  seen = [];
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function levelOf(answers: Record<string, unknown>): number {
  return typeof answers.level === "number" ? answers.level : 1;
}

// Stands in for a module whose generated output comes from a command a
// render cannot run: the level only ever goes up, and each step is written
// by `apply` on the real project.
const genModule: Module = {
  id: "gen",
  name: "gen",
  description: "test",
  category: "db",
  version: "0.1.0",
  async apply() {},
  upgrade: {
    async plan(project, answers, recorded) {
      seen.push({ step: "plan", recorded });
      const applied = (await project.exists(STATE))
        ? Number(await project.read(STATE))
        : 0;
      const level = levelOf(answers);
      if (level < applied) {
        throw new Error(`level cannot go down from ${applied} to ${level}`);
      }
      if (level === applied) return [];
      return [`moves to level ${level}`];
    },
    async apply(ctx, answers, recorded) {
      seen.push({ step: "apply", recorded });
      order.push("gen");
      const level = levelOf(answers);
      await ctx.exec("gen", [String(level)]);
      await ctx.write(STATE, String(level), { overwrite: true });
    },
  },
};

const followerModule: Module = {
  id: "follower",
  name: "follower",
  description: "test",
  category: "db",
  version: "0.1.0",
  requires: ["gen"],
  async apply() {},
  upgrade: {
    async plan() {
      return [];
    },
    async apply() {
      order.push("follower");
    },
  },
};

const plainModule: Module = {
  id: "plain",
  name: "plain",
  description: "test",
  category: "base",
  version: "0.1.0",
  async apply(ctx) {
    if (!(await ctx.exists("plain.txt"))) {
      await ctx.write("plain.txt", "plain\n");
    }
  },
};

const ALL = [followerModule, genModule, plainModule];

async function init(modules: readonly Module[]): Promise<void> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@t",
    appName: "t",
    preset: "api",
    log: quiet,
  });
  await run(ctx, modules, { answers: { gen: { level: 1 } } });
}

async function manifest(): Promise<Manifest> {
  const loaded = await readManifest(dir);
  if (!loaded) throw new Error("no manifest");
  return loaded;
}

function manifestText(): string {
  return readFileSync(join(dir, MANIFEST_PATH), "utf8");
}

async function plan(level: number, modules: readonly Module[] = ALL) {
  return await planUpgrade({
    cwd: dir,
    manifest: await manifest(),
    modules,
    merger: createGitMerger(),
    answers: { gen: { level } },
    log: quiet,
  });
}

async function upgrade(level: number) {
  const m = await manifest();
  const result = await plan(level);
  await applyUpgrade({
    cwd: dir,
    manifest: m,
    plan: result,
    log: quiet,
    exec: async (cmd, args) => {
      commands.push([cmd, ...args]);
      return { stdout: "", stderr: "", exitCode: 0 };
    },
  });
  return result;
}

describe("module upgrade hooks", () => {
  test("the plan lists each module's steps with the answers it would record, and writes nothing", async () => {
    await init(ALL);
    const before = manifestText();

    const result = await plan(3);

    expect(result.hooks.map((h) => [h.module, h.steps])).toEqual([
      ["gen", ["moves to level 3"]],
      ["follower", []],
    ]);
    expect(manifestText()).toBe(before);
    expect(existsSync(join(dir, STATE))).toBe(false);
  });

  test("a module without an upgrade hook adds none", async () => {
    await init([plainModule]);
    expect((await plan(1, [plainModule])).hooks).toEqual([]);
  });

  test("a refused change fails the plan before anything is recorded", async () => {
    await init(ALL);
    await upgrade(3);
    const before = manifestText();

    const refused = plan(2);

    await expect(refused).rejects.toBeInstanceOf(UpgradeRefusedError);
    await expect(refused).rejects.toThrow("level cannot go down from 3 to 2");
    expect(manifestText()).toBe(before);
    expect((await manifest()).modules.gen?.answers).toEqual({ level: 3 });
  });

  test("--apply runs each hook on the project after recording the answers, in requires order", async () => {
    await init(ALL);

    await upgrade(2);

    expect(order).toEqual(["gen", "follower"]);
    expect(commands).toEqual([["gen", "2"]]);
    expect(readFileSync(join(dir, STATE), "utf8")).toBe("2");
    const m = await manifest();
    expect(m.modules.gen?.answers).toEqual({ level: 2 });
    expect(m.files[STATE]).toEqual({ module: "gen", kind: "owned" });
  });

  test("both steps get the answers recorded before the upgrade", async () => {
    await init(ALL);

    await upgrade(3);

    expect(seen).toEqual([
      { step: "plan", recorded: { level: 1 } },
      { step: "apply", recorded: { level: 1 } },
    ]);
  });

  test("a failed hook leaves the upgrade recorded and names the module", async () => {
    await init(ALL);
    const m = await manifest();
    const result = await plan(2);

    const failing = applyUpgrade({
      cwd: dir,
      manifest: m,
      plan: result,
      log: quiet,
      exec: async () => {
        throw new Error("generator crashed");
      },
    });

    await expect(failing).rejects.toBeInstanceOf(UpgradeHookError);
    await expect(failing).rejects.toThrow('Module "gen" failed');
    expect((await manifest()).modules.gen?.answers).toEqual({ level: 2 });
    expect(existsSync(join(dir, STATE))).toBe(false);
  });

  test("re-running --apply with nothing to change still runs the idempotent hooks", async () => {
    await init(ALL);
    await upgrade(2);
    writeFileSync(join(dir, "unrelated.txt"), "x");
    order = [];

    const result = await upgrade(2);

    expect(result.hooks.every((h) => h.steps.length === 0)).toBe(true);
    expect(order).toEqual(["gen", "follower"]);
  });
});

describe("the project view a plan step gets", () => {
  test("its manifest is read-only all the way down", () => {
    const edits = (project: ProjectView) => {
      // @ts-expect-error a plan step's edits to the manifest are discarded
      project.manifest.scope = "@other";
      // @ts-expect-error nested entries are read-only too
      project.manifest.modules.db = { version: "0.0.0", appliedAt: "" };
    };
    expect(edits).toBeInstanceOf(Function);
  });
});
