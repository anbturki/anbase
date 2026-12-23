import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scanArgv } from "../src/argv";
import {
  COMMAND_FLAGS,
  FLAG_KIND,
  type FlagCommand,
} from "../src/commands/accepted-flags";
import { initCommand } from "../src/commands/init";
import { CliError } from "../src/contract/cli-error";
import { CLI_COMMANDS } from "../src/contract/commands";
import { checkCommandFlags } from "../src/flags/parse";

const CLI = join(import.meta.dir, "../src/index.ts");

function missingOf(args: readonly string[], command: FlagCommand): unknown {
  try {
    checkCommandFlags(scanArgv(args), command, "usage");
  } catch (err) {
    if (err instanceof CliError && err.code === "MISSING_FLAG_VALUE") {
      return err.missing;
    }
    throw err;
  }
  return [];
}

const VALUE_FLAG_CASES = CLI_COMMANDS.flatMap((command) =>
  Object.entries(COMMAND_FLAGS[command])
    .filter(([, spec]) => spec.type === FLAG_KIND.string)
    .map(([flag]) => ({ command, flag })),
);

describe("a value flag with no value is a usage error", () => {
  test.each(VALUE_FLAG_CASES)(
    "$command --$flag with no value is missing",
    ({ command, flag }) => {
      const missing = [{ flag: `--${flag}` }];
      expect(missingOf([command, `--${flag}`], command)).toEqual(missing);
      expect(missingOf([command, `--${flag}`, "--json"], command)).toEqual(
        missing,
      );
      expect(missingOf([command, `--${flag}=`], command)).toEqual(missing);
    },
  );

  test("a bare repeat is caught even when a later one has a value", () => {
    expect(
      missingOf(["init", "--answer", "--answer", "a.b=c"], "init"),
    ).toEqual([{ flag: "--answer" }]);
  });

  test("flags given values, and switches, pass", () => {
    expect(
      missingOf(
        [
          "init",
          "app",
          "--scope",
          "@app",
          "--answer=a.b=c",
          "--yes",
          "--force",
        ],
        "init",
      ),
    ).toEqual([]);
  });

  test("a value starting with a dash is given with =", () => {
    expect(missingOf(["upstream", "--title=-draft"], "upstream")).toEqual([]);
  });
});

describe("the CLI refuses a value flag with no value before running", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "anbase-cli-flags-"));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const cases: { args: string[] }[] = [
    { args: ["init", "app", "--preset", "empty", "--yes", "--scope"] },
    { args: ["add", "db", "--answer"] },
    { args: ["upgrade", "--cwd"] },
    { args: ["upgrade", "--scope", "--apply"] },
    { args: ["remove", "db", "--cwd="] },
  ];
  test.each(cases)("$args exits 2 with a usage error", async ({ args }) => {
    const proc = Bun.spawn(["bun", CLI, ...args], {
      cwd: dir,
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stderr, code] = await Promise.all([
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    expect(code).toBe(2);
    expect(stderr).toContain("needs a value");
    expect(existsSync(join(dir, "app"))).toBe(false);
  });
});

describe("init --scope is validated", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "anbase-cli-init-scope-"));
    spyOn(console, "log").mockImplementation(() => {});
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test.each(["globex", "@Globex", "@", "@a/b"])(
    "%p is refused and nothing is created",
    async (scope) => {
      const code = await initCommand({
        appName: "app",
        preset: "empty",
        scope,
        yes: true,
        force: false,
        cwd: dir,
        answers: [],
      });
      expect(code).toBe(2);
      expect(existsSync(join(dir, "app"))).toBe(false);
    },
  );
});
