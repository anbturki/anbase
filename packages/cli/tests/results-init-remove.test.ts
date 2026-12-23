import {
  afterAll,
  afterEach,
  beforeAll,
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
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createCtx,
  createLogger,
  type Module,
  prompts,
  run,
} from "@anbase/scaffold";
import { initOutcome } from "../src/commands/init";
import { removeOutcome } from "../src/commands/remove";
import { onlyEnvelope, runCli, treeOf } from "./support/json-cli";

const OK = { stdout: "", stderr: "", exitCode: 0 };
const JSON_IO = { json: true };
const SEED = "extra-seed.ts";
const OWNED = "extra.txt";

// Registered inline, so the spawned CLI loads the same definition the test applied.
const CONFIG = `export default {
  modules: [
    {
      id: "extra",
      name: "extra",
      description: "x",
      category: "devops",
      version: "0.1.0",
      async apply(ctx) {
        await ctx.write("${OWNED}", "hi\\n");
        await ctx.seed("${SEED}", "// yours\\n");
      },
      async revert(ctx) {
        await ctx.deleteFile("${OWNED}");
      },
    },
  ],
};
`;

function tempDir(): string {
  return realpathSync(mkdtempSync(join(tmpdir(), "anbase-results-")));
}

describe("init --dry-run", () => {
  let dir: string;
  beforeEach(() => {
    dir = tempDir();
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test("--json lists the files, installs and commands and writes nothing", async () => {
    const result = await runCli(
      ["init", "app", "--preset", "empty", "--dry-run", "--json"],
      dir,
    );
    expect(result.exit).toBe(0);
    const envelope = onlyEnvelope(result);
    expect(envelope).toMatchObject({
      ok: true,
      command: "init",
      data: {
        app: "app",
        scope: "@app",
        preset: "empty",
        target: join(dir, "app"),
        modules: ["base", "biome"],
        dryRun: true,
        counts: { create: 6, files: 6, installs: 2, commands: 1 },
      },
    });
    expect(envelope).toMatchObject({
      data: {
        files: expect.arrayContaining([
          { path: "package.json", change: "create" },
          { path: "biome.json", change: "create" },
        ]),
      },
    });
    expect(treeOf(dir)).toEqual({});
  });

  test("prints the plan as add --dry-run does and writes nothing", async () => {
    const result = await runCli(
      ["init", "app", "--preset", "empty", "--dry-run"],
      dir,
    );
    expect(result.exit).toBe(0);
    expect(result.stdout).toContain("Dry run");
    expect(result.stdout).toMatch(/create {2}package\.json \(base, biome\)/);
    expect(result.stdout).toContain("Dry run: nothing written.");
    expect(treeOf(dir)).toEqual({});
  });

  test("an invalid app name is a usage error under --json", async () => {
    const result = await runCli(
      ["init", "Bad", "--preset", "empty", "--json"],
      dir,
    );
    expect(result.exit).toBe(2);
    expect(onlyEnvelope(result)).toMatchObject({
      ok: false,
      error: { code: "INVALID_FLAG_VALUE", param: "<app-name>" },
    });
    expect(treeOf(dir)).toEqual({});
  });
});

describe("init, applied", () => {
  let dir: string;
  beforeEach(() => {
    dir = tempDir();
    spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    mock.restore();
    rmSync(dir, { recursive: true, force: true });
  });

  test("--json returns the project and the next commands, nothing else on stdout", async () => {
    const log = spyOn(console, "log").mockImplementation(() => {});
    const stdout = spyOn(process.stdout, "write").mockImplementation(
      () => true,
    );
    const outcome = await initOutcome(
      {
        appName: "app",
        preset: "empty",
        scope: undefined,
        yes: true,
        force: false,
        cwd: dir,
        answers: [],
        exec: async () => OK,
      },
      JSON_IO,
    );
    expect(outcome.failure).toBeUndefined();
    expect(outcome.data).toEqual({
      app: "app",
      scope: "@app",
      target: join(dir, "app"),
      preset: "empty",
      modules: ["base", "biome"],
      next: [
        {
          command: "bun install",
          cwd: join(dir, "app"),
          when: "to install dependencies",
        },
        {
          command: "bun run check",
          cwd: join(dir, "app"),
          when: "to lint and format the project",
        },
      ],
      warnings: [],
    });
    expect(existsSync(join(dir, "app/package.json"))).toBe(true);
    expect(log).not.toHaveBeenCalled();
    expect(stdout).not.toHaveBeenCalled();
    log.mockRestore();
    stdout.mockRestore();
  });

  test("a no at the confirm is DECLINED, exit 1, and writes nothing", async () => {
    const confirm = spyOn(prompts, "confirm").mockResolvedValue(false);
    const outcome = await initOutcome(
      {
        appName: "app",
        preset: "empty",
        scope: undefined,
        yes: false,
        force: false,
        cwd: dir,
        answers: [],
      },
      JSON_IO,
    );
    expect(outcome.failure?.code).toBe("DECLINED");
    expect(outcome.failure?.exit).toBe(1);
    expect(existsSync(join(dir, "app"))).toBe(false);
    confirm.mockRestore();
  });
});

describe("remove", () => {
  let dir: string;
  beforeEach(async () => {
    dir = tempDir();
    writeFileSync(join(dir, "anbase.config.ts"), CONFIG);
    const config: { default: { modules: Module[] } } = await import(
      join(dir, "anbase.config.ts")
    );
    const ctx = await createCtx({
      cwd: dir,
      scope: "@demo",
      appName: "demo",
      preset: "empty",
      log: createLogger({ quiet: true }),
    });
    ctx.exec = async () => OK;
    await run(ctx, config.default.modules, {});
  });
  afterEach(() => {
    mock.restore();
    rmSync(dir, { recursive: true, force: true });
  });

  test("--dry-run --json plans the deletes, keeps the seeded file, changes nothing", async () => {
    const before = treeOf(dir);
    const result = await runCli(
      ["remove", "extra", "--dry-run", "--json"],
      dir,
    );
    expect(result.exit).toBe(0);
    expect(onlyEnvelope(result)).toEqual({
      v: 1,
      ok: true,
      command: "remove",
      data: {
        module: "extra",
        seeded: "keep",
        files: [
          { path: SEED, change: "keep", seeded: true },
          { path: OWNED, change: "delete" },
        ],
        counts: {
          create: 0,
          update: 0,
          delete: 1,
          keep: 1,
          files: 2,
          uninstalls: 0,
        },
        dryRun: true,
      },
    });
    expect(treeOf(dir)).toEqual(before);
  });

  test("--dry-run prints each file's change", async () => {
    const before = treeOf(dir);
    const result = await runCli(["remove", "extra", "--dry-run"], dir);
    expect(result.exit).toBe(0);
    expect(result.stdout).toMatch(/delete {2}extra\.txt/);
    expect(result.stdout).toMatch(
      /keep {4}extra-seed\.ts \(seeded: your code\)/,
    );
    expect(treeOf(dir)).toEqual(before);
  });

  test("--seeded delete --dry-run plans the seeded file's delete", async () => {
    const result = await runCli(
      ["remove", "extra", "--dry-run", "--seeded", "delete", "--json"],
      dir,
    );
    expect(onlyEnvelope(result)).toMatchObject({
      data: {
        seeded: "delete",
        files: [
          { path: SEED, change: "delete", seeded: true },
          { path: OWNED, change: "delete" },
        ],
      },
    });
    expect(existsSync(join(dir, SEED))).toBe(true);
  });

  test("--yes keeps the seeded file", async () => {
    const result = await runCli(["remove", "extra", "--yes", "--json"], dir);
    expect(result.exit).toBe(0);
    expect(onlyEnvelope(result)).toMatchObject({
      data: {
        module: "extra",
        seeded: "keep",
        files: [
          { path: SEED, change: "keep", seeded: true },
          { path: OWNED, change: "delete" },
        ],
      },
    });
    expect(existsSync(join(dir, OWNED))).toBe(false);
    expect(existsSync(join(dir, SEED))).toBe(true);
  });

  test("--yes --seeded delete deletes the seeded file unattended", async () => {
    const result = await runCli(
      ["remove", "extra", "--yes", "--seeded", "delete", "--json"],
      dir,
    );
    expect(result.exit).toBe(0);
    expect(onlyEnvelope(result)).toMatchObject({
      data: { seeded: "delete", counts: { delete: 2, keep: 0 } },
    });
    expect(existsSync(join(dir, SEED))).toBe(false);
  });

  test("an unknown --seeded value names the choices, exit 2", async () => {
    const before = treeOf(dir);
    const result = await runCli(
      ["remove", "extra", "--yes", "--seeded", "maybe", "--json"],
      dir,
    );
    expect(result.exit).toBe(2);
    expect(onlyEnvelope(result)).toMatchObject({
      error: {
        code: "INVALID_FLAG_VALUE",
        param: "--seeded",
        missing: [{ flag: "--seeded", choices: ["keep", "delete"] }],
      },
    });
    expect(treeOf(dir)).toEqual(before);
  });

  test("--seeded answers the seeded question, so only the removal is asked", async () => {
    spyOn(console, "error").mockImplementation(() => {});
    const confirm = spyOn(prompts, "confirm").mockResolvedValue(true);
    const outcome = await removeOutcome(
      { moduleId: "extra", yes: false, seeded: "delete", cwd: dir },
      JSON_IO,
    );
    expect(outcome.failure).toBeUndefined();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(existsSync(join(dir, SEED))).toBe(false);
    confirm.mockRestore();
  });
});

describe("remove refusals under --json", () => {
  let dir: string;
  beforeAll(() => {
    dir = tempDir();
  });
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  test("outside a project", async () => {
    const result = await runCli(["remove", "extra", "--json"], dir);
    expect(result.exit).toBe(1);
    expect(result.stderr).toBe("");
    expect(onlyEnvelope(result)).toMatchObject({
      ok: false,
      command: "remove",
      error: { code: "NOT_A_PROJECT" },
    });
  });
});
