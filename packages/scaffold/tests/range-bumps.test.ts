import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCtx } from "../src/ctx";
import { createLogger } from "../src/log";
import { type Manifest, readManifest } from "../src/manifest";
import { createGitMerger } from "../src/merge";
import type { Module } from "../src/module";
import {
  type PendingBump,
  planRangeBumps,
  type RangeFloor,
  rangeFloor,
  refreshBumps,
} from "../src/range-bumps";
import { run } from "../src/runner";
import { applyUpgrade, planUpgrade } from "../src/upgrade";

const SCOPES = ["@acme"];

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-scaffold-range-bumps-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("rangeFloor", () => {
  test.each<[string, RangeFloor]>([
    ["^0.12.1", { operator: "^", version: "0.12.1" }],
    ["~1.2.3", { operator: "~", version: "1.2.3" }],
    [">=2.0.0", { operator: ">=", version: "2.0.0" }],
    ["0.1.0", { operator: "", version: "0.1.0" }],
    ["=0.1.0", { operator: "=", version: "0.1.0" }],
    ["^1.0.0-beta.2", { operator: "^", version: "1.0.0-beta.2" }],
  ])("%s has a floor", (range, floor) => {
    expect(rangeFloor(range)).toEqual(floor);
  });

  test.each([
    "workspace:*",
    "catalog:",
    "latest",
    "*",
    "^1.0.0 || ^2.0.0",
    "npm:other@^1.0.0",
    "file:../x",
    "^1.2",
  ])("%s has none", (range) => {
    expect(rangeFloor(range)).toBeNull();
  });
});

const apiModule: Module = {
  id: "api",
  name: "api",
  description: "",
  category: "backend",
  version: "0.1.0",
  async apply(ctx) {
    await ctx.bunAdd("apps/api", [
      "@acme/kit@^0.13.0",
      "@acme/newer-here@^0.2.0",
      "@acme/pinned@^0.1.5",
      "@acme/linked@^1.0.0",
      "@acme/missing@^1.0.0",
      "zod@^4.0.0",
    ]);
    await ctx.bunAddDev("apps/api", ["@acme/tool@^0.4.0"]);
  },
};

/** Installs a lower minimum of the same package the api module needs higher. */
const workerModule: Module = {
  id: "worker",
  name: "worker",
  description: "",
  category: "backend",
  version: "0.1.0",
  async apply(ctx) {
    await ctx.bunAdd("apps/api", ["@acme/kit@^0.12.0"]);
  },
};

const DECLARED = {
  name: "api",
  dependencies: {
    "@acme/kit": "^0.12.1",
    "@acme/newer-here": "~0.3.0",
    "@acme/pinned": "0.1.0",
    "@acme/linked": "workspace:*",
    zod: "^3.0.0",
  },
  devDependencies: { "@acme/tool": ">=0.3.0" },
};

async function init(modules: readonly Module[]): Promise<void> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@t",
    appName: "t",
    preset: "api",
    log: createLogger({ quiet: true }),
  });
  ctx.exec = async () => ({ stdout: "", stderr: "", exitCode: 0 });
  await run(ctx, modules);
  mkdirSync(join(dir, "apps/api"), { recursive: true });
  await Bun.write(
    join(dir, "apps/api/package.json"),
    `${JSON.stringify(DECLARED, null, 2)}\n`,
  );
}

async function manifest(): Promise<Manifest> {
  const loaded = await readManifest(dir);
  if (!loaded) throw new Error("no manifest");
  return loaded;
}

const EXPECTED_BUMPS: PendingBump[] = [
  {
    workspace: "apps/api",
    name: "@acme/kit",
    minimum: "0.13.0",
    declared: "^0.12.1",
    range: "^0.13.0",
    modules: ["api"],
    pinned: false,
  },
  {
    workspace: "apps/api",
    name: "@acme/pinned",
    minimum: "0.1.5",
    declared: "0.1.0",
    range: "0.1.5",
    modules: ["api"],
    pinned: false,
  },
  {
    workspace: "apps/api",
    name: "@acme/tool",
    minimum: "0.4.0",
    declared: ">=0.3.0",
    range: ">=0.4.0",
    modules: ["api"],
    pinned: false,
  },
];

describe("planRangeBumps", () => {
  test("raises only in-scope floors the project declares lower, keeping the operator", async () => {
    await init([apiModule, workerModule]);
    const bumps = await planRangeBumps({
      cwd: dir,
      manifest: await manifest(),
      modules: [apiModule, workerModule],
      scopes: SCOPES,
    });
    expect(bumps).toEqual(EXPECTED_BUMPS);
  });

  test("no scopes, no bumps", async () => {
    await init([apiModule]);
    const bumps = await planRangeBumps({
      cwd: dir,
      manifest: await manifest(),
      modules: [apiModule],
      scopes: [],
    });
    expect(bumps).toEqual([]);
  });
});

describe("upgrade range bumps", () => {
  type Call = { args: readonly string[]; cwd?: string };

  async function upgradeWith(bump: boolean | undefined) {
    const m = await manifest();
    const plan = await planUpgrade({
      cwd: dir,
      manifest: m,
      modules: [apiModule],
      merger: createGitMerger(),
      bumpScopes: SCOPES,
    });
    const calls: Call[] = [];
    await applyUpgrade({
      cwd: dir,
      manifest: m,
      plan,
      bump,
      exec: async (_cmd, args, opts) => {
        calls.push({ args, cwd: opts?.cwd });
        return { stdout: "", stderr: "", exitCode: 0 };
      },
    });
    return { plan, calls };
  }

  test("the plan lists the bumps and --apply runs one bun add per workspace before installs", async () => {
    await init([apiModule]);
    const { plan, calls } = await upgradeWith(undefined);
    expect(plan.bumps).toEqual(EXPECTED_BUMPS);
    expect(calls).toEqual([
      {
        args: [
          "add",
          "@acme/kit@^0.13.0",
          "@acme/pinned@0.1.5",
          "@acme/tool@>=0.4.0",
        ],
        cwd: join(dir, "apps/api"),
      },
      { args: ["add", "@acme/missing@^1.0.0"], cwd: join(dir, "apps/api") },
    ]);
  });

  test("bump: false still plans the bumps but runs only the installs", async () => {
    await init([apiModule]);
    const { plan, calls } = await upgradeWith(false);
    expect(plan.bumps).toEqual(EXPECTED_BUMPS);
    expect(calls).toEqual([
      { args: ["add", "@acme/missing@^1.0.0"], cwd: join(dir, "apps/api") },
    ]);
    expect(
      JSON.parse(readFileSync(join(dir, "apps/api/package.json"), "utf8"))
        .dependencies["@acme/kit"],
    ).toBe("^0.12.1");
  });

  test("without bumpScopes nothing is bumped", async () => {
    await init([apiModule]);
    const plan = await planUpgrade({
      cwd: dir,
      manifest: await manifest(),
      modules: [apiModule],
      merger: createGitMerger(),
    });
    expect(plan.bumps).toEqual([]);
  });
});

describe("refreshBumps", () => {
  test("drops a bump something already raised past, and never lowers a range", async () => {
    await init([apiModule]);
    const planned = await planRangeBumps({
      cwd: dir,
      manifest: await manifest(),
      modules: [apiModule],
      scopes: SCOPES,
    });
    await Bun.write(
      join(dir, "apps/api/package.json"),
      JSON.stringify({
        dependencies: { "@acme/kit": "^0.14.0", "@acme/pinned": "~0.1.1" },
        devDependencies: { "@acme/tool": ">=0.3.0" },
      }),
    );
    const refreshed = await refreshBumps(dir, planned);
    expect(refreshed.map((b) => [b.name, b.declared, b.range])).toEqual([
      ["@acme/pinned", "~0.1.1", "~0.1.5"],
      ["@acme/tool", ">=0.3.0", ">=0.4.0"],
    ]);
  });
});

describe("pinned packages", () => {
  test("a pinned bump is planned and marked, never run, and the pin is recorded on apply", async () => {
    await init([apiModule]);
    const m = await manifest();
    const plan = await planUpgrade({
      cwd: dir,
      manifest: m,
      modules: [apiModule],
      merger: createGitMerger(),
      bumpScopes: SCOPES,
      pinned: ["@acme/kit"],
    });
    expect(plan.bumps.map((b) => [b.name, b.pinned])).toEqual([
      ["@acme/kit", true],
      ["@acme/pinned", false],
      ["@acme/tool", false],
    ]);
    const calls: (readonly string[])[] = [];
    await applyUpgrade({
      cwd: dir,
      manifest: m,
      plan,
      exec: async (_cmd, args) => {
        calls.push(args);
        return { stdout: "", stderr: "", exitCode: 0 };
      },
    });
    expect(calls[0]).toEqual([
      "add",
      "@acme/pinned@0.1.5",
      "@acme/tool@>=0.4.0",
    ]);
    expect((await manifest()).pinned).toEqual(["@acme/kit"]);
  });

  test("planRangeBumps reads the manifest's pins", async () => {
    await init([apiModule]);
    const m = { ...(await manifest()), pinned: ["@acme/tool"] };
    const bumps = await planRangeBumps({
      cwd: dir,
      manifest: m,
      modules: [apiModule],
      scopes: SCOPES,
    });
    expect(bumps.filter((b) => b.pinned).map((b) => b.name)).toEqual([
      "@acme/tool",
    ]);
  });
});
