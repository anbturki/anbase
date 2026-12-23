import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCtx, createLogger, type Module, run } from "@anbase/scaffold";
import { upgradeCommand } from "../src/commands/upgrade";
import { outcomeExit } from "../src/results/command-io";

const ENV = ".env.example";
const OK = { stdout: "", stderr: "", exitCode: 0 };
const noFormat = async () => {};

let dir: string;
let logSpy: ReturnType<typeof spyOn<Console, "log">>;
let errorSpy: ReturnType<typeof spyOn<Console, "error">>;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-resolutions-"));
  logSpy = spyOn(console, "log").mockImplementation(() => {});
  errorSpy = spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function originsModule(version: string, origins: string): Module {
  return {
    id: "shared",
    name: "shared",
    description: "",
    category: "shared",
    version,
    async apply(ctx) {
      await ctx.addEnv({
        TRUSTED_ORIGINS: { description: "origins", value: origins },
      });
    },
  };
}

const NEW = originsModule("0.2.0", "http://localhost:3900");

async function scaffoldOld(): Promise<void> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    log: createLogger({ quiet: true }),
  });
  await run(ctx, [originsModule("0.1.0", "")]);
}

function upgrade(flags: { apply?: boolean; keep?: string[]; take?: string[] }) {
  return upgradeCommand({
    moduleIds: [],
    apply: flags.apply ?? false,
    adopt: [],
    keep: flags.keep ?? [],
    take: flags.take ?? [],
    answers: [],
    assumeDefaults: false,
    cwd: dir,
    modules: [NEW],
    format: noFormat,
    formatWritten: noFormat,
    exec: async () => OK,
  }).then(outcomeExit);
}

function printed(spy: typeof logSpy): string {
  return spy.mock.calls.map((call) => call.join(" ")).join("\n");
}

describe("upgrade --keep and --take", () => {
  test("a first-upgrade conflict blocks --apply and names both flags", async () => {
    await scaffoldOld();
    expect(await upgrade({ apply: true })).toBe(1);
    expect(printed(logSpy)).toContain(
      'TRUSTED_ORIGINS: local "", anbase "http://localhost:3900"',
    );
    expect(printed(errorSpy)).toContain("--take <path>");
  });

  test("--take <path>:<key> takes anbase's value", async () => {
    await scaffoldOld();
    expect(
      await upgrade({ apply: true, take: [`${ENV}:TRUSTED_ORIGINS`] }),
    ).toBe(0);
    expect(printed(logSpy)).toContain("taken");
    expect(readFileSync(join(dir, ENV), "utf8")).toContain(
      "TRUSTED_ORIGINS=http://localhost:3900",
    );
  });

  test("--keep, then the next upgrade offers the new value as an update", async () => {
    await scaffoldOld();
    expect(await upgrade({ apply: true, keep: [ENV] })).toBe(0);
    logSpy.mockClear();
    expect(await upgrade({})).toBe(0);
    expect(printed(logSpy)).toContain(
      '~ TRUSTED_ORIGINS: local "", anbase "http://localhost:3900"',
    );
  });

  test("a target that settles nothing is a usage error (exit 2)", async () => {
    await scaffoldOld();
    expect(await upgrade({ take: [`${ENV}:NOPE`] })).toBe(2);
    expect(printed(errorSpy)).toContain(`--take ${ENV}:NOPE`);
  });

  test("one target named by both flags exits 2 before planning", async () => {
    await scaffoldOld();
    expect(await upgrade({ keep: [ENV], take: [ENV] })).toBe(2);
    expect(printed(errorSpy)).toContain("both --keep and --take");
  });
});
