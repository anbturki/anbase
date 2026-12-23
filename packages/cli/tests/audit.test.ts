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
  recordModule,
  run,
} from "@anbase/scaffold";
import { parseAnswers } from "../src/answers";
import { listBuiltInModules, modulesByIds } from "../src/discovery";
import type { BuiltInModuleId } from "../src/module-ids";
import auditModule from "../src/modules/audit";
import { resolveAudit } from "../src/modules/audit/answers";
import { auditPortFile, auditSchemaFile } from "../src/modules/audit/sources";
import {
  AuditDeltaError,
  type AuditMigrationState,
  auditMigration,
  auditStatements,
  parseAuditHeader,
} from "../src/modules/audit/sql";
import dbModule from "../src/modules/db";

const OFF: AuditMigrationState = {
  tableName: "audit_events",
  scopeColumn: "scope_id",
  schema: "",
  role: "",
  roleSchema: "public",
};
const ON: AuditMigrationState = { ...OFF, role: "app_user" };

const SCHEMA_PATH = "packages/db/src/schemas/audit.ts";
const PORT_PATH = "apps/backend/src/lib/audit.ts";
const SESSION_ACTOR_PATH = "apps/backend/src/lib/audit-actor.ts";
const BARREL = "packages/db/src/schemas/index.ts";
const JOURNAL = "packages/db/drizzle/meta/_journal.json";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-audit-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("audit answers", () => {
  test("default to the package's own table and policy defaults", () => {
    expect(resolveAudit({})).toEqual({
      tableName: "audit_events",
      scopeColumn: "scope_id",
      schema: "",
      metadataMaxBytes: 16_384,
      maxPageSize: 100,
      redactKeys: [],
      scopeRequired: false,
      sets: {
        source: "generated",
        surfaces: ["http"],
        actorKinds: ["user", "system"],
      },
      sessionActorKind: "user",
      cursorKeyEnv: "AUDIT_CURSOR_KEY",
    });
  });

  test("lists are split and deduplicated", () => {
    const plan = resolveAudit({
      surfaces: "http,mcp,http",
      actorKinds: "member,api_key",
      sessionActorKind: "member",
      redactKeys: "ssn,iban",
    });
    expect(plan.sets).toEqual({
      source: "generated",
      surfaces: ["http", "mcp"],
      actorKinds: ["member", "api_key"],
    });
    expect(plan.redactKeys).toEqual(["ssn", "iban"]);
  });

  test("reject a table name whose index names Postgres would truncate", () => {
    expect(() => resolveAudit({ tableName: "a".repeat(38) })).toThrow(
      "at most 37 characters",
    );
    expect(resolveAudit({ tableName: "a".repeat(37) }).tableName).toHaveLength(
      37,
    );
  });

  test("reject a scope column that is one of the table's columns", () => {
    expect(() => resolveAudit({ scopeColumn: "action" })).toThrow(
      "one of the table's own columns",
    );
  });

  test("reject a reserved schema and a session actor kind outside actorKinds", () => {
    expect(() => resolveAudit({ schema: "pg_audit" })).toThrow("reserves");
    expect(() => resolveAudit({ sessionActorKind: "robot" })).toThrow(
      "one of actorKinds (user, system)",
    );
  });

  test("--answer validates each kind before anything is written", () => {
    const modules = modulesByIds(["audit"]);
    expect(() => parseAnswers(["audit.maxPageSize=101"], modules)).toThrow(
      "integer from 1 to 100",
    );
    expect(() => parseAnswers(["audit.surfaces=HTTP"], modules)).toThrow(
      "comma-separated list of lowercase words",
    );
    expect(() => parseAnswers(["audit.cursorKeyEnv=key"], modules)).toThrow(
      "environment variable name",
    );
    expect(parseAnswers(["audit.schema=audit"], modules)).toEqual({
      audit: { schema: "audit" },
    });
  });
});

describe("audit statements", () => {
  test("a first migration adds the append-only function and triggers", () => {
    const sql = auditStatements(null, OFF, false).join("\n");
    expect(sql).toContain(
      `CREATE OR REPLACE FUNCTION "audit_events_append_only"() RETURNS trigger`,
    );
    expect(sql).toContain("SET search_path = ''");
    expect(sql).toContain("USING ERRCODE = '42501'");
    expect(sql).toContain(
      `CREATE TRIGGER "audit_events_no_update_delete" BEFORE UPDATE OR DELETE ON "audit_events" FOR EACH ROW EXECUTE FUNCTION "audit_events_append_only"();`,
    );
    expect(sql).toContain(
      `CREATE TRIGGER "audit_events_no_truncate" BEFORE TRUNCATE ON "audit_events" FOR EACH STATEMENT EXECUTE FUNCTION "audit_events_append_only"();`,
    );
    expect(sql).not.toContain("GRANT");
  });

  test("with an app role it revokes everything, then grants insert and select", () => {
    const statements = auditStatements(null, ON, false);
    expect(statements.slice(-2)).toEqual([
      `REVOKE ALL ON TABLE "audit_events" FROM "app_user";`,
      `GRANT SELECT, INSERT ON TABLE "audit_events" TO "app_user";`,
    ]);
  });

  test("a schema of its own is qualified and gets USAGE for the role", () => {
    const sql = auditStatements(null, { ...ON, schema: "audit" }, false).join(
      "\n",
    );
    expect(sql).toContain(`ON "audit"."audit_events"`);
    expect(sql).toContain(
      `CREATE OR REPLACE FUNCTION "audit"."audit_events_append_only"`,
    );
    expect(sql).toContain(`GRANT USAGE ON SCHEMA "audit" TO "app_user";`);
    const inRoleSchema = auditStatements(
      null,
      { ...ON, schema: "public" },
      false,
    );
    expect(inRoleSchema.join("\n")).not.toContain("USAGE");
  });

  test("the same state adds nothing, unless db granted the role again since", () => {
    expect(auditStatements(ON, ON, false)).toEqual([]);
    expect(auditStatements(OFF, OFF, true)).toEqual([]);
    expect(auditStatements(ON, ON, true)).toEqual([
      `REVOKE ALL ON TABLE "audit_events" FROM "app_user";`,
      `GRANT SELECT, INSERT ON TABLE "audit_events" TO "app_user";`,
    ]);
  });

  test("the role follows db.appRole on and off", () => {
    expect(auditStatements(OFF, ON, false)).toHaveLength(2);
    expect(auditStatements(ON, OFF, false)).toEqual([
      `REVOKE ALL ON TABLE "audit_events" FROM "app_user";`,
    ]);
  });

  test("a role rename or a moved table is refused", () => {
    expect(() => auditStatements(ON, { ...ON, role: "other" }, false)).toThrow(
      AuditDeltaError,
    );
    for (const change of [
      { tableName: "events" },
      { schema: "audit" },
      { scopeColumn: "account_id" },
    ]) {
      expect(() => auditStatements(ON, { ...ON, ...change }, false)).toThrow(
        "cannot change once the audit table exists",
      );
    }
  });

  test("the header records the state and a tampered one is ignored", () => {
    const sql = auditMigration(ON, ["SELECT 1;", "SELECT 2;"]);
    expect(sql).toBe(
      `-- anbase:audit ${JSON.stringify(ON)}\nSELECT 1;\n--> statement-breakpoint\nSELECT 2;\n`,
    );
    expect(parseAuditHeader(sql)).toEqual(ON);
    expect(parseAuditHeader(sql.replace('"app_user"', '"x\\"; y"'))).toBeNull();
    expect(parseAuditHeader("-- anbase:app-role {}")).toBeNull();
  });
});

describe("audit sources", () => {
  test("the default schema file calls createAuditTable with the answers", () => {
    expect(
      auditSchemaFile(resolveAudit({})),
    ).toBe(`import { createAuditTable } from "@anbase/audit";

// Append-only: triggers in the audit migration refuse UPDATE, DELETE and TRUNCATE.
export const auditEvents = createAuditTable({
  tableName: "audit_events",
  scopeColumn: "scope_id",
});
`);
  });

  test("a schema answer exports the pgSchema so drizzle-kit creates it", () => {
    const source = auditSchemaFile(
      resolveAudit({ schema: "audit", scopeColumn: "account_id" }),
    );
    expect(source).toContain(`export const auditSchema = pgSchema("audit");`);
    expect(source).toContain(
      '  scopeColumn: "account_id",\n  schema: auditSchema.schemaName,',
    );
  });

  test("the port file carries every policy answer", () => {
    const plan = resolveAudit({
      metadataMaxBytes: 4096,
      maxPageSize: 25,
      redactKeys: "ssn",
      surfaces: "http,mcp",
      cursorKeyEnv: "LOG_CURSOR_KEY",
    });
    const source = auditPortFile({ plan, dbPackage: "@demo/db" });
    expect(source).toContain(
      `import { auditEvents, database } from "@demo/db";`,
    );
    expect(source).toContain("    LOG_CURSOR_KEY: z.string().min(1),");
    expect(source).toContain(
      `export const AUDIT_SURFACES = ["http", "mcp"] as const;`,
    );
    expect(source).toContain("      maxPageSize: 25,");
    expect(source).toContain("    metadataMaxBytes: 4096,");
    expect(source).toContain(`    redactKeys: ["ssn"],`);
  });
});

interface GenerateCall {
  args: readonly string[];
  env: Readonly<Record<string, string>>;
}

function tags(): string[] {
  const journal = JSON.parse(readFileSync(join(dir, JOURNAL), "utf8")) as {
    entries: { tag: string }[];
  };
  return journal.entries.map((entry) => entry.tag);
}

function migration(tag: string): string {
  return readFileSync(join(dir, `packages/db/drizzle/${tag}.sql`), "utf8");
}

// Stands in for `bun run db:generate [--custom] --name=<n>`: drizzle-kit 0.31
// appends a journal entry and writes the file (custom: a placeholder).
function fakeDrizzleKit(ctx: Ctx, calls: GenerateCall[]): void {
  ctx.exec = async (_cmd, args, opts) => {
    if (args[1] === "db:generate") {
      calls.push({ args, env: opts?.env ?? {} });
      const path = join(dir, JOURNAL);
      mkdirSync(join(dir, "packages/db/drizzle/meta"), { recursive: true });
      const journal = existsSync(path)
        ? (JSON.parse(readFileSync(path, "utf8")) as { entries: object[] })
        : { entries: [] };
      const name = args.find((arg) => arg.startsWith("--name="))?.slice(7);
      const tag = `${String(journal.entries.length).padStart(4, "0")}_${name}`;
      journal.entries.push({ idx: journal.entries.length, tag });
      writeFileSync(path, JSON.stringify(journal));
      const body = args.includes("--custom")
        ? "-- Custom SQL migration file, put your code below! --"
        : `CREATE TABLE "audit_events" ();`;
      writeFileSync(join(dir, `packages/db/drizzle/${tag}.sql`), body);
    }
    return { stdout: "", stderr: "", exitCode: 0 };
  };
}

async function diskCtx(calls: GenerateCall[]): Promise<Ctx> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    log: createLogger({ quiet: true }),
  });
  fakeDrizzleKit(ctx, calls);
  return ctx;
}

async function applyDb(
  calls: GenerateCall[],
  answers: Record<string, unknown>,
): Promise<Ctx> {
  const ctx = await diskCtx(calls);
  await dbModule.apply(ctx, answers);
  recordModule(ctx.manifest, "db", dbModule.version, answers);
  await ctx.saveManifest();
  return ctx;
}

async function applyAudit(
  calls: GenerateCall[],
  answers: Record<string, unknown> = {},
): Promise<Ctx> {
  const ctx = await diskCtx(calls);
  await auditModule.apply(ctx, answers);
  recordModule(ctx.manifest, "audit", auditModule.version, answers);
  await ctx.saveManifest();
  return ctx;
}

async function reapplyDb(
  calls: GenerateCall[],
  answers: Record<string, unknown>,
): Promise<void> {
  const ctx = await applyDb(calls, answers);
  const db = { id: "db", version: dbModule.version, answers };
  await auditModule.onSiblingApplied?.(ctx, db);
}

describe("audit migrations on disk", () => {
  test("generates the table first, then the triggers, with db's owner URL", async () => {
    const calls: GenerateCall[] = [];
    await applyDb(calls, {});
    await applyAudit(calls);

    expect(calls.map((call) => call.args)).toEqual([
      ["run", "db:generate", "--name=audit_table"],
      ["run", "db:generate", "--custom", "--name=audit_append_only"],
    ]);
    expect(calls[1]?.env.DATABASE_URL).toBe(
      "postgres://postgres:postgres@localhost:5432/app",
    );
    expect(tags()).toEqual(["0000_audit_table", "0001_audit_append_only"]);
    const triggers = migration("0001_audit_append_only");
    expect(parseAuditHeader(triggers)).toEqual(OFF);
    expect(triggers).toContain("BEFORE TRUNCATE");
    expect(triggers).not.toContain("GRANT");
  });

  test("a table migration that also holds pending schema changes is flagged", async () => {
    const calls: GenerateCall[] = [];
    await applyDb(calls, {});
    const ctx = await diskCtx(calls);
    const generate = ctx.exec;
    ctx.exec = async (cmd, args, opts) => {
      const result = await generate(cmd, args, opts);
      if (!args.includes("--name=audit_table")) return result;
      const path = join(dir, "packages/db/drizzle/0000_audit_table.sql");
      const pending = `CREATE TABLE "orders" ();\n--> statement-breakpoint\n`;
      writeFileSync(path, pending + readFileSync(path, "utf8"));
      return result;
    };
    const warn = spyOn(ctx.log, "warn");
    await auditModule.apply(ctx, {});
    expect(warn.mock.calls.map((call) => String(call[0]))).toContain(
      "audit: packages/db/drizzle/0000_audit_table.sql also holds 1 statement(s) that are not about audit_events: db:generate picked up schema changes that were pending before audit was added. Review the file before bun run db:migrate.",
    );
  });

  test("a table migration about the audit table alone is not flagged", async () => {
    const calls: GenerateCall[] = [];
    await applyDb(calls, {});
    const ctx = await diskCtx(calls);
    const warn = spyOn(ctx.log, "warn");
    await auditModule.apply(ctx, {});
    const warnings = warn.mock.calls.map((call) => String(call[0]));
    expect(warnings.some((line) => line.includes("not about"))).toBe(false);
  });

  test("with db.appRole the grants follow the app-role migration", async () => {
    const calls: GenerateCall[] = [];
    await applyDb(calls, { appRole: "app_user" });
    await applyAudit(calls);
    expect(tags()).toEqual([
      "0000_app_role_grants",
      "0001_audit_table",
      "0002_audit_append_only",
    ]);
    expect(migration("0002_audit_append_only")).toContain(
      `GRANT SELECT, INSERT ON TABLE "audit_events" TO "app_user";`,
    );
  });

  test("re-applying adds nothing and leaves the written files alone", async () => {
    const calls: GenerateCall[] = [];
    await applyDb(calls, { appRole: "app_user" });
    await applyAudit(calls);
    const first = migration("0002_audit_append_only");
    await applyAudit(calls);
    expect(tags()).toHaveLength(3);
    expect(migration("0002_audit_append_only")).toBe(first);
  });

  test("a db re-apply that grants again gets a revoke migration after it", async () => {
    const calls: GenerateCall[] = [];
    await applyDb(calls, { appRole: "app_user", appRoleAccess: "read" });
    await applyAudit(calls);
    await reapplyDb(calls, { appRole: "app_user" });
    expect(tags()).toEqual([
      "0000_app_role_grants",
      "0001_audit_table",
      "0002_audit_append_only",
      "0003_app_role_grants",
      "0004_audit_append_only",
    ]);
    expect(migration("0004_audit_append_only")).not.toContain("TRIGGER");
    expect(migration("0004_audit_append_only")).toContain(
      `REVOKE ALL ON TABLE "audit_events" FROM "app_user";`,
    );

    await reapplyDb(calls, { appRole: "app_user" });
    expect(tags()).toHaveLength(5);
  });

  test("turning db.appRole on after audit grants the role insert and select", async () => {
    const calls: GenerateCall[] = [];
    await applyDb(calls, {});
    await applyAudit(calls);
    await reapplyDb(calls, { appRole: "app_user" });
    expect(tags().at(-1)).toBe("0003_audit_append_only");
    expect(parseAuditHeader(migration("0003_audit_append_only"))).toEqual(ON);
  });

  test("a changed table answer is refused before drizzle-kit runs", async () => {
    const calls: GenerateCall[] = [];
    await applyDb(calls, {});
    await applyAudit(calls);
    await expect(applyAudit(calls, { tableName: "events" })).rejects.toThrow(
      "tableName cannot change",
    );
    expect(calls).toHaveLength(2);
  });

  test("the schema file and its barrel export are written, and revert removes them", async () => {
    const calls: GenerateCall[] = [];
    await applyDb(calls, {});
    const ctx = await applyAudit(calls);
    expect(await ctx.read(BARREL)).toContain(`export * from "./audit";`);
    expect(await ctx.read(SCHEMA_PATH)).toBe(auditSchemaFile(resolveAudit({})));
    expect(await ctx.read(".env.example")).toContain("AUDIT_CURSOR_KEY=");

    await auditModule.revert?.(ctx, {});
    expect(await ctx.read(BARREL)).not.toContain("./audit");
    expect(await ctx.exists(SCHEMA_PATH)).toBe(false);
    expect(await ctx.exists(PORT_PATH)).toBe(false);
    expect(await ctx.read(".env.example")).not.toMatch(/^AUDIT_CURSOR_KEY=/m);
  });

  test("db refuses an extension file named after audit's schema file", async () => {
    const calls: GenerateCall[] = [];
    await expect(applyDb(calls, { extensionFile: "audit" })).rejects.toThrow(
      'db: extensionFile "audit" is already used by generated code',
    );
  });
});

const API: readonly BuiltInModuleId[] = [
  "base",
  "biome",
  "anbase",
  "shared",
  "db",
  "backend",
  "compose",
];

function resolveModule(id: string) {
  return listBuiltInModules().find((m) => m.id === id);
}

async function renderCtx(): Promise<Ctx> {
  return createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    target: "render",
    log: createLogger({ quiet: true }),
  });
}

describe("audit observes db through the runner", () => {
  test("add db --force with new grants is followed by audit's revoke migration", async () => {
    const calls: GenerateCall[] = [];
    const ctx = await diskCtx(calls);
    const modules = modulesByIds([...API, "audit"]);
    await run(ctx, modules, {
      answers: { db: { appRole: "app_user", appRoleAccess: "read" } },
    });
    await run(ctx, modules, {
      answers: { db: { appRole: "app_user" } },
      skipApplied: true,
      forceIds: new Set(["db"]),
      resolveModule,
    });
    expect(tags().slice(-2)).toEqual([
      "0003_app_role_grants",
      "0004_audit_append_only",
    ]);
  });
});

describe("audit render", () => {
  test("renders the files, never a migration", async () => {
    const ctx = await renderCtx();
    await run(ctx, modulesByIds([...API, "audit"]), {});
    expect(await ctx.exists(SCHEMA_PATH)).toBe(true);
    expect(await ctx.exists(PORT_PATH)).toBe(true);
    expect(await ctx.exists(SESSION_ACTOR_PATH)).toBe(false);
    expect(await ctx.exists(JOURNAL)).toBe(false);
  });
});

describe("audit + auth", () => {
  async function applyAuthLike(ctx: Ctx): Promise<void> {
    recordModule(ctx.manifest, "auth", "0.0.0", {});
    await auditModule.onSiblingApplied?.(ctx, {
      id: "auth",
      version: "0.0.0",
      answers: {},
    });
  }

  test("audit applied after auth, or auth after audit, writes the same sessionActor", async () => {
    const auditFirst = await renderCtx();
    await run(auditFirst, modulesByIds([...API, "audit"]), {});
    await applyAuthLike(auditFirst);
    const afterAuth = await auditFirst.read(SESSION_ACTOR_PATH);

    rmSync(dir, { recursive: true, force: true });
    dir = mkdtempSync(join(tmpdir(), "anbase-audit-"));
    const authFirst = await renderCtx();
    await run(authFirst, modulesByIds(API), {});
    recordModule(authFirst.manifest, "auth", "0.0.0", {});
    await run(authFirst, modulesByIds([...API, "audit"]), {
      skipApplied: true,
      resolveModule,
    });
    expect(await authFirst.read(SESSION_ACTOR_PATH)).toBe(afterAuth);
    expect(afterAuth).toContain(
      `return { kind: "user", id: session.user.id };`,
    );
  });

  test("an edited sessionActor survives auth being applied again", async () => {
    const ctx = await renderCtx();
    await run(ctx, modulesByIds([...API, "audit"]), {});
    await applyAuthLike(ctx);
    const edited = `${await ctx.read(SESSION_ACTOR_PATH)}// project change\n`;
    await ctx.write(SESSION_ACTOR_PATH, edited, { overwrite: true });

    await applyAuthLike(ctx);
    expect(await ctx.read(SESSION_ACTOR_PATH)).toBe(edited);
  });

  test("sessionActor imports the backend's auth instance", async () => {
    const ctx = await renderCtx();
    await run(ctx, modulesByIds([...API, "audit"]), {});
    await applyAuthLike(ctx);
    expect(await ctx.read(SESSION_ACTOR_PATH)).toContain(
      'import { auth } from "./auth";',
    );
  });

  test("removing auth removes sessionActor", async () => {
    const ctx = await renderCtx();
    await run(ctx, modulesByIds([...API, "audit"]), {});
    await applyAuthLike(ctx);
    await auditModule.onSiblingReverted?.(ctx, {
      id: "auth",
      version: "0.0.0",
      answers: {},
    });
    expect(await ctx.exists(SESSION_ACTOR_PATH)).toBe(false);
  });
});
