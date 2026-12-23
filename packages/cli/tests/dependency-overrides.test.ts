import {
  afterEach,
  beforeEach,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createCtx,
  createLogger,
  MANIFEST_PATH,
  run,
  type UpgradeExec,
} from "@anbase/scaffold";
import { type AddOptions, addCommand } from "../src/commands/add";
import { initOutcome } from "../src/commands/init";
import { CLI_ERROR_CODE } from "../src/contract/codes";
import type { CommandIo } from "../src/contract/command-outcome";
import { listBuiltInModules, modulesByIds } from "../src/discovery";
import { add as mcpAdd, init as mcpInit } from "../src/mcp/operations/project";
import { EXTERNAL_PACKAGE_RANGES } from "../src/modules/external-packages";
import { outcomeExit } from "../src/results/command-io";
import type { InitData } from "../src/results/init";

const JSON_IO: CommandIo = { json: true };
const OK = { stdout: "", stderr: "", exitCode: 0 };
const TURBO_OVERRIDE = "turbo@^2.12.0";
const TYPESCRIPT_OVERRIDE = "typescript@^7.0.0";

let dir: string;
let installs: string[];

const recording: UpgradeExec = async (cmd, args) => {
  installs.push([cmd, ...args].join(" "));
  return OK;
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-dependency-"));
  installs = [];
  spyOn(process.stdout, "write").mockImplementation(() => true);
  spyOn(console, "log").mockImplementation(() => {});
  spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  mock.restore();
  rmSync(dir, { recursive: true, force: true });
});

async function scaffold(): Promise<void> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "empty",
    log: createLogger({ quiet: true }),
    exec: async () => OK,
  });
  await run(ctx, modulesByIds(["base", "biome"]));
}

function addTurbo(extra: Partial<AddOptions> = {}) {
  return addCommand(
    {
      moduleId: "turborepo",
      yes: true,
      force: false,
      cwd: dir,
      answers: [],
      modules: listBuiltInModules(),
      exec: recording,
      ...extra,
    },
    JSON_IO,
  );
}

function declareTurbo(range: string): void {
  const path = join(dir, "package.json");
  const pkg = JSON.parse(readFileSync(path, "utf8"));
  pkg.devDependencies = { ...pkg.devDependencies, turbo: range };
  writeFileSync(path, `${JSON.stringify(pkg, null, 2)}\n`);
}

function turboInstalls(): string[] {
  return installs.filter((line) => line.includes("turbo@"));
}

describe("add --dependency", () => {
  test("installs anbase's range without the flag", async () => {
    await scaffold();
    expect(await addTurbo().then(outcomeExit)).toBe(0);
    expect(turboInstalls()).toEqual([
      `bun add -d turbo@${EXTERNAL_PACKAGE_RANGES.turbo}`,
    ]);
  });

  test("installs the named range in place of anbase's", async () => {
    await scaffold();
    const outcome = await addTurbo({ dependencies: [TURBO_OVERRIDE] });
    expect(outcome.failure).toBeUndefined();
    expect(turboInstalls()).toEqual([`bun add -d ${TURBO_OVERRIDE}`]);
  });

  test("a dry run plans the override and installs nothing", async () => {
    await scaffold();
    const outcome = await addTurbo({
      dependencies: [TURBO_OVERRIDE],
      dryRun: true,
    });
    expect(outcome.data).toMatchObject({
      installs: [{ workspace: ".", dev: true, specs: [TURBO_OVERRIDE] }],
    });
    expect(installs).toEqual([]);
  });

  test("moves a range the project declares only when the flag names it", async () => {
    await scaffold();
    declareTurbo("^2.0.0");
    expect(await addTurbo({ dryRun: true })).not.toMatchObject({
      data: { installs: [{ specs: [expect.stringContaining("turbo@")] }] },
    });
    const outcome = await addTurbo({
      dependencies: [TURBO_OVERRIDE],
      dryRun: true,
    });
    expect(outcome.data).toMatchObject({
      installs: [{ specs: [TURBO_OVERRIDE] }],
    });
  });

  test.each([
    ["a package the run does not install", "zod@^4.6.5"],
    ["a tag in place of a range", "turbo@latest"],
    ["a union", "turbo@^2.11.3 || ^3.0.0"],
  ])("refuses %s, writing nothing", async (_case, override) => {
    await scaffold();
    const before = readFileSync(join(dir, MANIFEST_PATH), "utf8");
    const outcome = await addTurbo({ dependencies: [override] });
    expect(outcome.failure).toMatchObject({
      code: CLI_ERROR_CODE.INVALID_FLAG_VALUE,
      param: "--dependency",
    });
    expect(outcome.failure?.hint).toContain("(turbo)");
    expect(outcomeExit(outcome)).toBe(2);
    expect(installs).toEqual([]);
    expect(readFileSync(join(dir, MANIFEST_PATH), "utf8")).toBe(before);
  });

  test("refuses a package named twice", async () => {
    await scaffold();
    const outcome = await addTurbo({
      dependencies: [TURBO_OVERRIDE, `turbo@${EXTERNAL_PACKAGE_RANGES.turbo}`],
    });
    expect(outcome.failure?.code).toBe(CLI_ERROR_CODE.INVALID_FLAG_VALUE);
  });

  test("refuses a module the project already has unless it is forced", async () => {
    await scaffold();
    const base = { moduleId: "base", dryRun: true };
    const refused = await addTurbo({
      ...base,
      dependencies: [TYPESCRIPT_OVERRIDE],
    });
    expect(refused.failure?.code).toBe(CLI_ERROR_CODE.INVALID_FLAG_VALUE);
    const forced = await addTurbo({
      ...base,
      force: true,
      dependencies: [TYPESCRIPT_OVERRIDE],
    });
    expect(forced.failure).toBeUndefined();
    expect(forced.data).toMatchObject({
      installs: [{ specs: expect.arrayContaining([TYPESCRIPT_OVERRIDE]) }],
    });
  });
});

function plannedSpecs(data: InitData): string[] {
  if (!("installs" in data)) return [];
  return data.installs.flatMap((install) => install.specs);
}

describe("init --dependency", () => {
  function init(dependencies: readonly string[]) {
    return initOutcome(
      {
        appName: "app",
        preset: "empty",
        scope: undefined,
        yes: true,
        force: false,
        cwd: dir,
        answers: [],
        dependencies,
        dryRun: true,
      },
      JSON_IO,
    );
  }

  test("plans the named range in place of anbase's", async () => {
    const outcome = await init([TYPESCRIPT_OVERRIDE]);
    expect(outcome.failure).toBeUndefined();
    const specs = plannedSpecs(outcome.data);
    expect(specs).toContain(TYPESCRIPT_OVERRIDE);
    expect(specs).not.toContain(
      `typescript@${EXTERNAL_PACKAGE_RANGES.typescript}`,
    );
  });

  test("refuses a package the preset does not install", async () => {
    const outcome = await init(["turbo@^2.12.0"]);
    expect(outcome.failure).toMatchObject({
      code: CLI_ERROR_CODE.INVALID_FLAG_VALUE,
      param: "--dependency",
    });
    expect(outcomeExit(outcome)).toBe(2);
  });

  test("refuses biome: its generated config does not follow a version override", async () => {
    const outcome = await init(["@biomejs/biome@^2.4.0"]);
    expect(outcome.failure).toMatchObject({
      code: CLI_ERROR_CODE.INVALID_FLAG_VALUE,
      param: "--dependency",
    });
    expect(outcomeExit(outcome)).toBe(2);
  });

  test("refuses a range padded with whitespace, which would reach bun add untrimmed", async () => {
    const outcome = await init(["typescript@ ^7.0.0 "]);
    expect(outcome.failure).toMatchObject({
      code: CLI_ERROR_CODE.INVALID_FLAG_VALUE,
      param: "--dependency",
    });
    expect(outcomeExit(outcome)).toBe(2);
  });
});

describe("the init and add MCP operations", () => {
  test("init's dependencies become repeated --dependency flags", () => {
    const line = mcpInit.argv({
      appName: "app",
      preset: "empty",
      dependencies: [TYPESCRIPT_OVERRIDE, TURBO_OVERRIDE],
    });
    expect(line.flags).toEqual(
      expect.arrayContaining([
        `--dependency=${TYPESCRIPT_OVERRIDE}`,
        `--dependency=${TURBO_OVERRIDE}`,
      ]),
    );
  });

  test("add's dependencies become repeated --dependency flags", () => {
    const line = mcpAdd.argv({
      module: "turborepo",
      dependencies: [TURBO_OVERRIDE],
    });
    expect(line.flags).toEqual(
      expect.arrayContaining([`--dependency=${TURBO_OVERRIDE}`]),
    );
  });
});
