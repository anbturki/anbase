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
  readManifest,
  run,
  type UpgradeExec,
} from "@anbase/scaffold";
import { addCommand } from "../src/commands/add";
import { doctorCommand } from "../src/commands/doctor";
import { upgradeCommand } from "../src/commands/upgrade";
import { listBuiltInModules, modulesByIds } from "../src/discovery";
import type { BuiltInModuleId } from "../src/module-ids";
import { outcomeExit } from "../src/results/command-io";
import { ANBASE_DEP_VERSIONS } from "../src/versions";

const ELYSIA = "@anbase/elysia";
const BACKEND_PKG = "apps/backend/package.json";
const API: readonly BuiltInModuleId[] = [
  "base",
  "biome",
  "anbase",
  "shared",
  "backend",
];
const OK = { stdout: "", stderr: "", exitCode: 0 };
const noFormat = async () => {};

let dir: string;
let calls: { cwd: string; args: readonly string[] }[];
let logSpy: ReturnType<typeof spyOn<Console, "log">>;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-bump-"));
  calls = [];
  logSpy = spyOn(console, "log").mockImplementation(() => {});
  spyOn(console, "error").mockImplementation(() => {});
  spyOn(console, "warn").mockImplementation(() => {});
  spyOn(process.stdout, "write").mockImplementation(() => true);
  logSpy.mockClear();
});

afterEach(() => {
  mock.restore();
  rmSync(dir, { recursive: true, force: true });
});

/** Writes what `bun add` would declare, in the group that already lists the package. */
const fakeExec: UpgradeExec = async (cmd, args, opts) => {
  const cwd = opts?.cwd ?? dir;
  calls.push({ cwd, args });
  if (cmd !== "bun" || args[0] !== "add") return OK;
  const path = join(cwd, "package.json");
  const pkg = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  const dev = args.includes("-d");
  for (const spec of args.slice(1).filter((a) => !a.startsWith("-"))) {
    const at = spec.indexOf("@", 1);
    const name = spec.slice(0, at);
    const listed = pkg.devDependencies?.[name] ? "devDependencies" : null;
    const field = listed ?? (dev ? "devDependencies" : "dependencies");
    pkg[field] ??= {};
    pkg[field][name] = spec.slice(at + 1);
  }
  writeFileSync(path, `${JSON.stringify(pkg, null, 2)}\n`);
  return OK;
};

async function initApi(): Promise<void> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    log: createLogger({ quiet: true }),
    exec: fakeExec,
  });
  await run(ctx, modulesByIds(API));
  calls = [];
}

/** The project pinned the backend's @anbase/elysia below what this CLI generates against. */
function lowerElysia(range: string): void {
  const path = join(dir, BACKEND_PKG);
  const pkg = JSON.parse(readFileSync(path, "utf8"));
  pkg.dependencies[ELYSIA] = range;
  writeFileSync(path, `${JSON.stringify(pkg, null, 2)}\n`);
}

function declaredElysia(): string {
  return JSON.parse(readFileSync(join(dir, BACKEND_PKG), "utf8")).dependencies[
    ELYSIA
  ];
}

function printed(): string {
  return logSpy.mock.calls.map((call) => call.join(" ")).join("\n");
}

const REQUIRED = ANBASE_DEP_VERSIONS[ELYSIA];
const BELOW = "^0.0.1";
const BACKEND_DIR = () => join(dir, "apps/backend");

interface BumpFlags {
  pin?: string[];
  unpin?: string[];
}

function addWorkers(bump?: boolean, flags: BumpFlags = {}) {
  return addCommand({
    moduleId: "backend-workers",
    yes: true,
    force: false,
    cwd: dir,
    answers: [],
    bump,
    pin: flags.pin,
    unpin: flags.unpin,
    modules: listBuiltInModules(),
    exec: fakeExec,
  }).then(outcomeExit);
}

describe("anbase add raises a range an applied require installs higher", () => {
  test("backend-workers over a backend pinned low bumps @anbase/elysia", async () => {
    await initApi();
    lowerElysia(BELOW);
    expect(await addWorkers()).toBe(0);
    expect(calls).toContainEqual({
      cwd: BACKEND_DIR(),
      args: ["add", `${ELYSIA}@${REQUIRED}`],
    });
    expect(declaredElysia()).toBe(REQUIRED);
  });

  test("--no-bump leaves the range and the plan warns", async () => {
    await initApi();
    lowerElysia(BELOW);
    const stdout = spyOn(process.stdout, "write");
    expect(await addWorkers(false)).toBe(0);
    expect(declaredElysia()).toBe(BELOW);
    const written = stdout.mock.calls.map((call) => String(call[0])).join("");
    expect(written).toContain(`${ELYSIA} ${BELOW} -> ${REQUIRED}`);
    expect(written).toContain("--no-bump");
  });

  test("a range already at or above the minimum is never touched", async () => {
    await initApi();
    lowerElysia("^99.0.0");
    expect(await addWorkers()).toBe(0);
    expect(declaredElysia()).toBe("^99.0.0");
  });

  test("workspace:* is left alone", async () => {
    await initApi();
    lowerElysia("workspace:*");
    expect(await addWorkers()).toBe(0);
    expect(declaredElysia()).toBe("workspace:*");
  });
});

function upgradeApi(
  bump?: boolean,
  flags: BumpFlags & { apply?: boolean } = {},
) {
  return upgradeCommand({
    moduleIds: [],
    apply: flags.apply ?? true,
    pin: flags.pin,
    unpin: flags.unpin,
    adopt: [],
    keep: [],
    take: [],
    answers: [],
    assumeDefaults: false,
    bump,
    cwd: dir,
    modules: listBuiltInModules(),
    format: noFormat,
    formatWritten: noFormat,
    exec: fakeExec,
  }).then(outcomeExit);
}

describe("anbase upgrade --apply raises ranges below the render's", () => {
  test("lists and runs the bump", async () => {
    await initApi();
    lowerElysia(BELOW);
    expect(await upgradeApi()).toBe(0);
    expect(printed()).toContain(`${ELYSIA} ${BELOW} -> ${REQUIRED}`);
    expect(calls).toContainEqual({
      cwd: BACKEND_DIR(),
      args: ["add", `${ELYSIA}@${REQUIRED}`],
    });
    expect(declaredElysia()).toBe(REQUIRED);
  });

  test("--no-bump warns and keeps the range", async () => {
    await initApi();
    lowerElysia(BELOW);
    expect(await upgradeApi(false)).toBe(0);
    expect(printed()).toContain("--no-bump");
    expect(declaredElysia()).toBe(BELOW);
  });
});

describe("anbase doctor", () => {
  test("reports a member below a module's minimum and exits 1", async () => {
    await initApi();
    lowerElysia(BELOW);
    const code = await doctorCommand({
      cwd: dir,
      modules: listBuiltInModules(),
    });
    expect(code).toBe(1);
    expect(printed()).toContain(`${ELYSIA} ${BELOW} -> ${REQUIRED}`);
    expect(printed()).toContain("(backend)");
  });

  test("exits 0 when every range reaches the minimum", async () => {
    await initApi();
    const code = await doctorCommand({
      cwd: dir,
      modules: listBuiltInModules(),
    });
    expect(code).toBe(0);
    expect((await readManifest(dir))?.modules.backend).toBeDefined();
  });
});

async function pins(): Promise<string[] | undefined> {
  return (await readManifest(dir))?.pinned;
}

describe("a pinned package keeps its range", () => {
  test("add --pin records the pin and leaves the range", async () => {
    await initApi();
    lowerElysia(BELOW);
    expect(await addWorkers(undefined, { pin: [ELYSIA] })).toBe(0);
    expect(declaredElysia()).toBe(BELOW);
    expect(await pins()).toEqual([ELYSIA]);
  });

  test("upgrade honours a recorded pin, and --unpin lets the bump run", async () => {
    await initApi();
    lowerElysia(BELOW);
    expect(await upgradeApi(undefined, { pin: [ELYSIA] })).toBe(0);
    expect(declaredElysia()).toBe(BELOW);
    expect(printed()).toContain("1 pinned range(s)");

    expect(await upgradeApi()).toBe(0);
    expect(declaredElysia()).toBe(BELOW);

    expect(await upgradeApi(undefined, { unpin: [ELYSIA] })).toBe(0);
    expect(declaredElysia()).toBe(REQUIRED);
    expect(await pins()).toBeUndefined();
  });

  test("a dry run with --pin records nothing", async () => {
    await initApi();
    expect(await upgradeApi(undefined, { pin: [ELYSIA], apply: false })).toBe(
      0,
    );
    expect(printed()).toContain(`Pinned packages --apply records: ${ELYSIA}`);
    expect(await pins()).toBeUndefined();
  });

  test("doctor warns about a pinned range but exits 0", async () => {
    await initApi();
    lowerElysia(BELOW);
    expect(await upgradeApi(undefined, { pin: [ELYSIA] })).toBe(0);
    logSpy.mockClear();
    const code = await doctorCommand({
      cwd: dir,
      modules: listBuiltInModules(),
    });
    expect(code).toBe(0);
    expect(printed()).toContain("1 pinned range(s)");
    expect(printed()).toContain(`${ELYSIA} ${BELOW} -> ${REQUIRED}`);
  });

  test("--pin outside @anbase is refused before anything is written", async () => {
    await initApi();
    const before = readFileSync(join(dir, ".anbase/manifest.json"), "utf8");
    expect(await upgradeApi(undefined, { pin: ["zod"] })).toBe(2);
    expect(await addWorkers(undefined, { pin: ["@anbase/"] })).toBe(2);
    expect(readFileSync(join(dir, ".anbase/manifest.json"), "utf8")).toBe(
      before,
    );
  });
});

describe("a pin holds against a module's own bun add", () => {
  const LOGGER = "@anbase/logger";

  test("add email --pin keeps the backend's @anbase/logger range", async () => {
    await initApi();
    const path = join(dir, BACKEND_PKG);
    const pkg = JSON.parse(readFileSync(path, "utf8"));
    pkg.dependencies[LOGGER] = BELOW;
    writeFileSync(path, `${JSON.stringify(pkg, null, 2)}\n`);

    const code = await addCommand({
      moduleId: "email",
      yes: true,
      force: false,
      cwd: dir,
      answers: [],
      pin: [LOGGER],
      modules: listBuiltInModules(),
      exec: fakeExec,
    }).then(outcomeExit);

    expect(code).toBe(0);
    const added = calls.flatMap((call) => call.args);
    expect(added.some((arg) => arg.startsWith(`${LOGGER}@`))).toBe(false);
    expect(JSON.parse(readFileSync(path, "utf8")).dependencies[LOGGER]).toBe(
      BELOW,
    );
    expect(await pins()).toEqual([LOGGER]);
  });
});
