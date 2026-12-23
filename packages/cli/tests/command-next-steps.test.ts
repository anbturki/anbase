import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  INSTALL_COMMAND,
  type Module,
  ModuleApplyError,
  ModuleHookError,
  ModuleRevertError,
  newManifest,
  uninstallArgs,
  writeManifest,
} from "@anbase/scaffold";
import { applyFailure } from "../src/commands/add-failures";
import { revertFailure } from "../src/commands/remove-report";
import { CLI_COMMAND } from "../src/contract/commands";
import { COMMAND_USAGE } from "../src/flags/usage";
import { countEach } from "../src/results/plan-parts";
import { formatRemoveDryRun, uninstallsOf } from "../src/results/remove";

const CLI = join(import.meta.dir, "../src/index.ts");
const JSON_IO = { json: true };
const MODULE: Module = {
  id: "extra",
  name: "extra",
  description: "x",
  category: "devops",
  version: "1.0.0",
  apply: async () => {},
};

let dir: string;
let runDir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-next-steps-"));
  runDir = realpathSync(dir);
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function cliJson(args: readonly string[]): Promise<{
  exit: number;
  envelope: { error?: Record<string, unknown> };
}> {
  const proc = Bun.spawn(["bun", CLI, ...args, "--json"], {
    cwd: dir,
    stdout: "pipe",
    stderr: "pipe",
    stdin: "ignore",
  });
  const stdout = await new Response(proc.stdout).text();
  return { exit: await proc.exited, envelope: JSON.parse(stdout) };
}

describe("a missing positional has one shape on every command", () => {
  const cases = [
    { args: ["add"], argument: "module-id", usage: COMMAND_USAGE.add },
    { args: ["remove"], argument: "module-id", usage: COMMAND_USAGE.remove },
    {
      args: ["generate", "package"],
      argument: "name",
      usage: COMMAND_USAGE[CLI_COMMAND.generate],
    },
    {
      args: ["component", "add"],
      argument: "name...",
      usage: COMMAND_USAGE[CLI_COMMAND.component],
    },
  ] as const;

  test.each([...cases])("$args", async ({ args, argument, usage }) => {
    const { exit, envelope } = await cliJson(args);
    expect(exit).toBe(2);
    expect(envelope.error).toMatchObject({
      code: "INPUT_REQUIRED",
      param: `<${argument}>`,
      missing: [{ flag: `<${argument}>` }],
      next: [{ command: usage, cwd: runDir }],
    });
  });

  test("each usage the error names is the full one help prints", () => {
    expect(COMMAND_USAGE.add).toContain("--dry-run");
    expect(COMMAND_USAGE.remove).toContain("--seeded");
    expect(COMMAND_USAGE[CLI_COMMAND.generate]).toContain("--detail");
    expect(COMMAND_USAGE[CLI_COMMAND.component]).toContain("--dependency");
  });
});

describe("next steps run unattended", () => {
  test("a failed add is re-run with --yes", () => {
    const err = new ModuleApplyError("extra", "1.0.0", new Error("boom"));
    expect(applyFailure(err, MODULE, JSON_IO, "/project")?.next).toEqual([
      {
        command: "anbase add extra --yes",
        cwd: "/project",
        when: "after fixing the cause",
      },
    ]);
  });

  test("an observer's unfinished wiring is redone with --force --yes", () => {
    const err = new ModuleHookError(
      "turborepo",
      "extra",
      "onSiblingApplied",
      new Error("boom"),
    );
    expect(applyFailure(err, MODULE, JSON_IO, "/project")?.next).toEqual([
      {
        command: "anbase add turborepo --force --yes",
        cwd: "/project",
        when: "after fixing the cause",
      },
    ]);
  });

  test("a failed remove is re-run with --yes", () => {
    const err = new ModuleRevertError("extra", "1.0.0", new Error("boom"));
    expect(revertFailure(JSON_IO, err, "extra", "/project")?.next).toEqual([
      {
        command: "anbase remove extra --yes",
        cwd: "/project",
        when: "after fixing the cause",
      },
    ]);
  });
});

describe("next steps carry the directory the command ran in", () => {
  test("an unknown module names anbase list, run in --cwd", async () => {
    const project = join(dir, "project");
    mkdirSync(project);
    const manifest = newManifest({
      scope: "@p",
      appName: "p",
      preset: "empty",
    });
    await writeManifest(project, manifest);
    const { exit, envelope } = await cliJson([
      "add",
      "nonexist",
      "--cwd",
      project,
    ]);
    expect(exit).toBe(1);
    expect(envelope.error).toMatchObject({
      code: "UNKNOWN_MODULE",
      next: [{ command: "anbase list", cwd: project }],
    });
  });

  test("no project: init runs unattended, in --cwd", async () => {
    const empty = join(dir, "empty");
    mkdirSync(empty);
    const { exit, envelope } = await cliJson([
      "add",
      "nonexist",
      "--cwd",
      empty,
    ]);
    expect(exit).toBe(1);
    expect(envelope.error).toMatchObject({
      code: "NOT_A_PROJECT",
      next: [
        {
          command: "anbase init <app-name> --preset <id> --yes",
          cwd: empty,
        },
      ],
    });
  });

  test("a missing preset keeps the validated app name", async () => {
    const { exit, envelope } = await cliJson(["init", "@a/b", "--yes"]);
    expect(exit).toBe(2);
    expect(envelope.error).toMatchObject({
      code: "INPUT_REQUIRED",
      next: [{ command: "anbase init @a/b --preset <id> --yes", cwd: runDir }],
    });
  });

  test("an invalid app name is never echoed into a step", async () => {
    const { envelope } = await cliJson(["init", "Bad;Name", "--yes"]);
    expect(envelope.error).toMatchObject({ code: "INVALID_FLAG_VALUE" });
    expect(JSON.stringify(envelope.error?.next ?? [])).not.toContain("Bad");
  });
});

describe("remove reads uninstalls in scaffold's command shape", () => {
  const root = "/project";
  const commands = [
    {
      cmd: INSTALL_COMMAND,
      args: uninstallArgs(["stripe"]),
      cwd: "/project/apps/backend",
    },
    { cmd: INSTALL_COMMAND, args: ["add", "zod"], cwd: root },
  ];

  test("only the uninstalls, by workspace", () => {
    expect(uninstallsOf(root, commands)).toEqual([
      { workspace: "apps/backend", packages: ["stripe"] },
    ]);
  });

  test("the dry run prints them as the project would type them", () => {
    const text = formatRemoveDryRun([], uninstallsOf(root, commands));
    expect(text).toContain("  apps/backend: bun remove stripe");
  });
});

describe("countEach", () => {
  test("every status, in order, zero included", () => {
    const counts = countEach(["create", "update", "delete"], ["update"]);
    expect(Object.entries(counts)).toEqual([
      ["create", 0],
      ["update", 1],
      ["delete", 0],
    ]);
  });
});

describe("list cursors belong to the filter that issued them", () => {
  test("a cursor from a filtered page is refused on an unfiltered one", async () => {
    const proc = Bun.spawn(
      ["bun", CLI, "list", "base", "biome", "--json", "--limit", "1"],
      { cwd: dir, stdout: "pipe", stderr: "pipe" },
    );
    const first = JSON.parse(await new Response(proc.stdout).text());
    await proc.exited;
    const cursor: unknown = first.data.nextCursor;
    expect(typeof cursor).toBe("string");
    const { exit, envelope } = await cliJson([
      "list",
      "--cursor",
      String(cursor),
    ]);
    expect(exit).toBe(2);
    expect(envelope.error).toMatchObject({
      code: "INVALID_FLAG_VALUE",
      param: "--cursor",
    });
  });
});
