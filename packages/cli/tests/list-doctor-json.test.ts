import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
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
  run,
  type UpgradeExec,
} from "@anbase/scaffold";
import { runDoctor } from "../src/commands/doctor";
import { listBuiltInModules, modulesByIds } from "../src/discovery";
import type { BuiltInModuleId } from "../src/module-ids";

const CLI = join(import.meta.dir, "../src/index.ts");
const OK = { stdout: "", stderr: "", exitCode: 0 };
const ELYSIA = "@anbase/elysia";
const BACKEND_PKG = "apps/backend/package.json";
const API: readonly BuiltInModuleId[] = [
  "base",
  "biome",
  "anbase",
  "shared",
  "backend",
];

interface Run {
  stdout: string;
  stderr: string;
  exit: number;
}

let root: string;
let empty: string;
let api: string;

async function cli(args: readonly string[], cwd = root): Promise<Run> {
  const proc = Bun.spawn(["bun", CLI, ...args], {
    cwd,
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** stdout holds exactly one JSON document and nothing else. */
function onlyEnvelope(result: Run): Record<string, unknown> {
  const lines = result.stdout.split("\n").filter((line) => line !== "");
  expect(lines).toHaveLength(1);
  const parsed: unknown = JSON.parse(lines[0] ?? "");
  if (!isRecord(parsed)) throw new Error(`not an object: ${lines[0]}`);
  return parsed;
}

function dataOf(result: Run): Record<string, unknown> {
  const { data } = onlyEnvelope(result);
  if (!isRecord(data)) throw new Error("no data");
  return data;
}

function records(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord);
}

function idsOf(value: unknown): unknown[] {
  return records(value).map((entry) => entry.id);
}

const fakeExec: UpgradeExec = async (cmd, args, opts) => {
  if (cmd !== "bun" || args[0] !== "add") return OK;
  const path = join(opts?.cwd ?? api, "package.json");
  const pkg = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  for (const spec of args.slice(1).filter((a) => !a.startsWith("-"))) {
    const at = spec.indexOf("@", 1);
    pkg.dependencies ??= {};
    pkg.dependencies[spec.slice(0, at)] = spec.slice(at + 1);
  }
  writeFileSync(path, `${JSON.stringify(pkg, null, 2)}\n`);
  return OK;
};

async function scaffoldApi(): Promise<void> {
  const ctx = await createCtx({
    cwd: api,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    log: createLogger({ quiet: true }),
    exec: fakeExec,
  });
  await run(ctx, modulesByIds(API));
}

function setElysia(range: string): void {
  const path = join(api, BACKEND_PKG);
  const pkg = JSON.parse(readFileSync(path, "utf8"));
  pkg.dependencies[ELYSIA] = range;
  writeFileSync(path, `${JSON.stringify(pkg, null, 2)}\n`);
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "anbase-cli-list-doctor-"));
  const init = await cli(["init", "app", "--preset", "empty", "--yes"]);
  expect(init.exit).toBe(0);
  empty = join(root, "app");
  api = join(root, "api");
  mkdirSync(api);
  await scaffoldApi();
}, 60_000);

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("list --json", () => {
  test("presets and every module as data, answers with their defaults", async () => {
    const result = await cli(["list", "--json"]);
    expect(result.exit).toBe(0);
    expect(onlyEnvelope(result)).toMatchObject({
      v: 1,
      ok: true,
      command: "list",
    });
    const data = dataOf(result);
    const builtIn = listBuiltInModules();
    expect(idsOf(data.presets)).toEqual(["empty", "api", "web", "full"]);
    expect(idsOf(data.modules)).toEqual(builtIn.map((mod) => mod.id));
    expect(data.total).toBe(builtIn.length);
    expect(data.truncated).toBeUndefined();
    expect(data.nextCursor).toBeUndefined();
    const modules = records(data.modules);
    const base = modules.find((mod) => mod.id === "base");
    expect(base).toMatchObject({
      name: expect.any(String),
      version: expect.any(String),
      category: expect.any(String),
      answers: { portBlock: { kind: "integer", min: 1024, max: 65528 } },
    });
    const auth = modules.find((mod) => mod.id === "auth");
    expect(auth).toMatchObject({
      requires: expect.arrayContaining(["client"]),
      answers: {
        methods: {
          kind: "choices",
          values: ["password", "emailCode", "emailLink", "google"],
          default: ["password", "emailCode", "emailLink", "google"],
        },
        publishedPrefix: { kind: "text", pattern: expect.any(String) },
      },
    });
    expect(result.stderr).toBe("");
  });

  test("module ids filter, in module order, without presets", async () => {
    const data = dataOf(await cli(["list", "db", "auth", "--json"]));
    expect(idsOf(data.modules)).toEqual(["db", "auth"]);
    expect(data.total).toBe(2);
    expect(data.presets).toBeUndefined();
  });

  test("--fields keeps the named module fields and always id", async () => {
    const data = dataOf(
      await cli(["list", "auth", "--json", "--fields", "requires,version"]),
    );
    const [auth] = records(data.modules);
    expect(Object.keys(auth ?? {})).toEqual(["id", "version", "requires"]);
  });

  test("--limit and --cursor page through every module once", async () => {
    const builtIn = listBuiltInModules().map((mod) => mod.id);
    const seen: unknown[] = [];
    let cursor: string | undefined;
    do {
      const args = ["list", "--json", "--fields", "id", "--limit", "10"];
      if (cursor !== undefined) args.push("--cursor", cursor);
      const data = dataOf(await cli(args));
      seen.push(...idsOf(data.modules));
      expect(data.truncated === true).toBe(data.nextCursor !== undefined);
      cursor =
        typeof data.nextCursor === "string" ? data.nextCursor : undefined;
    } while (cursor !== undefined);
    expect(seen).toEqual(builtIn);
  });

  test.each([
    { args: ["--fields", "nme"], param: "--fields" },
    { args: ["--cursor", "not-a-cursor"], param: "--cursor" },
    { args: ["--limit", "0"], param: "--limit" },
  ])("refuses $args with exit 2", async ({ args, param }) => {
    const result = await cli(["list", "--json", ...args]);
    expect(result.exit).toBe(2);
    expect(onlyEnvelope(result)).toMatchObject({
      ok: false,
      command: "list",
      error: { code: "INVALID_FLAG_VALUE", param },
    });
  });

  test("an unknown module id fails rather than listing nothing", async () => {
    const result = await cli(["list", "dbb", "--json"]);
    expect(result.exit).toBe(1);
    expect(onlyEnvelope(result)).toMatchObject({
      error: { code: "UNKNOWN_MODULE", param: "dbb", suggestion: "db" },
    });
  });

  test("shaping flags are refused without --json, printing nothing on stdout", async () => {
    const result = await cli(["list", "--limit", "2"]);
    expect(result.exit).toBe(2);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain(
      "These flags only shape the --json result: --limit.",
    );
  });

  test("--cwd lists installed modules the project has not registered", async () => {
    const pkgDir = join(empty, "node_modules", "@acme", "anbase-extra");
    mkdirSync(pkgDir, { recursive: true });
    writeFileSync(
      join(pkgDir, "package.json"),
      JSON.stringify({
        name: "@acme/anbase-extra",
        version: "1.2.3",
        keywords: ["anbase-module"],
      }),
    );
    const data = dataOf(
      await cli(["list", "base", "--json", "--cwd", empty], empty),
    );
    expect(data.candidates).toEqual([
      { name: "@acme/anbase-extra", version: "1.2.3" },
    ]);
    rmSync(join(empty, "node_modules"), { recursive: true, force: true });
  });
});

describe("doctor --json", () => {
  test("a healthy project: the summary as data, exit 0", async () => {
    const result = await cli(["doctor", "--json"], empty);
    expect(result.exit).toBe(0);
    expect(onlyEnvelope(result)).toEqual({
      v: 1,
      ok: true,
      command: "doctor",
      data: {
        project: {
          name: "app",
          preset: "empty",
          scope: "@app",
          ownership: "create-once",
        },
        modules: [
          { id: "base", version: expect.any(String) },
          { id: "biome", version: expect.any(String) },
        ],
      },
    });
  });

  test("--fields keeps the named sections", async () => {
    const data = dataOf(
      await cli(["doctor", "--json", "--fields", "project"], empty),
    );
    expect(Object.keys(data)).toEqual(["project"]);
  });

  test("an unknown section is refused", async () => {
    const result = await cli(
      ["doctor", "--json", "--fields", "projekt"],
      empty,
    );
    expect(result.exit).toBe(2);
    expect(onlyEnvelope(result)).toMatchObject({
      error: {
        code: "INVALID_FLAG_VALUE",
        param: "--fields",
        suggestion: "project",
      },
    });
  });

  test("a range below the minimum fails with CHECK_FAILED and still returns the data", async () => {
    setElysia("^0.0.1");
    const result = await cli(["doctor", "--json", "--cwd", api]);
    expect(result.exit).toBe(1);
    const envelope = onlyEnvelope(result);
    expect(envelope).toMatchObject({
      ok: false,
      command: "doctor",
      error: { code: "CHECK_FAILED", hint: expect.any(String) },
      data: {
        files: { owned: expect.any(Number) },
        belowMinimum: [
          {
            workspace: "apps/backend",
            package: ELYSIA,
            range: "^0.0.1",
            modules: ["backend"],
          },
        ],
        bumps: [
          {
            workspace: "apps/backend",
            command: expect.stringMatching(/^bun add '@anbase\/elysia@\^/),
          },
        ],
        findings: [{ severity: "error", code: "RANGE_BELOW_MINIMUM" }],
      },
    });
    expect(result.stdout).not.toContain("warn");
  });

  test("the failed outcome carries the data with the CHECK_FAILED error", async () => {
    setElysia("^0.0.1");
    const outcome = await runDoctor(
      { cwd: api, modules: listBuiltInModules() },
      { json: true },
    );
    expect(outcome.failure?.code).toBe("CHECK_FAILED");
    expect(outcome.failure?.exit).toBe(1);
    expect(outcome.data.belowMinimum).toHaveLength(1);
    expect(outcome.data.findings).toMatchObject([
      { severity: "error", code: "RANGE_BELOW_MINIMUM" },
    ]);
  });

  test("a pinned range is a warning, exit 0", async () => {
    setElysia("^0.0.1");
    const manifestPath = join(api, ".anbase/manifest.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    writeFileSync(
      manifestPath,
      JSON.stringify({ ...manifest, pinned: [ELYSIA] }, null, 2),
    );
    const result = await cli(["doctor", "--json", "--cwd", api]);
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    expect(result.exit).toBe(0);
    expect(dataOf(result)).toMatchObject({
      belowMinimum: [{ package: ELYSIA, pinned: true }],
      findings: [{ severity: "warn", code: "RANGE_PINNED" }],
    });
    expect(dataOf(result).bumps).toBeUndefined();
  });

  test("outside a project: NOT_A_PROJECT, exit 1", async () => {
    const result = await cli(["doctor", "--json"]);
    expect(result.exit).toBe(1);
    expect(onlyEnvelope(result)).toMatchObject({
      ok: false,
      error: { code: "NOT_A_PROJECT" },
    });
  });

  test("--fields without --json is refused", async () => {
    const result = await cli(["doctor", "--fields", "project"], empty);
    expect(result.exit).toBe(2);
    expect(result.stdout).toBe("");
  });
});
