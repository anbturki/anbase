import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createCtx,
  createLogger,
  type EnvVar,
  type Module,
  run,
} from "@anbase/scaffold";
import { upgradeCommand } from "../src/commands/upgrade";
import { outcomeExit } from "../src/results/command-io";

const ENV = ".env.example";
const OK = { stdout: "", stderr: "", exitCode: 0 };
const noFormat = async () => {};

let dir: string;
let logSpy: ReturnType<typeof spyOn<Console, "log">>;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-removed-keys-"));
  logSpy = spyOn(console, "log").mockImplementation(() => {});
  spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function envModule(version: string, legacy: boolean): Module {
  return {
    id: "shared",
    name: "shared",
    description: "",
    category: "shared",
    version,
    async apply(ctx) {
      const vars: Record<string, EnvVar> = {
        API_URL: { description: "api", value: "http://localhost:3901" },
      };
      if (legacy) vars.LEGACY = { description: "legacy", value: "x" };
      await ctx.addEnv(vars);
    },
  };
}

const OLD = envModule("0.1.0", true);
const NEW = envModule("0.2.0", false);

async function scaffoldOld(): Promise<void> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    log: createLogger({ quiet: true }),
  });
  await run(ctx, [OLD]);
}

function upgrade(module: Module, flags: { apply?: boolean; take?: string[] }) {
  return upgradeCommand({
    moduleIds: [],
    apply: flags.apply ?? false,
    adopt: [],
    keep: [],
    take: flags.take ?? [],
    answers: [],
    assumeDefaults: false,
    cwd: dir,
    modules: [module],
    format: noFormat,
    formatWritten: noFormat,
    exec: async () => OK,
  }).then(outcomeExit);
}

function printed(): string {
  return logSpy.mock.calls.map((call) => call.join(" ")).join("\n");
}

/** The old template applied once, so the file has a stored ancestor. */
async function scaffoldWithBase(): Promise<void> {
  await scaffoldOld();
  expect(await upgrade(OLD, { apply: true })).toBe(0);
  logSpy.mockClear();
}

describe("upgrade reports keys the template removed", () => {
  test("an unedited key is listed as removed and --apply removes it", async () => {
    await scaffoldWithBase();
    expect(await upgrade(NEW, {})).toBe(0);
    expect(printed()).toContain('- LEGACY: local "x", anbase removes it');

    expect(await upgrade(NEW, { apply: true })).toBe(0);
    expect(readFileSync(join(dir, ENV), "utf8")).not.toContain("LEGACY");
  });

  test("an edited key is a conflict that --take settles", async () => {
    await scaffoldWithBase();
    const env = readFileSync(join(dir, ENV), "utf8");
    writeFileSync(join(dir, ENV), env.replace("LEGACY=x", "LEGACY=mine"));

    expect(await upgrade(NEW, { apply: true })).toBe(1);
    expect(printed()).toContain('! LEGACY: local "mine", anbase removes it');

    expect(await upgrade(NEW, { apply: true, take: [`${ENV}:LEGACY`] })).toBe(
      0,
    );
    expect(readFileSync(join(dir, ENV), "utf8")).not.toContain("LEGACY");
  });
});
