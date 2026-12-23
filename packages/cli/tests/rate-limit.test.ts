import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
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
  type Ctx,
  createCtx,
  createLogger,
  type ExecOptions,
  readManifest,
  recordModule,
  run,
} from "@anbase/scaffold";
import { parseAnswers } from "../src/answers";
import { modulesByIds } from "../src/discovery";
import type { BuiltInModuleId } from "../src/module-ids";
import rateLimitModule from "../src/modules/rate-limit";
import { resolveRateLimit } from "../src/modules/rate-limit/answers";
import {
  rateLimitLibFile,
  rateLimitSchemaFile,
} from "../src/modules/rate-limit/sources";
import {
  declareTable,
  init,
  tags as projectTags,
  upgrade,
} from "./support/append-only-project";

const SCHEMA_PATH = "packages/db/src/schemas/rate-limit.ts";
const LIB_PATH = "apps/backend/src/lib/rate-limit.ts";
const BARREL = "packages/db/src/schemas/index.ts";
const JOURNAL = "packages/db/drizzle/meta/_journal.json";
const SCHEMA_EXPORT = `export * from "./rate-limit";`;
const DB_PACKAGE = "@demo/db";

const API: readonly BuiltInModuleId[] = [
  "base",
  "biome",
  "anbase",
  "shared",
  "db",
  "backend",
  "compose",
];
const WITH_RATE_LIMIT: readonly BuiltInModuleId[] = [...API, "rate-limit"];

interface ExecCall {
  readonly args: readonly string[];
  readonly cwd: string;
}

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-rate-limit-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function tags(): string[] {
  if (!existsSync(join(dir, JOURNAL))) return [];
  const journal = JSON.parse(readFileSync(join(dir, JOURNAL), "utf8")) as {
    entries: { tag: string }[];
  };
  return journal.entries.map((entry) => entry.tag);
}

function snapshotPath(index: number): string {
  const prefix = String(index).padStart(4, "0");
  return join(dir, `packages/db/drizzle/meta/${prefix}_snapshot.json`);
}

// Stands in for `bun run db:generate --name=<n>`: drizzle-kit 0.31 appends a
// journal entry, the SQL file and a snapshot holding the declared tables.
function fakeExec(calls: ExecCall[], tables: () => string[]) {
  return async (_cmd: string, args: readonly string[], opts?: ExecOptions) => {
    calls.push({ args, cwd: opts?.cwd ?? "" });
    if (args[1] !== "db:generate")
      return { stdout: "", stderr: "", exitCode: 0 };
    const path = join(dir, JOURNAL);
    mkdirSync(join(dir, "packages/db/drizzle/meta"), { recursive: true });
    const existing = tags();
    const name = args.find((arg) => arg.startsWith("--name="))?.slice(7);
    const tag = `${String(existing.length).padStart(4, "0")}_${name}`;
    const entries = [...existing, tag].map((t, idx) => ({ idx, tag: t }));
    writeFileSync(path, JSON.stringify({ entries }));
    const declared = tables();
    writeFileSync(
      join(dir, `packages/db/drizzle/${tag}.sql`),
      declared.map(createTable).join(STATEMENT_BREAKPOINT),
    );
    const snapshot = Object.fromEntries(declared.map((key) => [key, {}]));
    writeFileSync(
      snapshotPath(existing.length),
      JSON.stringify({ tables: snapshot }),
    );
    return { stdout: "", stderr: "", exitCode: 0 };
  };
}

const STATEMENT_BREAKPOINT = "\n--> statement-breakpoint\n";

function createTable(key: string): string {
  const [schema, table] = key.split(".");
  return `CREATE TABLE "${schema}"."${table}" ();`;
}

// The tables the schema files declare, as drizzle-kit would key them.
function declaredTables(): string[] {
  const path = join(dir, SCHEMA_PATH);
  if (!existsSync(path)) return [];
  const source = readFileSync(path, "utf8");
  const table = /tableName: "([a-z0-9_]+)"/.exec(source)?.[1];
  const schema = /pgSchema\("([a-z0-9_]+)"\)/.exec(source)?.[1] ?? "public";
  return table === undefined ? [] : [`${schema}.${table}`];
}

async function diskCtx(calls: ExecCall[]): Promise<Ctx> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    log: createLogger({ quiet: true }),
  });
  ctx.exec = fakeExec(calls, declaredTables);
  return ctx;
}

async function scaffold(
  calls: ExecCall[],
  answers: Record<string, Record<string, unknown>> = {},
  ids: readonly BuiltInModuleId[] = WITH_RATE_LIMIT,
): Promise<Ctx> {
  const ctx = await diskCtx(calls);
  await run(ctx, modulesByIds(ids), { answers });
  return ctx;
}

async function reapply(
  calls: ExecCall[],
  answers: Record<string, unknown>,
): Promise<Ctx> {
  const ctx = await diskCtx(calls);
  await rateLimitModule.apply(ctx, answers);
  recordModule(ctx.manifest, "rate-limit", rateLimitModule.version, answers);
  await ctx.saveManifest();
  return ctx;
}

function generateCalls(calls: readonly ExecCall[]): (readonly string[])[] {
  return calls
    .filter((call) => call.args[1] === "db:generate")
    .map((call) => call.args);
}

function addsIn(calls: readonly ExecCall[], workspace: string): string[] {
  return calls
    .filter(
      (call) => call.args[0] === "add" && call.cwd === join(dir, workspace),
    )
    .flatMap((call) => call.args.slice(1));
}

function read(path: string): string {
  return readFileSync(join(dir, path), "utf8");
}

describe("rate-limit answers", () => {
  test("default to memory storage and the package's own table name", () => {
    expect(resolveRateLimit({})).toEqual({
      storage: "memory",
      tableName: "rate_limits",
      schema: "",
    });
  });

  test("reject a table name whose index name Postgres would truncate", () => {
    expect(() => resolveRateLimit({ tableName: "a".repeat(49) })).toThrow(
      "at most 48 characters",
    );
    expect(
      resolveRateLimit({ tableName: "a".repeat(48) }).tableName,
    ).toHaveLength(48);
  });

  test("reject a reserved schema and an unknown recorded storage", () => {
    expect(() => resolveRateLimit({ schema: "pg_limits" })).toThrow("reserves");
    expect(() => resolveRateLimit({ storage: "redis" })).toThrow(
      "storage must be one of memory, database",
    );
  });

  test("--answer validates each answer before anything is written", () => {
    const modules = modulesByIds(["rate-limit"]);
    expect(() => parseAnswers(["rate-limit.storage=redis"], modules)).toThrow(
      "memory, database",
    );
    expect(() =>
      parseAnswers(["rate-limit.tableName=Limits"], modules),
    ).toThrow("lowercase Postgres identifier");
    expect(
      parseAnswers(
        ["rate-limit.storage=database", "rate-limit.schema=ops"],
        modules,
      ),
    ).toEqual({ "rate-limit": { storage: "database", schema: "ops" } });
  });
});

describe("rate-limit sources", () => {
  test("the schema file calls createRateLimitTable with the answers", () => {
    const source = rateLimitSchemaFile(resolveRateLimit({}));
    expect(source).toContain(
      `import { createRateLimitTable } from "@anbase/rate-limit/drizzle-postgres";`,
    );
    expect(source).toContain(
      `export const rateLimits = createRateLimitTable({\n  tableName: "rate_limits",\n});`,
    );
    expect(source).not.toContain("pgSchema");
  });

  test("a schema answer exports the pgSchema so drizzle-kit creates it", () => {
    const source = rateLimitSchemaFile(resolveRateLimit({ schema: "ops" }));
    expect(source).toContain(`export const rateLimitSchema = pgSchema("ops");`);
    expect(source).toContain("  schema: rateLimitSchema.schemaName,");
  });

  test("the memory lib wraps memoryRateLimiter and the database lib the drizzle adapter", () => {
    const memory = rateLimitLibFile("memory", DB_PACKAGE);
    expect(memory).toContain("return memoryRateLimiter({");
    expect(memory).toContain(
      "return rateLimitGuard(rateLimiter(options), guard);",
    );
    expect(memory).not.toContain(DB_PACKAGE);

    const database = rateLimitLibFile("database", DB_PACKAGE);
    expect(database).toContain(
      `import { database, rateLimits } from "${DB_PACKAGE}";`,
    );
    expect(database).toContain("return drizzlePostgresRateLimiter({");
    expect(database).toContain(
      "export function pruneRateLimits(): Promise<number>",
    );
    expect(database).toContain("insert: (table) => database.db.insert(table),");
  });
});

describe("rate-limit with storage=memory (the default)", () => {
  test("writes the memory lib and leaves the db package alone", async () => {
    const calls: ExecCall[] = [];
    const before = await scaffold([], {}, API);
    const barrel = await before.read(BARREL);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir);

    await scaffold(calls);

    expect(read(LIB_PATH)).toBe(rateLimitLibFile("memory", DB_PACKAGE));
    expect(existsSync(join(dir, SCHEMA_PATH))).toBe(false);
    expect(read(BARREL)).toBe(barrel);
    expect(generateCalls(calls)).toEqual([]);
    expect(tags()).toEqual([]);
    expect(addsIn(calls, "packages/db").join(" ")).not.toContain(
      "@anbase/rate-limit",
    );
    expect(addsIn(calls, "apps/backend").join(" ")).toContain(
      "@anbase/rate-limit@",
    );
  });
});

describe("rate-limit with storage=database", () => {
  const DATABASE = { "rate-limit": { storage: "database" } };

  test("writes the schema, exports it, and runs a plain db:generate once", async () => {
    const calls: ExecCall[] = [];
    await scaffold(calls, DATABASE);

    expect(read(SCHEMA_PATH)).toBe(rateLimitSchemaFile(resolveRateLimit({})));
    expect(read(BARREL)).toContain(SCHEMA_EXPORT);
    expect(read(LIB_PATH)).toBe(rateLimitLibFile("database", DB_PACKAGE));
    expect(generateCalls(calls)).toEqual([
      ["run", "db:generate", "--name=rate_limit_table"],
    ]);
    expect(tags()).toEqual(["0000_rate_limit_table"]);
    expect(addsIn(calls, "packages/db").join(" ")).toContain(
      "@anbase/rate-limit@",
    );
    expect(addsIn(calls, "apps/backend").join(" ")).toContain("drizzle-orm@");
  });

  test("a table migration that also holds pending schema changes is flagged, and only then", async () => {
    const calls: ExecCall[] = [];
    await scaffold(calls, {}, API);
    const clean = await diskCtx(calls);
    const cleanWarn = spyOn(clean.log, "warn");
    await rateLimitModule.apply(clean, { storage: "database" });
    const cleanLines = cleanWarn.mock.calls.map((call) => String(call[0]));
    expect(cleanLines.some((line) => line.includes("not about"))).toBe(false);

    rmSync(join(dir, "packages/db/drizzle"), { recursive: true });
    const ctx = await diskCtx(calls);
    const generate = ctx.exec;
    ctx.exec = async (cmd, args, opts) => {
      const result = await generate(cmd, args, opts);
      if (!args.includes("--name=rate_limit_table")) return result;
      const path = join(dir, "packages/db/drizzle/0000_rate_limit_table.sql");
      writeFileSync(
        path,
        `CREATE TABLE "orders" ();${STATEMENT_BREAKPOINT}${readFileSync(path, "utf8")}`,
      );
      return result;
    };
    const warn = spyOn(ctx.log, "warn");
    await rateLimitModule.apply(ctx, { storage: "database" });
    expect(warn.mock.calls.map((call) => String(call[0]))).toContain(
      "rate-limit: packages/db/drizzle/0000_rate_limit_table.sql also holds 1 statement(s) that are not about rate_limits: db:generate picked up schema changes that were pending before rate-limit ran. Review the file before bun run db:migrate.",
    );
  });

  test("re-applying adds no second migration", async () => {
    const calls: ExecCall[] = [];
    await scaffold(calls, DATABASE);
    await reapply(calls, { storage: "database" });
    expect(tags()).toEqual(["0000_rate_limit_table"]);
  });

  test("moving a migrated table is refused before drizzle-kit runs", async () => {
    const calls: ExecCall[] = [];
    await scaffold(calls, DATABASE);
    await expect(
      reapply(calls, { storage: "database", tableName: "limits" }),
    ).rejects.toThrow("cannot move from public.rate_limits to public.limits");
    expect(generateCalls(calls)).toHaveLength(1);
  });

  test("the render writes the files, never a migration", async () => {
    const ctx = await createCtx({
      cwd: dir,
      scope: "@demo",
      appName: "demo",
      preset: "api",
      target: "render",
      log: createLogger({ quiet: true }),
    });
    await run(ctx, modulesByIds(WITH_RATE_LIMIT), { answers: DATABASE });
    expect(await ctx.exists(SCHEMA_PATH)).toBe(true);
    expect(await ctx.exists(LIB_PATH)).toBe(true);
    expect(await ctx.exists(JOURNAL)).toBe(false);
  });

  test("revert removes the lib, the schema file and its export", async () => {
    const calls: ExecCall[] = [];
    const ctx = await scaffold(calls, DATABASE);
    await rateLimitModule.revert?.(ctx, { storage: "database" });
    expect(existsSync(join(dir, LIB_PATH))).toBe(false);
    expect(existsSync(join(dir, SCHEMA_PATH))).toBe(false);
    expect(read(BARREL)).not.toContain(SCHEMA_EXPORT);
  });
});

describe("switching storage", () => {
  test("memory to database rewrites an unedited lib and adds the table", async () => {
    const calls: ExecCall[] = [];
    await scaffold(calls);
    await reapply(calls, { storage: "database" });
    expect(read(LIB_PATH)).toBe(rateLimitLibFile("database", DB_PACKAGE));
    expect(read(BARREL)).toContain(SCHEMA_EXPORT);
    expect(tags()).toEqual(["0000_rate_limit_table"]);
  });

  test("database to memory deletes the unedited schema file and its export", async () => {
    const calls: ExecCall[] = [];
    await scaffold(calls, { "rate-limit": { storage: "database" } });
    await reapply(calls, { storage: "memory" });
    expect(read(LIB_PATH)).toBe(rateLimitLibFile("memory", DB_PACKAGE));
    expect(existsSync(join(dir, SCHEMA_PATH))).toBe(false);
    expect(read(BARREL)).not.toContain(SCHEMA_EXPORT);
  });

  test("an edited lib is kept", async () => {
    const calls: ExecCall[] = [];
    await scaffold(calls);
    const edited = `${read(LIB_PATH)}\nexport const mine = 1;\n`;
    writeFileSync(join(dir, LIB_PATH), edited);
    await reapply(calls, { storage: "database" });
    expect(read(LIB_PATH)).toBe(edited);
  });
});

describe("refusals shared with db", () => {
  test("db.extensionFile cannot name the rate-limit schema file: its hyphen fails the camelCase format", async () => {
    await expect(
      scaffold([], { db: { extensionFile: "rate-limit" } }),
    ).rejects.toThrow("db: extensionFile must be a camelCase file name");
  });

  test("rate-limit refuses a table db.appendOnlyTables already lists", async () => {
    const calls: ExecCall[] = [];
    const ctx = await scaffold(calls, { db: { appendOnlyTables: "" } }, API);
    recordModule(ctx.manifest, "db", "0.0.0", {
      appendOnlyTables: "rate_limits",
    });
    await expect(
      rateLimitModule.apply(ctx, { storage: "database" }),
    ).rejects.toThrow("db.appendOnlyTables lists public.rate_limits");
    expect(existsSync(join(dir, LIB_PATH))).toBe(false);
  });

  test("checkRender refuses the same before any module writes", async () => {
    const view = await diskCtx([]);
    recordModule(view.manifest, "db", "0.0.0", {
      appendOnlyTables: "rate_limits",
    });
    recordModule(view.manifest, "rate-limit", "0.1.0", {
      storage: "database",
    });
    const check = rateLimitModule.checkRender;
    expect(check).toBeDefined();
    await expect(
      Promise.resolve(check?.({ before: view, after: view, applying: true })),
    ).rejects.toThrow("the rate-limit table");
  });

  test("memory storage keeps no table, so the same answer is fine", async () => {
    const calls: ExecCall[] = [];
    const ctx = await scaffold(calls, {}, API);
    recordModule(ctx.manifest, "db", "0.0.0", {
      appendOnlyTables: "rate_limits",
    });
    await rateLimitModule.apply(ctx, {});
    expect(existsSync(join(dir, LIB_PATH))).toBe(true);
  });
});

describe("rate-limit with backend-workers", () => {
  function warnings(ctx: Ctx) {
    return spyOn(ctx.log, "warn");
  }

  test("memory storage warns when backend-workers is already applied", async () => {
    const calls: ExecCall[] = [];
    const ctx = await scaffold(calls, {}, API);
    recordModule(ctx.manifest, "backend-workers", "0.0.0", {});
    const warn = warnings(ctx);
    await rateLimitModule.apply(ctx, {});
    expect(warn.mock.calls.map((call) => String(call[0]))).toContain(
      "rate-limit: storage=memory counts per Workers isolate, so the backend Worker does not enforce its limits.",
    );
  });

  test("and when backend-workers is applied after it", async () => {
    const calls: ExecCall[] = [];
    const ctx = await scaffold(calls);
    recordModule(ctx.manifest, "backend-workers", "0.0.0", {});
    const warn = warnings(ctx);
    await rateLimitModule.onSiblingApplied?.(ctx, {
      id: "backend-workers",
      version: "0.0.0",
      answers: {},
    });
    expect(warn.mock.calls.map((call) => String(call[0]))).toContain(
      "rate-limit: storage=memory counts per Workers isolate, so the backend Worker does not enforce its limits.",
    );
  });

  test("database storage does not warn", async () => {
    const calls: ExecCall[] = [];
    const ctx = await scaffold(calls, {}, API);
    recordModule(ctx.manifest, "backend-workers", "0.0.0", {});
    const warn = warnings(ctx);
    await rateLimitModule.apply(ctx, { storage: "database" });
    const lines = warn.mock.calls.map((call) => String(call[0]));
    expect(lines.some((line) => line.includes("per Workers isolate"))).toBe(
      false,
    );
  });
});

describe("moving a migrated table", () => {
  const WITH_DATABASE = { "rate-limit": { storage: "database" } };

  async function migratedProject(): Promise<void> {
    await init(dir, WITH_DATABASE, WITH_RATE_LIMIT);
    declareTable(dir, "public.rate_limits");
  }

  test("anbase upgrade refuses it against the answers on disk, writing nothing", async () => {
    await migratedProject();
    const before = projectTags(dir);
    const exit = await upgrade(dir, ["rate-limit.tableName=limits"]);
    expect(exit).toBe(1);
    expect(projectTags(dir)).toEqual(before);
    const manifest = await readManifest(dir);
    const answers = manifest?.modules["rate-limit"]?.answers;
    expect(answers?.tableName).not.toBe("limits");
    expect(answers?.storage).toBe("database");
  });

  test("anbase upgrade keeping the name plans no table migration", async () => {
    await migratedProject();
    const before = projectTags(dir);
    expect(await upgrade(dir, ["rate-limit.storage=database"])).toBe(0);
    expect(projectTags(dir)).toEqual(before);
  });

  test("checkRender refuses it from the before and after manifests", async () => {
    await migratedProject();
    const before = await diskCtx([]);
    const after = await diskCtx([]);
    recordModule(after.manifest, "rate-limit", "0.1.0", {
      storage: "database",
      tableName: "limits",
    });
    await expect(
      Promise.resolve(
        rateLimitModule.checkRender?.({ before, after, applying: true }),
      ),
    ).rejects.toThrow("cannot move from public.rate_limits to public.limits");
  });
});
