import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CLI_COMMAND } from "../src/contract/commands";
import { COMMAND_USAGE } from "../src/flags/usage";
import { EXTERNAL_PACKAGE_RANGES } from "../src/modules/external-packages";

const CLI = join(import.meta.dir, "../src/index.ts");
const MANIFEST = ".anbase/manifest.json";

interface Run {
  stdout: string;
  stderr: string;
  exit: number;
}

let root: string;
let template: string;
let dir: string;

async function cli(args: readonly string[], cwd: string): Promise<Run> {
  const { CI: _ci, ...env } = process.env;
  const proc = Bun.spawn(["bun", CLI, ...args], {
    cwd,
    env,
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

/** stdout holds exactly one JSON document. */
function envelope(run: Run): Record<string, unknown> {
  const lines = run.stdout.split("\n").filter((line) => line !== "");
  expect(lines).toHaveLength(1);
  return JSON.parse(lines[0] ?? "");
}

function readJson(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(dir, path), "utf8"));
}

function writeJson(path: string, value: unknown): void {
  writeFileSync(join(dir, path), `${JSON.stringify(value, null, 2)}\n`);
}

/** A project anbase still manages: no stored bases, recorded by another CLI, so a local edit has no ancestor. */
function makeManaged(files: Record<string, unknown> = {}): void {
  const manifest = readJson(MANIFEST);
  writeJson(MANIFEST, {
    ...manifest,
    ownership: "managed",
    cliVersion: "0.0.1",
    files,
  });
}

function editLintScript(): void {
  const pkg = readJson("package.json");
  const scripts = pkg.scripts as Record<string, string>;
  writeJson("package.json", {
    ...pkg,
    scripts: { ...scripts, lint: "biome lint ." },
  });
}

beforeAll(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "anbase-json-")));
  const init = await cli(["init", "app", "--preset", "empty", "--yes"], root);
  if (init.exit !== 0) throw new Error(`init failed: ${init.stderr}`);
  template = join(root, "app");
}, 120_000);

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

let copies = 0;
beforeEach(() => {
  copies += 1;
  dir = join(root, `copy-${copies}`);
  cpSync(template, dir, { recursive: true });
});

describe("anbase add --json", () => {
  test("a dry run lists the changed files with counts and writes nothing", async () => {
    const run = await cli(["add", "turborepo", "--dry-run", "--json"], dir);
    expect(run.exit).toBe(0);
    const doc = envelope(run);
    expect(doc).toMatchObject({ v: 1, ok: true, command: "add" });
    const data = doc.data as Record<string, unknown>;
    expect(data).toMatchObject({
      module: "turborepo",
      added: ["turborepo"],
      counts: { create: 1, update: 1, delete: 0, unchanged: 0 },
    });
    expect(data.files).toContainEqual({
      path: "turbo.json",
      change: "create",
      modules: ["turborepo"],
    });
    expect(data.installs).toEqual([
      {
        workspace: ".",
        dev: true,
        specs: [`turbo@${EXTERNAL_PACKAGE_RANGES.turbo}`],
      },
    ]);
    expect(data.applied).toBeUndefined();
    expect(data.answers).toBeUndefined();
    expect(existsSync(join(dir, "turbo.json"))).toBe(false);
  });

  test("--detail full adds the recorded answers", async () => {
    const run = await cli(
      ["add", "turborepo", "--dry-run", "--json", "--detail", "full"],
      dir,
    );
    const data = envelope(run).data as Record<string, unknown>;
    expect(data.answers).toMatchObject({ turborepo: { envMode: "strict" } });
  });

  test("an applied add reports applied, and command output stays off stdout", async () => {
    // Declared already, so the add installs nothing from a registry.
    const pkg = readJson("package.json");
    writeJson("package.json", {
      ...pkg,
      devDependencies: { "@anbase/cli": "*" },
    });
    const run = await cli(["add", "anbase", "--yes", "--json"], dir);
    expect(run.exit).toBe(0);
    expect(envelope(run).data).toMatchObject({
      module: "anbase",
      applied: true,
      files: [
        { path: ".claude/settings.json", change: "create" },
        { path: "package.json", change: "update" },
        { path: "AGENTS.md", change: "create" },
        { path: "CLAUDE.md", change: "create" },
      ],
    });
    expect(existsSync(join(dir, "AGENTS.md"))).toBe(true);
    expect(run.stderr).toContain("Applying anbase");
  });

  test("a module already applied is a noop", async () => {
    const run = await cli(["add", "biome", "--json"], dir);
    expect(run.exit).toBe(0);
    expect(envelope(run).data).toEqual({ module: "biome", noop: true });
  });

  test("without --yes it needs consent and writes nothing", async () => {
    const run = await cli(["add", "anbase", "--json"], dir);
    expect(run.exit).toBe(2);
    expect(envelope(run)).toMatchObject({
      ok: false,
      error: { code: "INPUT_REQUIRED", param: "--yes" },
    });
    expect(existsSync(join(dir, "AGENTS.md"))).toBe(false);
  });

  test("a missing module id and an unknown one are typed errors", async () => {
    const missing = await cli(["add", "--json"], dir);
    expect(missing.exit).toBe(2);
    expect(envelope(missing)).toMatchObject({
      error: {
        code: "INPUT_REQUIRED",
        param: "<module-id>",
        missing: [{ flag: "<module-id>" }],
        next: [{ command: COMMAND_USAGE[CLI_COMMAND.add] }],
      },
    });
    const unknown = await cli(["add", "nope", "--json"], dir);
    expect(unknown.exit).toBe(1);
    expect(envelope(unknown)).toMatchObject({
      error: {
        code: "UNKNOWN_MODULE",
        message: "Unknown module: nope",
        param: "<module-id>",
      },
    });
  });
});

describe("anbase upgrade --json", () => {
  test("summary lists only what changes; full adds unchanged files and diffs", async () => {
    makeManaged();
    writeFileSync(join(dir, "README.md"), "local edit\n", { flag: "a" });

    const summary = await cli(["upgrade", "--json"], dir);
    expect(summary.exit).toBe(0);
    const data = envelope(summary).data as Record<string, unknown>;
    expect(data).toMatchObject({ ownership: "managed", dryRun: true });
    expect(data.files).toEqual([
      { path: "README.md", status: "drift", module: "base" },
    ]);
    expect(data.counts).toMatchObject({ files: { drift: 1, unchanged: 4 } });

    const full = await cli(["upgrade", "--json", "--detail", "full"], dir);
    const files = (envelope(full).data as { files: Record<string, unknown>[] })
      .files;
    expect(files).toHaveLength(5);
    const readme = files.find((file) => file.path === "README.md");
    expect(String(readme?.diff)).toContain("-local edit");
  });

  test("a blocked patched file fails the dry run with the plan as data", async () => {
    makeManaged();
    editLintScript();
    const run = await cli(["upgrade", "--json"], dir);
    expect(run.exit).toBe(1);
    const doc = envelope(run);
    expect(doc).toMatchObject({
      ok: false,
      error: { code: "UPGRADE_BLOCKED" },
      data: {
        blocked: ["package.json"],
        patched: [
          {
            path: "package.json",
            status: "conflict",
            blocked: true,
            noBase: true,
            changes: [
              {
                key: "scripts.lint",
                op: "conflict",
                local: '"biome lint ."',
                anbase: '"biome check ."',
              },
            ],
          },
        ],
      },
    });
  });

  test("the same blocked dry run exits 1 in human mode, explaining why", async () => {
    makeManaged();
    editLintScript();
    const run = await cli(["upgrade"], dir);
    expect(run.exit).toBe(1);
    expect(run.stderr).toContain("cannot be applied safely");
    expect(run.stdout).toContain("Dry run: nothing written.");
  });

  test("warnings go to stderr, so stdout stays one document", async () => {
    makeManaged();
    const manifest = readJson(MANIFEST);
    writeJson(MANIFEST, { ...manifest, cliVersion: "99.0.0" });
    const run = await cli(["upgrade", "--json"], dir);
    expect(run.exit).toBe(0);
    envelope(run);
    expect(run.stderr).toContain("last upgraded by anbase 99.0.0");
  });

  test("a create-once project reports its version baseline", async () => {
    const run = await cli(["upgrade", "--json"], dir);
    expect(run.exit).toBe(0);
    expect(envelope(run).data).toEqual({
      ownership: "create-once",
      dryRun: true,
    });
  });

  test("an invalid --detail is a usage error", async () => {
    const run = await cli(["upgrade", "--json", "--detail", "all"], dir);
    expect(run.exit).toBe(2);
    expect(envelope(run)).toMatchObject({
      error: { code: "INVALID_FLAG_VALUE", param: "--detail" },
    });
  });
});

describe("anbase ownership --json", () => {
  test("a dry run counts what the conversion hands over; --apply converts", async () => {
    makeManaged({ "README.md": { module: "base", kind: "owned" } });
    const dryRun = await cli(["ownership", "create-once", "--json"], dir);
    expect(dryRun.exit).toBe(0);
    expect(envelope(dryRun).data).toEqual({
      target: "create-once",
      files: { owned: 1, patched: 0, seeded: 0 },
      bases: 0,
    });
    expect(readJson(MANIFEST).ownership).toBe("managed");

    const applied = await cli(
      ["ownership", "create-once", "--apply", "--json"],
      dir,
    );
    expect(envelope(applied).data).toMatchObject({ applied: true });
    expect(readJson(MANIFEST).ownership).toBe("create-once");
  });

  test("an unknown mode exits 2 naming the valid one", async () => {
    const run = await cli(["ownership", "managed", "--json"], dir);
    expect(run.exit).toBe(2);
    expect(envelope(run)).toMatchObject({
      error: {
        code: "UNKNOWN_COMMAND",
        next: [{ command: "anbase ownership create-once" }],
      },
    });
  });
});
