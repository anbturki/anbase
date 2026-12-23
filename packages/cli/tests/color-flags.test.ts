import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  configureColors,
  createColors,
  createCtx,
  createLogger,
  type Module,
  run,
} from "@anbase/scaffold";

const CLI = join(import.meta.dir, "../src/index.ts");
const ESCAPE = "\u001b[";

async function list(
  flags: readonly string[],
  env: Record<string, string> = {},
): Promise<{ stdout: string; exit: number }> {
  const proc = Bun.spawn(["bun", CLI, "list", ...flags], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", ...env },
  });
  const [stdout, exit] = await Promise.all([
    new Response(proc.stdout).text(),
    proc.exited,
  ]);
  return { stdout, exit };
}

describe("--color and --no-color", () => {
  test("piped with nothing set, output is plain", async () => {
    const run = await list([]);
    expect(run.exit).toBe(0);
    expect(run.stdout).not.toContain(ESCAPE);
  });

  test("--color colours piped output", async () => {
    const run = await list(["--color"]);
    expect(run.exit).toBe(0);
    expect(run.stdout).toContain(`${ESCAPE}1m`);
  });

  test("--color=true colours piped output, as --color does", async () => {
    const run = await list(["--color=true"]);
    expect(run.exit).toBe(0);
    expect(run.stdout).toContain(`${ESCAPE}1m`);
  });

  test("--no-color=true turns colour off under FORCE_COLOR", async () => {
    const run = await list(["--no-color=true"], { FORCE_COLOR: "1" });
    expect(run.exit).toBe(0);
    expect(run.stdout).not.toContain(ESCAPE);
  });

  test("FORCE_COLOR alone still colours piped output", async () => {
    const run = await list([], { FORCE_COLOR: "1" });
    expect(run.exit).toBe(0);
    expect(run.stdout).toContain(`${ESCAPE}1m`);
  });

  test("help is coloured by the parsed flag too", async () => {
    const run = await list(["--help", "--color=true"]);
    expect(run.exit).toBe(0);
    expect(run.stdout).toContain(`${ESCAPE}1manbase`);
  });

  test("--no-color wins over FORCE_COLOR and --color", async () => {
    const run = await list(["--color", "--no-color"], { FORCE_COLOR: "1" });
    expect(run.exit).toBe(0);
    expect(run.stdout).not.toContain(ESCAPE);
  });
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

describe("colour decided after the upgrade report loads", () => {
  let dir: string | undefined;

  afterEach(() => {
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  });

  test("change marks and resolution words follow configureColors", async () => {
    configureColors(false);
    const { upgradeCommand } = await import("../src/commands/upgrade");
    dir = mkdtempSync(join(tmpdir(), "anbase-cli-color-upgrade-"));
    const ctx = await createCtx({
      cwd: dir,
      scope: "@demo",
      appName: "demo",
      preset: "api",
      log: createLogger({ quiet: true }),
    });
    await run(ctx, [originsModule("0.1.0", "")]);

    configureColors(true);
    const logSpy = spyOn(console, "log").mockImplementation(() => {});
    const noFormat = async () => {};
    let printed = "";
    try {
      await upgradeCommand({
        moduleIds: [],
        apply: false,
        adopt: [],
        keep: [],
        take: [".env.example:TRUSTED_ORIGINS"],
        answers: [],
        assumeDefaults: false,
        cwd: dir,
        modules: [originsModule("0.2.0", "http://localhost:3900")],
        format: noFormat,
        formatWritten: noFormat,
        exec: async () => ({ stdout: "", stderr: "", exitCode: 0 }),
      });
      printed = logSpy.mock.calls.map((call) => call.join(" ")).join("\n");
    } finally {
      logSpy.mockRestore();
      configureColors(false);
    }
    const on = createColors(true);
    expect(printed).toContain(`${on.red("!")} TRUSTED_ORIGINS`);
    expect(printed).toContain(on.green("taken"));
  });
});
