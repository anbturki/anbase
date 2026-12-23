import {
  afterEach,
  beforeEach,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createCtx,
  createLogger,
  type Module,
  type PackageFloor,
  readManifest,
  run,
  type UpgradeExec,
} from "@anbase/scaffold";
import { floorWorkspaces } from "../src/bumps";
import { addCommand } from "../src/commands/add";
import { runDoctor } from "../src/commands/doctor";
import { ownershipCommand } from "../src/commands/ownership";
import { upgradeCommand } from "../src/commands/upgrade";
import { listBuiltInModules, modulesByIds } from "../src/discovery";
import type { BuiltInModuleId } from "../src/module-ids";
import {
  AUTH_MODULE_EXTERNAL_PACKAGES,
  BETTER_AUTH_PACKAGE,
} from "../src/modules/auth/better-auth";
import { AUTH_PACKAGE_FLOORS } from "../src/modules/auth/floors";
import { outcomeExit } from "../src/results/command-io";

const LIB = "vendor-lib";
const BELOW = "^1.7.6";
const RAISED = "^1.7.7";
const REASON = "security: GHSA-test (critical)";
const FLOOR: PackageFloor = { name: LIB, minimum: "1.7.7", reason: REASON };
const BACKEND = "apps/backend";
const API: readonly BuiltInModuleId[] = [
  "base",
  "biome",
  "anbase",
  "shared",
  "backend",
];
const OK = { stdout: "", stderr: "", exitCode: 0 };
const noFormat = async () => {};

function declares(text: string, name: string): boolean {
  const pkg: { dependencies?: Record<string, string> } = JSON.parse(text);
  return pkg.dependencies?.[name] !== undefined;
}

/**
 * A third-party module whose floor covers a package outside every bump
 * scope. Like the built-in modules, its own install skips a package the
 * workspace already declares.
 */
function vendorModule(version: string, renders = true): Module {
  return {
    id: "vendor",
    name: "vendor",
    description: "",
    category: "backend",
    version,
    requires: ["backend"],
    floors: [FLOOR],
    async apply(ctx) {
      if (!renders) throw new Error("render broke");
      const manifest = `${BACKEND}/package.json`;
      if (declares(await ctx.read(manifest), LIB)) return;
      await ctx.bunAdd(BACKEND, [`${LIB}@${RAISED}`]);
    },
  };
}

let dir: string;
let calls: { cwd: string; args: readonly string[] }[];
let logSpy: ReturnType<typeof spyOn<Console, "log">>;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-floors-"));
  calls = [];
  logSpy = spyOn(console, "log").mockImplementation(() => {});
  spyOn(console, "error").mockImplementation(() => {});
  spyOn(console, "warn").mockImplementation(() => {});
  spyOn(process.stdout, "write").mockImplementation(() => true);
});

afterEach(() => {
  mock.restore();
  rmSync(dir, { recursive: true, force: true });
});

/** Writes what `bun add` would declare. */
const fakeExec: UpgradeExec = async (cmd, args, opts) => {
  const cwd = opts?.cwd ?? dir;
  calls.push({ cwd, args });
  if (cmd !== "bun" || args[0] !== "add") return OK;
  const path = join(cwd, "package.json");
  const pkg = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  for (const spec of args.slice(1).filter((a) => !a.startsWith("-"))) {
    const at = spec.indexOf("@", 1);
    pkg.dependencies ??= {};
    pkg.dependencies[spec.slice(0, at)] = spec.slice(at + 1);
  }
  writeFileSync(path, `${JSON.stringify(pkg, null, 2)}\n`);
  return OK;
};

/** A `bun add` that exits 0 and changes nothing. */
const silentExec: UpgradeExec = async (_cmd, args, opts) => {
  calls.push({ cwd: opts?.cwd ?? dir, args });
  return OK;
};

async function scaffold(modules: readonly Module[]): Promise<void> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    log: createLogger({ quiet: true }),
    exec: fakeExec,
  });
  await run(ctx, modules);
  calls = [];
}

function setLib(range: string): void {
  const path = join(dir, BACKEND, "package.json");
  const pkg = JSON.parse(readFileSync(path, "utf8"));
  pkg.dependencies[LIB] = range;
  writeFileSync(path, `${JSON.stringify(pkg, null, 2)}\n`);
}

function declaredLib(): string {
  return JSON.parse(readFileSync(join(dir, BACKEND, "package.json"), "utf8"))
    .dependencies[LIB];
}

function printed(): string {
  return logSpy.mock.calls.map((call) => call.join(" ")).join("\n");
}

const libBump = () => ({
  cwd: join(dir, BACKEND),
  args: ["add", `${LIB}@${RAISED}`],
});

interface UpgradeFlags {
  apply?: boolean;
  bump?: boolean;
  pin?: string[];
  exec?: UpgradeExec;
  json?: boolean;
}

function upgrade(vendor: Module, flags: UpgradeFlags = {}) {
  return upgradeCommand(
    {
      moduleIds: [],
      apply: flags.apply ?? true,
      pin: flags.pin,
      adopt: [],
      keep: [],
      take: [],
      answers: [],
      assumeDefaults: false,
      bump: flags.bump,
      cwd: dir,
      modules: [...listBuiltInModules(), vendor],
      format: noFormat,
      formatWritten: noFormat,
      exec: flags.exec ?? fakeExec,
    },
    { json: flags.json === true },
  );
}

async function manifestText(): Promise<string> {
  return readFileSync(join(dir, ".anbase/manifest.json"), "utf8");
}

describe("a managed project", () => {
  test("upgrade lists the floor with its reason, and --apply raises it", async () => {
    const vendor = vendorModule("0.1.0");
    await scaffold([...modulesByIds(API), vendor]);
    setLib(BELOW);
    const outcome = await upgrade(vendor, { json: true });
    expect(outcome.failure).toBeUndefined();
    expect(outcome.data).toMatchObject({
      bumps: [
        {
          workspace: BACKEND,
          package: LIB,
          declared: BELOW,
          range: RAISED,
          modules: ["vendor"],
          reason: REASON,
        },
      ],
    });
    expect(outcome.data).toMatchObject({ installs: [] });
    expect(calls).toContainEqual(libBump());
    expect(declaredLib()).toBe(RAISED);
  });

  test("--apply fails with FLOOR_UNMET when the bump left the range below", async () => {
    const vendor = vendorModule("0.1.0");
    await scaffold([...modulesByIds(API), vendor]);
    setLib(BELOW);
    const outcome = await upgrade(vendor, { json: true, exec: silentExec });
    expect(outcome.failure?.code).toBe("FLOOR_UNMET");
    expect(outcome.failure?.exit).toBe(1);
    expect(declaredLib()).toBe(BELOW);
  });

  test("--no-bump warns and keeps the range", async () => {
    const vendor = vendorModule("0.1.0");
    await scaffold([...modulesByIds(API), vendor]);
    setLib(BELOW);
    expect(await upgrade(vendor, { bump: false }).then(outcomeExit)).toBe(0);
    expect(printed()).toContain("range(s) below a floor a module sets");
    expect(printed()).toContain(REASON);
    expect(declaredLib()).toBe(BELOW);
  });

  test("FLOOR_UNMET carries every unmet floor as data, with its reason", async () => {
    const vendor = vendorModule("0.1.0");
    await scaffold([...modulesByIds(API), vendor]);
    setLib(BELOW);
    const outcome = await upgrade(vendor, { json: true, exec: silentExec });
    expect(outcome.failure?.message).toContain(REASON);
    expect(outcome.failure?.hint).not.toContain("--pin");
    expect(outcome.data).toMatchObject({
      unmetFloors: [
        {
          workspace: BACKEND,
          package: LIB,
          declared: BELOW,
          raiseTo: RAISED,
          modules: ["vendor"],
          reason: REASON,
        },
      ],
    });
  });

  test("a pin never holds a range below a floor, and --pin takes no third-party name", async () => {
    const vendor = vendorModule("0.1.0");
    await scaffold([...modulesByIds(API), vendor]);
    setLib(BELOW);
    expect(await upgrade(vendor, { pin: [LIB] }).then(outcomeExit)).toBe(2);
    expect(declaredLib()).toBe(BELOW);
  });

  test("a range it cannot compare is a FLOOR_UNCHECKED warning, never a silent pass", async () => {
    const vendor = vendorModule("0.1.0");
    await scaffold([...modulesByIds(API), vendor]);
    setLib("catalog:");
    const outcome = await upgrade(vendor, { json: true, apply: false });
    expect(outcome.data).toMatchObject({
      warnings: [expect.objectContaining({ code: "FLOOR_UNCHECKED" })],
    });
  });
});

describe("doctor", () => {
  test("fails with RANGE_BELOW_FLOOR, then passes once the range is raised", async () => {
    const vendor = vendorModule("0.1.0");
    await scaffold([...modulesByIds(API), vendor]);
    setLib(BELOW);
    const modules = [...listBuiltInModules(), vendor];
    const failed = await runDoctor({ cwd: dir, modules }, { json: true });
    expect(failed.failure?.code).toBe("CHECK_FAILED");
    expect(failed.data.findings).toContainEqual(
      expect.objectContaining({ code: "RANGE_BELOW_FLOOR", severity: "error" }),
    );
    expect(failed.data.belowMinimum).toEqual([
      {
        workspace: BACKEND,
        package: LIB,
        range: BELOW,
        minimum: "1.7.7",
        raiseTo: RAISED,
        modules: ["vendor"],
        pinned: false,
        reason: REASON,
      },
    ]);
    setLib(RAISED);
    const passed = await runDoctor({ cwd: dir, modules }, { json: true });
    expect(passed.failure).toBeUndefined();
  });
});

describe("doctor on a range it cannot compare", () => {
  test("reports FLOOR_UNCHECKED instead of passing in silence", async () => {
    const vendor = vendorModule("0.1.0");
    await scaffold([...modulesByIds(API), vendor]);
    setLib("catalog:");
    const modules = [...listBuiltInModules(), vendor];
    const outcome = await runDoctor({ cwd: dir, modules }, { json: true });
    expect(outcome.data.findings).toContainEqual(
      expect.objectContaining({ code: "FLOOR_UNCHECKED", severity: "warn" }),
    );
  });

  test("a workspace package.json that does not parse is a finding, not a crash", async () => {
    const vendor = vendorModule("0.1.0");
    await scaffold([...modulesByIds(API), vendor]);
    writeFileSync(join(dir, BACKEND, "package.json"), "{ not json");
    const modules = [...listBuiltInModules(), vendor];
    const outcome = await runDoctor({ cwd: dir, modules }, { json: true });
    expect(outcome.data.findings).toContainEqual(
      expect.objectContaining({ code: "FLOOR_UNCHECKED" }),
    );
  });

  test("the printed fix offers --pin only for import ranges", async () => {
    const vendor = vendorModule("0.1.0");
    await scaffold([...modulesByIds(API), vendor]);
    setLib(BELOW);
    await runDoctor(
      { cwd: dir, modules: [...listBuiltInModules(), vendor] },
      { json: false },
    );
    expect(printed()).toContain("Fix:");
    expect(printed()).not.toContain("--pin");
  });

  test("a render that fails still reports the floor", async () => {
    const vendor = vendorModule("0.1.0");
    await scaffold([...modulesByIds(API), vendor]);
    setLib(BELOW);
    const modules = [...listBuiltInModules(), vendorModule("0.1.0", false)];
    const outcome = await runDoctor({ cwd: dir, modules }, { json: true });
    expect(outcome.data.findings).toContainEqual(
      expect.objectContaining({ code: "RANGE_BELOW_FLOOR" }),
    );
  });
});

describe("a create-once project", () => {
  async function createOnce(): Promise<Module> {
    await scaffold([...modulesByIds(API), vendorModule("0.1.0")]);
    const converted = await ownershipCommand({
      target: "create-once",
      apply: true,
      cwd: dir,
    });
    expect(outcomeExit(converted)).toBe(0);
    setLib(BELOW);
    return vendorModule("0.2.0");
  }

  test("--apply raises the floor and records the module", async () => {
    const vendor = await createOnce();
    const outcome = await upgrade(vendor, { json: true });
    expect(outcome.failure).toBeUndefined();
    expect(calls).toContainEqual(libBump());
    expect(declaredLib()).toBe(RAISED);
    expect((await readManifest(dir))?.modules.vendor?.version).toBe("0.2.0");
  });

  test("--apply records nothing when the bump did not reach the floor", async () => {
    const vendor = await createOnce();
    const before = await manifestText();
    const outcome = await upgrade(vendor, { json: true, exec: silentExec });
    expect(outcome.failure?.code).toBe("FLOOR_UNMET");
    expect(await manifestText()).toBe(before);
  });

  test("a render that fails still raises the floor", async () => {
    await createOnce();
    const broken = vendorModule("0.2.0", false);
    const outcome = await upgrade(broken, { json: true });
    expect(outcome.failure).toBeUndefined();
    expect(calls).toContainEqual(libBump());
    expect(declaredLib()).toBe(RAISED);
  });

  test("a render that fails still holds the module back under --no-bump", async () => {
    await createOnce();
    const broken = vendorModule("0.2.0", false);
    const outcome = await upgrade(broken, { json: true, bump: false });
    expect(outcome.data).toMatchObject({ heldBack: ["vendor"] });
    expect((await readManifest(dir))?.modules.vendor?.version).toBe("0.1.0");
  });

  test("FLOOR_UNMET carries every unmet floor as data", async () => {
    const vendor = await createOnce();
    const outcome = await upgrade(vendor, { json: true, exec: silentExec });
    expect(outcome.failure?.code).toBe("FLOOR_UNMET");
    expect(outcome.data).toMatchObject({
      unmetFloors: [
        { workspace: BACKEND, package: LIB, raiseTo: RAISED, reason: REASON },
      ],
    });
  });

  test("a range it cannot compare is a FLOOR_UNCHECKED warning", async () => {
    const vendor = await createOnce();
    setLib("catalog:");
    const outcome = await upgrade(vendor, { json: true, apply: false });
    expect(outcome.data).toMatchObject({
      warnings: [expect.objectContaining({ code: "FLOOR_UNCHECKED" })],
    });
  });

  test("--no-bump holds the module back and warns", async () => {
    const vendor = await createOnce();
    const outcome = await upgrade(vendor, { json: true, bump: false });
    expect(outcome.failure).toBeUndefined();
    expect(outcome.data).toMatchObject({
      heldBack: ["vendor"],
      bumpsSkipped: true,
    });
    expect(declaredLib()).toBe(BELOW);
    expect((await readManifest(dir))?.modules.vendor?.version).toBe("0.1.0");
  });
});

describe("anbase add", () => {
  test("a module added over a declared package below its floor raises it", async () => {
    await scaffold(modulesByIds(API));
    setLib(BELOW);
    const code = await addCommand({
      moduleId: "vendor",
      yes: true,
      force: false,
      cwd: dir,
      answers: [],
      modules: [...listBuiltInModules(), vendorModule("0.1.0")],
      exec: fakeExec,
    }).then(outcomeExit);
    expect(code).toBe(0);
    expect(calls).toContainEqual(libBump());
    expect(declaredLib()).toBe(RAISED);
  });

  test("a render of the applied modules that fails still raises the floor", async () => {
    await scaffold([...modulesByIds(API), vendorModule("0.1.0")]);
    setLib(BELOW);
    const extra: Module = {
      id: "extra",
      name: "extra",
      description: "",
      category: "backend",
      version: "0.1.0",
      requires: ["vendor"],
      async apply() {},
    };
    const outcome = await addCommand(
      {
        moduleId: "extra",
        yes: true,
        force: false,
        cwd: dir,
        answers: [],
        modules: [...listBuiltInModules(), vendorModule("0.1.0", false), extra],
        exec: fakeExec,
      },
      { json: true },
    );
    expect(outcome.failure).toBeUndefined();
    expect(calls).toContainEqual(libBump());
    expect(declaredLib()).toBe(RAISED);
  });
});

describe("anbase add, failures and warnings", () => {
  function addVendor(exec: UpgradeExec) {
    return addCommand(
      {
        moduleId: "vendor",
        yes: true,
        force: false,
        cwd: dir,
        answers: [],
        modules: [...listBuiltInModules(), vendorModule("0.1.0")],
        exec,
      },
      { json: true },
    );
  }

  test("FLOOR_UNMET carries every unmet floor as data", async () => {
    await scaffold(modulesByIds(API));
    setLib(BELOW);
    const outcome = await addVendor(silentExec);
    expect(outcome.failure?.code).toBe("FLOOR_UNMET");
    expect(outcome.data).toMatchObject({
      unmetFloors: [
        { workspace: BACKEND, package: LIB, raiseTo: RAISED, reason: REASON },
      ],
    });
  });

  test("a range it cannot compare is a FLOOR_UNCHECKED warning", async () => {
    await scaffold(modulesByIds(API));
    setLib("catalog:");
    const outcome = await addVendor(fakeExec);
    expect(outcome.failure).toBeUndefined();
    expect(outcome.data).toMatchObject({
      warnings: [expect.objectContaining({ code: "FLOOR_UNCHECKED" })],
    });
  });
});

describe("a pinned @anbase package with a floor", () => {
  const KIT = "@anbase/floor-kit";

  /** Generated code imports ^2.0.0; the floor asks for 1.5.0 only. */
  const kitModule: Module = {
    id: "kit",
    name: "kit",
    description: "",
    category: "backend",
    version: "0.1.0",
    requires: ["backend"],
    floors: [{ name: KIT, minimum: "1.5.0", reason: REASON }],
    async apply(ctx) {
      await ctx.bunAdd(BACKEND, [`${KIT}@^2.0.0`]);
    },
  };

  function setKit(range: string): void {
    const path = join(dir, BACKEND, "package.json");
    const pkg = JSON.parse(readFileSync(path, "utf8"));
    pkg.dependencies[KIT] = range;
    writeFileSync(path, `${JSON.stringify(pkg, null, 2)}\n`);
  }

  test("the pin holds the import bump back, never the floor", async () => {
    await scaffold([...modulesByIds(API), kitModule]);
    setKit("^1.0.0");
    const outcome = await upgrade(kitModule, { json: true, pin: [KIT] });
    expect(outcome.failure).toBeUndefined();
    const declared = JSON.parse(
      readFileSync(join(dir, BACKEND, "package.json"), "utf8"),
    ).dependencies[KIT];
    expect(declared).toBe("^1.5.0");
  });
});

describe("floorWorkspaces", () => {
  test("lists every workspace, the root first", async () => {
    await scaffold(modulesByIds(API));
    const listed = await floorWorkspaces(dir);
    expect(listed.workspaces).toContain(".");
    expect(listed.workspaces).toContain(BACKEND);
    expect(listed.warnings).toEqual([]);
  });

  test("falls back to every package.json one or two directories down, with a warning, when the workspaces cannot be listed", async () => {
    writeFileSync(join(dir, "package.json"), "{ not json");
    mkdirSync(join(dir, BACKEND, "node_modules/dep"), { recursive: true });
    writeFileSync(join(dir, BACKEND, "package.json"), "{}");
    writeFileSync(join(dir, BACKEND, "node_modules/dep/package.json"), "{}");
    const listed = await floorWorkspaces(dir);
    expect(listed.workspaces).toEqual([".", BACKEND]);
    expect(listed.warnings).toEqual([
      expect.objectContaining({ code: "FLOOR_WORKSPACES_UNLISTED" }),
    ]);
  });
});

describe("the auth module's floors", () => {
  test("cover better-auth and every plugin it installs", () => {
    const floored = AUTH_PACKAGE_FLOORS.map(({ name }) => name).sort();
    const installed = AUTH_MODULE_EXTERNAL_PACKAGES.map(
      ({ name }) => name,
    ).sort();
    expect(floored).toEqual(installed);
    expect(floored).toContain(BETTER_AUTH_PACKAGE);
  });

  test("never ask for a version outside the range the module installs", () => {
    for (const floor of AUTH_PACKAGE_FLOORS) {
      const installed = AUTH_MODULE_EXTERNAL_PACKAGES.find(
        ({ name }) => name === floor.name,
      );
      expect(installed).toBeDefined();
      expect(Bun.semver.satisfies(floor.minimum, installed?.range ?? "")).toBe(
        true,
      );
    }
  });

  test("the anbase-cli skill's floor table names every one, at its minimum", () => {
    const skill = readFileSync(
      join(
        import.meta.dir,
        "../../../plugins/anbase-kit/skills/anbase-cli/SKILL.md",
      ),
      "utf8",
    );
    const row = skill
      .split("\n")
      .find((line) => line.startsWith("| `auth` | `better-auth`"));
    expect(row).toBeDefined();
    for (const floor of AUTH_PACKAGE_FLOORS) {
      expect(row).toContain(`\`${floor.name}\``);
      expect(row).toContain(`| ${floor.minimum} |`);
    }
  });

  test("are declared on the auth module", () => {
    const [auth] = modulesByIds(["auth"]);
    expect(auth?.floors).toBe(AUTH_PACKAGE_FLOORS);
  });
});
