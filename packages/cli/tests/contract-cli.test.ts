import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CLI_VERSION } from "../src/cli-version";

const CLI = join(import.meta.dir, "../src/index.ts");

interface Run {
  stdout: string;
  stderr: string;
  exit: number;
}

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-contract-"));
  writeFileSync(join(dir, "package.json"), "{}\n");
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function cli(args: readonly string[]): Promise<Run> {
  const proc = Bun.spawn(["bun", CLI, ...args], {
    cwd: dir,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exit] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { stdout, stderr, exit };
}

function onlyEnvelope(run: Run): unknown {
  const lines = run.stdout.split("\n").filter((line) => line !== "");
  expect(lines).toHaveLength(1);
  return JSON.parse(lines[0] ?? "");
}

describe("--json prints exactly one envelope on stdout", () => {
  test("an unknown command", async () => {
    const run = await cli(["foo", "--json"]);
    expect(run.exit).toBe(2);
    expect(onlyEnvelope(run)).toEqual({
      v: 1,
      ok: false,
      error: {
        code: "UNKNOWN_COMMAND",
        message: "Unknown command: foo",
        next: [{ command: "anbase --help", when: "to list the commands" }],
      },
    });
  });

  test("an unknown flag is refused before --json is, with a suggestion", async () => {
    const run = await cli(["add", "--dryrun", "--json"]);
    expect(run.exit).toBe(2);
    expect(onlyEnvelope(run)).toMatchObject({
      command: "add",
      error: {
        code: "UNKNOWN_FLAG",
        param: "--dryrun",
        suggestion: "--dry-run",
        next: [{ command: "anbase add --help", when: "for usage" }],
      },
    });
  });

  test("a command outside a project fails as data and writes nothing", async () => {
    const before = readdirSync(dir);
    const run = await cli(["add", "turborepo", "--dry-run", "--json"]);
    expect(run.exit).toBe(1);
    expect(onlyEnvelope(run)).toMatchObject({
      v: 1,
      ok: false,
      command: "add",
      error: { code: "NOT_A_PROJECT" },
    });
    expect(readdirSync(dir)).toEqual(before);
  });

  test("a value flag with no value", async () => {
    const run = await cli(["upgrade", "--cwd", "--json"]);
    expect(run.exit).toBe(2);
    expect(onlyEnvelope(run)).toMatchObject({
      command: "upgrade",
      error: {
        code: "MISSING_FLAG_VALUE",
        param: "--cwd",
        missing: [{ flag: "--cwd" }],
      },
    });
  });

  test("a strict command's unknown flag; the global flags are accepted", async () => {
    const run = await cli(["eject", "@anbase/logger", "--dryrun", "--json"]);
    expect(run.exit).toBe(2);
    expect(onlyEnvelope(run)).toMatchObject({
      command: "eject",
      error: { code: "UNKNOWN_FLAG", param: "--dryrun" },
    });
    const accepted = await cli([
      "eject",
      "@anbase/logger",
      "--no-input",
      "--json",
    ]);
    expect(onlyEnvelope(accepted)).toMatchObject({
      command: "eject",
      error: { code: "EJECT_FAILED" },
    });
  });

  test("--version succeeds with the version as data", async () => {
    const run = await cli(["--version", "--json"]);
    expect(run.exit).toBe(0);
    expect(onlyEnvelope(run)).toEqual({
      v: 1,
      ok: true,
      command: "version",
      data: { version: CLI_VERSION },
    });
  });

  test("--help returns every command's usage line as data", async () => {
    const run = await cli(["--help", "--json"]);
    expect(run.exit).toBe(0);
    expect(onlyEnvelope(run)).toMatchObject({
      ok: true,
      command: "help",
      data: {
        commands: expect.arrayContaining([
          {
            command: "add",
            usage: expect.stringContaining("anbase add <module-id|package>"),
          },
        ]),
      },
    });
  });
});

describe("usage errors exit 2 in human mode", () => {
  test.each([
    { args: ["foo"], text: "Unknown command: foo" },
    { args: ["init", "app", "--preset", "nope"], text: "Unknown preset: nope" },
    { args: ["component", "remove"], text: "Unknown component action: remove" },
    { args: ["list", "--frce"], text: "list does not accept --frce" },
    {
      args: ["doctor", "--dry-run=yes"],
      text: "doctor does not accept --dry-run",
    },
  ])("$args", async ({ args, text }) => {
    const run = await cli(args);
    expect(run.exit).toBe(2);
    expect(run.stdout).toBe("");
    expect(run.stderr).toContain(text);
  });
});
