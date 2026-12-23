import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { PendingBump } from "../src/bump-target";
import { createCtx } from "../src/ctx";
import { createLogger } from "../src/log";
import { type Manifest, readManifest } from "../src/manifest";
import { createGitMerger } from "../src/merge";
import type { Answers, Module } from "../src/module";
import {
  checkFloors,
  FloorUnmetError,
  type ModuleFloor,
  ModuleFloorShapeError,
  mergeBumps,
  moduleFloors,
  type PackageFloor,
  unmetFloors,
} from "../src/package-floors";
import { bumpInstalls, refreshBumps } from "../src/range-bumps";
import { run } from "../src/runner";
import { applyUpgrade, planUpgrade } from "../src/upgrade";
import type { UpgradeExec } from "../src/upgrade-apply";

const REASON = "security: GHSA-test (critical)";
const FLOOR: PackageFloor = {
  name: "vendor-lib",
  minimum: "1.7.7",
  reason: REASON,
};

type Manifestish = Record<string, Record<string, string> | undefined>;

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-scaffold-floors-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function writePkg(workspace: string, pkg: object): Promise<void> {
  mkdirSync(join(dir, workspace), { recursive: true });
  await Bun.write(
    join(dir, workspace, "package.json"),
    `${JSON.stringify(pkg, null, 2)}\n`,
  );
}

function readPkgJson(workspace: string): Manifestish {
  return JSON.parse(readFileSync(join(dir, workspace, "package.json"), "utf8"));
}

const floorOf = (floor: PackageFloor, module = "auth"): ModuleFloor => ({
  module,
  floor,
});

const check = (
  workspaces: string[],
  floors: ModuleFloor[] = [floorOf(FLOOR)],
) => checkFloors({ cwd: dir, workspaces, floors });

describe("checkFloors", () => {
  test("raises a declared third-party range below the floor, keeping its operator", async () => {
    await writePkg(".", { name: "root" });
    await writePkg("apps/api", { dependencies: { "vendor-lib": "^1.7.6" } });
    await writePkg("apps/web", { dependencies: { "vendor-lib": "1.7.5" } });
    const result = await check([".", "apps/api", "apps/web"]);
    expect(result.unchecked).toEqual([]);
    expect(result.bumps).toEqual([
      {
        workspace: "apps/api",
        name: "vendor-lib",
        minimum: "1.7.7",
        declared: "^1.7.6",
        range: "^1.7.7",
        modules: ["auth"],
        pinned: false,
        reason: REASON,
      },
      {
        workspace: "apps/web",
        name: "vendor-lib",
        minimum: "1.7.7",
        declared: "1.7.5",
        range: "1.7.7",
        modules: ["auth"],
        pinned: false,
        reason: REASON,
      },
    ]);
  });

  test.each([
    ["at the floor", "^1.7.7"],
    ["above the floor", "^1.8.0"],
  ])("leaves a range %s alone", async (_label, declared) => {
    await writePkg("apps/api", { dependencies: { "vendor-lib": declared } });
    expect(await check(["apps/api"])).toEqual({
      bumps: [],
      unchecked: [],
      unreadable: [],
    });
  });

  test.each([
    "catalog:",
    "workspace:*",
    "latest",
    "npm:vendor-lib@1.7.6",
    ">=1.7.0 <2",
    "1.7.x",
    "^1.7",
    "1.7.6 || 1.8.0",
  ])(
    "reports %s as a range it cannot compare, never as passing",
    async (declared) => {
      await writePkg("apps/api", { dependencies: { "vendor-lib": declared } });
      const result = await check(["apps/api"]);
      expect(result.bumps).toEqual([]);
      expect(result.unchecked).toEqual([
        {
          workspace: "apps/api",
          name: "vendor-lib",
          declared,
          minimum: "1.7.7",
          modules: ["auth"],
          reason: REASON,
        },
      ]);
    },
  );

  test("a package in two installing groups is a bump to make by hand, never run", async () => {
    await writePkg("apps/api", {
      dependencies: { "vendor-lib": "^1.8.0" },
      devDependencies: { "vendor-lib": "^1.7.0" },
    });
    const result = await check(["apps/api"]);
    expect(result.bumps).toMatchObject([
      {
        declared: "^1.7.0",
        range: "^1.7.7",
        byHand: ["dependencies", "devDependencies"],
      },
    ]);
    expect(bumpInstalls(result.bumps)).toEqual([]);
  });

  test("a peer range is never read: dependencies are raised, the peer union stays", async () => {
    await writePkg("apps/api", {
      dependencies: { "vendor-lib": "1.5.0" },
      peerDependencies: { "vendor-lib": "^1.5.0 || ^2.0.0" },
    });
    const result = await check(["apps/api"]);
    expect(result.unchecked).toEqual([]);
    expect(result.bumps).toMatchObject([
      { declared: "1.5.0", range: "1.7.7", byHand: undefined },
    ]);
    expect(bumpInstalls(result.bumps)).toEqual([
      { workspace: "apps/api", dev: false, specs: ["vendor-lib@1.7.7"] },
    ]);
  });

  test("an unreadable range never hides a readable one below the floor", async () => {
    await writePkg("apps/api", {
      dependencies: { "vendor-lib": "1.5.0" },
      optionalDependencies: { "vendor-lib": "catalog:" },
    });
    const result = await check(["apps/api"]);
    expect(result.bumps).toMatchObject([{ declared: "1.5.0" }]);
    expect(result.unchecked).toMatchObject([{ declared: "catalog:" }]);
  });

  test("a package.json that does not parse is reported, not thrown", async () => {
    mkdirSync(join(dir, "apps/api"), { recursive: true });
    writeFileSync(join(dir, "apps/api/package.json"), "{ not json");
    await writePkg(".", { dependencies: { "vendor-lib": "1.5.0" } });
    const result = await check([".", "apps/api"]);
    expect(result.bumps).toMatchObject([{ workspace: "." }]);
    expect(result.unreadable).toMatchObject([{ workspace: "apps/api" }]);
  });

  test("never installs a package the workspace does not declare", async () => {
    await writePkg("apps/api", { dependencies: { other: "^1.0.0" } });
    expect(await check(["apps/api", "apps/missing"])).toEqual({
      bumps: [],
      unchecked: [],
      unreadable: [],
    });
  });

  test("the highest floor wins, and an equal one adds its module and reason", async () => {
    await writePkg(".", { devDependencies: { "vendor-lib": "~1.0.0" } });
    const result = await check(
      ["."],
      [
        floorOf({ ...FLOOR, minimum: "1.2.0", reason: "older" }, "a"),
        floorOf(FLOOR, "b"),
        floorOf({ ...FLOOR, reason: "second" }, "c"),
      ],
    );
    expect(result.bumps).toEqual([
      {
        workspace: ".",
        name: "vendor-lib",
        minimum: "1.7.7",
        declared: "~1.0.0",
        range: "~1.7.7",
        modules: ["b", "c"],
        pinned: false,
        reason: `${REASON}; second`,
      },
    ]);
  });

  test("skips a workspace that leads out of the project", async () => {
    const outside = mkdtempSync(join(tmpdir(), "anbase-scaffold-outside-"));
    try {
      await Bun.write(
        join(outside, "package.json"),
        JSON.stringify({ dependencies: { "vendor-lib": "^1.0.0" } }),
      );
      const result = await check([join("..", basename(outside))]);
      expect(result).toEqual({ bumps: [], unchecked: [], unreadable: [] });
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });
});

describe("moduleFloors", () => {
  const withFloors = (floors: readonly PackageFloor[]): Module => ({
    id: "auth",
    name: "auth",
    description: "",
    category: "auth",
    version: "0.1.0",
    floors,
    async apply() {},
  });
  const applied = { modules: { auth: { version: "0.1.0", appliedAt: "" } } };

  test("only modules the manifest records count", () => {
    expect(moduleFloors([withFloors([FLOOR])], { modules: {} })).toEqual([]);
    expect(moduleFloors([withFloors([FLOOR])], applied)).toEqual([
      floorOf(FLOOR),
    ]);
  });

  test.each<[string, PackageFloor]>([
    ["name", { ...FLOOR, name: "Not A Name" }],
    ["minimum", { ...FLOOR, minimum: "^1.7.7" }],
    ["reason", { ...FLOOR, reason: "" }],
  ])("refuses a floor with a bad %s", (_field, floor) => {
    expect(() => moduleFloors([withFloors([floor])], applied)).toThrow(
      ModuleFloorShapeError,
    );
  });
});

describe("mergeBumps", () => {
  const imports: PendingBump = {
    workspace: ".",
    name: "@acme/kit",
    declared: "^0.1.0",
    minimum: "0.2.0",
    range: "^0.2.0",
    modules: ["api"],
    pinned: false,
  };
  const floor: PendingBump = { ...imports, modules: ["auth"], reason: "x" };

  test("a higher import minimum wins, and still carries the floor's reason and modules", () => {
    const higher = { ...imports, minimum: "0.4.0", range: "^0.4.0" };
    expect(mergeBumps([higher], [floor])).toEqual([
      { ...higher, reason: "x", modules: ["api", "auth"] },
    ]);
  });

  test("a higher floor wins over an import bump", () => {
    const higher = { ...floor, minimum: "0.3.0", range: "^0.3.0" };
    expect(mergeBumps([imports], [higher])).toEqual([
      { ...higher, modules: ["api", "auth"] },
    ]);
  });

  test("a pinned import bump gives way to the floor alone", () => {
    const pinned = {
      ...imports,
      minimum: "0.4.0",
      range: "^0.4.0",
      pinned: true,
    };
    expect(mergeBumps([pinned], [floor])).toEqual([floor]);
  });

  test("two import bumps keep the higher minimum and join on a tie", () => {
    const other = { ...imports, modules: ["web"] };
    expect(mergeBumps([imports], [other])).toEqual([
      { ...imports, modules: ["api", "web"] },
    ]);
  });
});

/** Like a built-in module, its own install skips a package the workspace already declares. */
function flooredModule(files: readonly string[] = []): Module {
  return {
    id: "auth",
    name: "auth",
    description: "",
    category: "auth",
    version: "0.1.0",
    floors: [FLOOR],
    async apply(ctx, answers) {
      for (const path of files) {
        if (answers.skip !== path) await ctx.write(path, "same\n");
      }
    },
  };
}

async function init(module: Module): Promise<Manifest> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@t",
    appName: "t",
    preset: "api",
    log: createLogger({ quiet: true }),
  });
  ctx.exec = async () => ({ stdout: "", stderr: "", exitCode: 0 });
  await run(ctx, [module]);
  await writePkg("apps/api", { dependencies: { "vendor-lib": "^1.7.6" } });
  const loaded = await readManifest(dir);
  if (!loaded) throw new Error("no manifest");
  return loaded;
}

const EXPECTED_FLOOR_BUMP: PendingBump = {
  workspace: "apps/api",
  name: "vendor-lib",
  minimum: "1.7.7",
  declared: "^1.7.6",
  range: "^1.7.7",
  modules: ["auth"],
  pinned: false,
  reason: REASON,
};

type Call = { args: readonly string[]; cwd?: string };

function recording(calls: Call[], write: boolean): UpgradeExec {
  return async (_cmd, args, opts) => {
    calls.push({ args, cwd: opts?.cwd });
    if (write) {
      await writePkg("apps/api", { dependencies: { "vendor-lib": "^1.7.7" } });
    }
    return { stdout: "", stderr: "", exitCode: 0 };
  };
}

const GROUP_FLAGS: Readonly<Record<string, string>> = {
  "-d": "devDependencies",
  "--dev": "devDependencies",
  "--optional": "optionalDependencies",
  "--peer": "peerDependencies",
};
const INSTALLING = ["dependencies", "devDependencies", "optionalDependencies"];

/**
 * `bun add` as bun 1.4.2 behaves, checked by hand against is-number: a
 * package one installing group declares is rewritten in that group (peers
 * aside); one declared in several is rewritten in `dependencies` only,
 * whatever the flag, which can lower it.
 */
function bunAddLike(calls: Call[]): UpgradeExec {
  return async (_cmd, args, opts) => {
    calls.push({ args, cwd: opts?.cwd });
    const cwd = opts?.cwd ?? dir;
    const path = join(cwd, "package.json");
    const pkg: Manifestish = JSON.parse(readFileSync(path, "utf8"));
    const flag = args.find((arg) => arg in GROUP_FLAGS);
    for (const spec of args.slice(1).filter((arg) => !arg.startsWith("-"))) {
      const at = spec.indexOf("@", 1);
      const name = spec.slice(0, at);
      const declaring = INSTALLING.filter((group) => pkg[group]?.[name]);
      const [only] = declaring;
      const several = declaring.length > 1 ? "dependencies" : undefined;
      const group =
        several ?? only ?? GROUP_FLAGS[flag ?? ""] ?? "dependencies";
      pkg[group] = { ...pkg[group], [name]: spec.slice(at + 1) };
    }
    writeFileSync(path, `${JSON.stringify(pkg, null, 2)}\n`);
    return { stdout: "", stderr: "", exitCode: 0 };
  };
}

describe("floor bumps against bun add's own behaviour", () => {
  async function apply(declared: object) {
    const module = flooredModule();
    const manifest = await init(module);
    await writePkg("apps/api", declared);
    const plan = await planUpgrade({
      cwd: dir,
      manifest,
      modules: [module],
      merger: createGitMerger(),
      floorWorkspaces: [".", "apps/api"],
    });
    const calls: Call[] = [];
    const result = await applyUpgrade({
      cwd: dir,
      manifest,
      plan,
      exec: bunAddLike(calls),
    }).catch((e: unknown) => e);
    return { calls, result };
  }

  test("dependencies with a peer at the same range: dependencies are raised and the run succeeds", async () => {
    const { calls, result } = await apply({
      dependencies: { "vendor-lib": "^1.7.0" },
      peerDependencies: { "vendor-lib": "^1.7.0" },
    });
    expect(result).toBeUndefined();
    expect(calls).toHaveLength(1);
    expect(readPkgJson("apps/api")).toEqual({
      dependencies: { "vendor-lib": "^1.7.7" },
      peerDependencies: { "vendor-lib": "^1.7.0" },
    });
  });

  test("a package in two installing groups is never bun-added, so nothing is lowered, and FLOOR_UNMET says what to edit", async () => {
    const declared = {
      dependencies: { "vendor-lib": "^1.8.0" },
      devDependencies: { "vendor-lib": "^1.7.0" },
    };
    const { calls, result } = await apply(declared);
    expect(calls).toEqual([]);
    expect(readPkgJson("apps/api")).toEqual(declared);
    expect(result).toBeInstanceOf(FloorUnmetError);
    expect(String(result)).toContain("dependencies and devDependencies");
  });

  test("a stale devDependencies entry alone is raised in its own group", async () => {
    const { result } = await apply({
      devDependencies: { "vendor-lib": "^1.7.0" },
    });
    expect(result).toBeUndefined();
    expect(readPkgJson("apps/api")).toEqual({
      devDependencies: { "vendor-lib": "^1.7.7" },
    });
  });
});

describe("managed upgrade with a floor", () => {
  const WORKSPACES = [".", "apps/api"];

  async function planned(module = flooredModule(), answers: Answers = {}) {
    const manifest = await init(module);
    const plan = await planUpgrade({
      cwd: dir,
      manifest,
      modules: [module],
      merger: createGitMerger(),
      floorWorkspaces: WORKSPACES,
      answers: { auth: answers },
    });
    return { manifest, plan };
  }

  test("the already-declared package is a bump, not a dropped install", async () => {
    const { plan } = await planned();
    expect(plan.installs).toEqual([]);
    expect(plan.bumps).toEqual([EXPECTED_FLOOR_BUMP]);
  });

  test("a range it cannot compare is a FLOOR_UNCHECKED warning in the plan", async () => {
    const module = flooredModule();
    const manifest = await init(module);
    await writePkg("apps/api", { dependencies: { "vendor-lib": "catalog:" } });
    const plan = await planUpgrade({
      cwd: dir,
      manifest,
      modules: [module],
      merger: createGitMerger(),
      floorWorkspaces: WORKSPACES,
    });
    expect(plan.bumps).toEqual([]);
    expect(plan.warnings).toContainEqual(
      expect.objectContaining({ code: "FLOOR_UNCHECKED" }),
    );
  });

  test("--apply runs the floor bump", async () => {
    const { manifest, plan } = await planned();
    const calls: Call[] = [];
    await applyUpgrade({
      cwd: dir,
      manifest,
      plan,
      exec: recording(calls, true),
    });
    expect(calls).toEqual([
      { args: ["add", "vendor-lib@^1.7.7"], cwd: join(dir, "apps/api") },
    ]);
    expect(readPkgJson("apps/api").dependencies?.["vendor-lib"]).toBe("^1.7.7");
  });

  test("--apply refuses to finish when the bump left the range below the floor", async () => {
    const { manifest, plan } = await planned();
    const apply = applyUpgrade({
      cwd: dir,
      manifest,
      plan,
      exec: recording([], false),
    });
    await expect(apply).rejects.toThrow(FloorUnmetError);
    expect(await unmetFloors(dir, plan.bumps)).toEqual([EXPECTED_FLOOR_BUMP]);
  });

  test("FLOOR_UNMET is not hidden behind a failed delete in the same run", async () => {
    const old = "old.txt";
    const module = flooredModule(["kept.txt", old]);
    const { manifest, plan } = await planned(module, { skip: old });
    writeFileSync(join(dir, old), "mine\n");
    const err = await applyUpgrade({
      cwd: dir,
      manifest,
      plan,
      exec: recording([], false),
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FloorUnmetError);
    expect(err).toMatchObject({ dropped: [old] });
    expect(String(err)).toContain(REASON);
  });

  test("bump: false leaves the floor unmet without failing", async () => {
    const { manifest, plan } = await planned();
    const calls: Call[] = [];
    await applyUpgrade({
      cwd: dir,
      manifest,
      plan,
      bump: false,
      exec: recording(calls, false),
    });
    expect(calls).toEqual([]);
  });
});

describe("refreshBumps", () => {
  test("re-reads the installing groups for a floor bump", async () => {
    await writePkg("apps/api", { dependencies: { "vendor-lib": "^1.7.0" } });
    const { bumps } = await check(["apps/api"]);
    expect(await refreshBumps(dir, bumps)).toEqual(bumps);
    await writePkg("apps/api", { dependencies: { "vendor-lib": "^1.7.7" } });
    expect(await refreshBumps(dir, bumps)).toEqual([]);
  });
});
