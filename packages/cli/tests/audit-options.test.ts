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
  type Answers,
  createCtx,
  createLogger,
  type ExecOptions,
  readManifest,
  run,
} from "@anbase/scaffold";
import { parseAnswers } from "../src/answers";
import { upgradeCommand } from "../src/commands/upgrade";
import { listBuiltInModules, modulesByIds } from "../src/discovery";
import { resolveAudit } from "../src/modules/audit/answers";
import { syncAuditMigrations } from "../src/modules/audit/migration";
import {
  auditPortFile,
  auditSchemaFile,
  sessionActorFile,
} from "../src/modules/audit/sources";
import { PRESETS } from "../src/presets";
import { outcomeExit } from "../src/results/command-io";

const SCHEMA_PATH = "packages/db/src/schemas/audit.ts";
const MIGRATIONS = "packages/db/drizzle";
const JOURNAL = `${MIGRATIONS}/meta/_journal.json`;
const OK = { stdout: "", stderr: "", exitCode: 0 };
const noFormat = async () => {};
const WITH_AUDIT = [...PRESETS.api.modules, "audit"];
const SETS_FROM = "@demo/shared/constants#HOST_SURFACES,HOST_ACTOR_KINDS";

let dir: string;
let generated: string[];
let generateCalls: number;
let warnings: string[];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-audit-options-"));
  generated = [];
  generateCalls = 0;
  warnings = [];
  const capture = (...args: unknown[]) => {
    warnings.push(args.map(String).join(" "));
  };
  spyOn(console, "log").mockImplementation(() => {});
  spyOn(console, "error").mockImplementation(capture);
  spyOn(console, "warn").mockImplementation(capture);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

// The files anbase generated before setsFrom and scopeRequired existed.
const DEFAULT_PORT_FILE = `import {
  type AuditEventInput,
  type AuditPort,
  createAuditPort,
  type DrizzlePostgresAuditExecutor,
} from "@anbase/audit";
import { createKeysetCursorCodec } from "@anbase/db";
import { loadEnv } from "@anbase/env";
import { auditEvents, database } from "@demo/db";
import { z } from "zod";

const env = loadEnv(
  z.object({
    // 32 random bytes, base64: openssl rand -base64 32
    AUDIT_CURSOR_KEY: z.string().min(1),
  }),
);

export const AUDIT_SURFACES = ["http"] as const;
export type AuditSurface = (typeof AUDIT_SURFACES)[number];

export const AUDIT_ACTOR_KINDS = ["user", "system"] as const;
export type AuditActorKind = (typeof AUDIT_ACTOR_KINDS)[number];

/** An event this project records, limited to its own surfaces and actor kinds. */
export type AppAuditEvent = AuditEventInput & {
  surface: AuditSurface;
  actor: { kind: AuditActorKind; id: string };
};

const cursorCodec = createKeysetCursorCodec(env.AUDIT_CURSOR_KEY);

/**
 * The audit log on the current database client (on a Worker, the request's
 * own), or on \`executor\`: a transaction the caller opened, so its reads and
 * writes see that transaction's rows and commit or roll back with it.
 */
export function auditLog(
  executor: DrizzlePostgresAuditExecutor = database.db,
): AuditPort<DrizzlePostgresAuditExecutor> {
  return createAuditPort({
    adapter: "drizzle-postgres",
    options: {
      db: executor,
      table: auditEvents,
      cursorCodec,
      maxPageSize: 100,
    },
    metadataMaxBytes: 16384,
    redactKeys: [],
  });
}

type Transaction = Parameters<Parameters<typeof database.db.transaction>[0]>[0];

export type RecordAuditEvent = (event: AppAuditEvent) => Promise<void>;

/**
 * Runs \`work\` in one transaction; every event it records commits or rolls
 * back with the writes it describes.
 */
export function auditedTransaction<T>(
  work: (tx: Transaction, record: RecordAuditEvent) => Promise<T>,
): Promise<T> {
  return database.db.transaction((tx) =>
    work(tx, (event) => auditLog(tx).append(event)),
  );
}
`;

const DEFAULT_SESSION_ACTOR_FILE = `import type { AuditActor } from "@anbase/audit";
import { auth } from "./auth";

/** The signed-in user behind a request, as an audit actor; null when signed out. */
export async function sessionActor(headers: Headers): Promise<AuditActor | null> {
  const session = await auth.api.getSession({ headers });
  if (session === null) return null;
  return { kind: "user", id: session.user.id };
}
`;

const DEFAULT_SCHEMA_FILE = `import { createAuditTable } from "@anbase/audit";

// Append-only: triggers in the audit migration refuse UPDATE, DELETE and TRUNCATE.
export const auditEvents = createAuditTable({
  tableName: "audit_events",
  scopeColumn: "scope_id",
});
`;

function portFile(answers: Answers): string {
  return auditPortFile({ plan: resolveAudit(answers), dbPackage: "@demo/db" });
}

describe("audit defaults are unchanged by setsFrom and scopeRequired", () => {
  for (const answers of [{}, { setsFrom: "", scopeRequired: false }]) {
    test(`renders today's files for ${JSON.stringify(answers)}`, () => {
      const plan = resolveAudit(answers);
      expect(auditSchemaFile(plan)).toBe(DEFAULT_SCHEMA_FILE);
      expect(portFile(answers)).toBe(DEFAULT_PORT_FILE);
      expect(sessionActorFile(plan)).toBe(DEFAULT_SESSION_ACTOR_FILE);
    });
  }
});

describe("audit.setsFrom", () => {
  const modules = modulesByIds(["audit"]);

  test.each([
    ["@demo/shared/constants#SURFACES,ACTOR_KINDS", "@demo/shared/constants"],
    ["shared#surfaces,actorKinds", "shared"],
    ["./constants#S,K", "./constants"],
    [
      "../../../../packages/shared/src/host#$S,_K",
      "../../../../packages/shared/src/host",
    ],
    ["#shared/host.constants#S,K", "#shared/host.constants"],
  ])("accepts %s", (raw, module) => {
    expect(parseAnswers([`audit.setsFrom=${raw}`], modules)).toEqual({
      audit: { setsFrom: raw },
    });
    const { sets } = resolveAudit({ setsFrom: raw });
    expect(sets.source).toBe("imported");
    expect(sets.source === "imported" && sets.module).toBe(module);
  });

  test.each([
    "@demo/shared",
    "@demo/shared#SURFACES",
    "@demo/shared#SURFACES,",
    "@demo/shared#1SURFACES,KINDS",
    "@demo/shared#SURFACES,KINDS,MORE",
    "@demo/shared#SURFACES KINDS",
    '@demo/shared";import x from "y#S,K',
    "@demo/../secrets#S,K",
    "/etc/constants#S,K",
    "Demo/Shared#S,K",
    "#S,K",
  ])("rejects %s before anything is written", (raw) => {
    expect(() => parseAnswers([`audit.setsFrom=${raw}`], modules)).toThrow(
      "<module>#<surfaces export>,<actor kinds export>",
    );
    expect(() => resolveAudit({ setsFrom: raw })).toThrow(
      "audit: setsFrom must be",
    );
  });

  test("the same export for both sets is refused", () => {
    expect(() => resolveAudit({ setsFrom: "@demo/shared#SETS,SETS" })).toThrow(
      "names SETS for both surfaces and actor kinds",
    );
  });

  test("surfaces and actorKinds are ignored, and sessionActorKind is left to TypeScript", () => {
    const plan = resolveAudit({
      setsFrom: SETS_FROM,
      surfaces: "http",
      actorKinds: "user",
      sessionActorKind: "member",
    });
    expect(plan.sets).toEqual({
      source: "imported",
      module: "@demo/shared/constants",
      surfacesExport: "HOST_SURFACES",
      actorKindsExport: "HOST_ACTOR_KINDS",
    });
    expect(plan.sessionActorKind).toBe("member");
  });

  test("audit.ts imports and re-exports the project's sets instead of declaring them", () => {
    const source = portFile({ setsFrom: SETS_FROM });
    expect(source).toContain(`import { z } from "zod";
import {
  HOST_ACTOR_KINDS as AUDIT_ACTOR_KINDS,
  HOST_SURFACES as AUDIT_SURFACES,
} from "@demo/shared/constants";
`);
    expect(source).toContain(`export { AUDIT_ACTOR_KINDS, AUDIT_SURFACES };
export type AuditSurface = (typeof AUDIT_SURFACES)[number];
export type AuditActorKind = (typeof AUDIT_ACTOR_KINDS)[number];

/** An event`);
    expect(source).not.toContain("export const AUDIT_SURFACES");
    expect(source).not.toContain("export const AUDIT_ACTOR_KINDS");
  });

  test("sessionActor checks its kind against the imported set", () => {
    const source = sessionActorFile(
      resolveAudit({ setsFrom: SETS_FROM, sessionActorKind: "member" }),
    );
    expect(source).toContain(`import type { AuditActor } from "@anbase/audit";
import type { AuditActorKind } from "./audit";
import { auth } from "./auth";`);
    expect(source).toContain(
      `return { kind: "member" satisfies AuditActorKind, id: session.user.id };`,
    );
  });
});

describe("audit.scopeRequired", () => {
  test("takes true or false, and a non-boolean recorded value is refused", () => {
    const modules = modulesByIds(["audit"]);
    expect(parseAnswers(["audit.scopeRequired=true"], modules)).toEqual({
      audit: { scopeRequired: true },
    });
    expect(() => parseAnswers(["audit.scopeRequired=yes"], modules)).toThrow(
      "takes true or false",
    );
    expect(() => resolveAudit({ scopeRequired: "yes" })).toThrow(
      "audit: scopeRequired must be true or false, not yes.",
    );
  });

  test("the schema file passes scopeRequired to createAuditTable", () => {
    expect(auditSchemaFile(resolveAudit({ scopeRequired: true }))).toContain(
      `  scopeColumn: "scope_id",\n  scopeRequired: true,\n});`,
    );
    expect(
      auditSchemaFile(resolveAudit({ scopeRequired: true, schema: "audit" })),
    ).toContain(
      `  schema: auditSchema.schemaName,\n  scopeRequired: true,\n});`,
    );
  });

  test("the generated event type requires a scope id", () => {
    expect(portFile({ scopeRequired: true })).toContain(
      `export type AppAuditEvent = AuditEventInput & {
  surface: AuditSurface;
  actor: { kind: AuditActorKind; id: string };
  scopeId: string;
};`,
    );
  });
});

function tags(): string[] {
  if (!existsSync(join(dir, JOURNAL))) return [];
  const journal = JSON.parse(readFileSync(join(dir, JOURNAL), "utf8")) as {
    entries: { tag: string }[];
  };
  return journal.entries.map((entry) => entry.tag);
}

function snapshotFile(tag: string): string {
  return join(dir, `${MIGRATIONS}/meta/${tag.split("_")[0]}_snapshot.json`);
}

interface FakeSnapshot {
  tables?: Record<string, { columns?: Record<string, { notNull?: boolean }> }>;
}

function snapshotNotNull(tag: string | undefined): boolean | null {
  if (tag === undefined || !existsSync(snapshotFile(tag))) return null;
  const snapshot: FakeSnapshot = JSON.parse(
    readFileSync(snapshotFile(tag), "utf8"),
  );
  const table = snapshot.tables?.["public.audit_events"];
  return table?.columns?.scope_id?.notNull ?? null;
}

function snapshot(notNull: boolean | null): string {
  if (notNull === null) return JSON.stringify({ tables: {} });
  const columns = { scope_id: { name: "scope_id", type: "text", notNull } };
  return JSON.stringify({ tables: { "public.audit_events": { columns } } });
}

function migrationSql(tag: string): string {
  return readFileSync(join(dir, `${MIGRATIONS}/${tag}.sql`), "utf8");
}

// Stands in for drizzle-kit 0.31's generate: diffs the schema file's scope
// nullability against the newest snapshot, writes nothing when they match,
// and writes a snapshot beside every migration (a custom one copies the last).
function schemaSql(previous: boolean | null, required: boolean): string | null {
  if (previous === null) {
    const nullability = required ? " NOT NULL" : "";
    return `CREATE TABLE "audit_events" ("scope_id" text${nullability});`;
  }
  if (previous === required) return null;
  const change = required ? "SET" : "DROP";
  return `ALTER TABLE "audit_events" ALTER COLUMN "scope_id" ${change} NOT NULL;`;
}

async function fakeExec(
  _cmd: string,
  args: readonly string[],
  _opts?: ExecOptions,
) {
  if (args[1] !== "db:generate") return OK;
  generateCalls += 1;
  const name = args.find((arg) => arg.startsWith("--name="))?.slice(7);
  const existing = tags();
  const previous = snapshotNotNull(existing.at(-1));
  const custom = args.includes("--custom");
  const schemaFile = join(dir, SCHEMA_PATH);
  const required =
    existsSync(schemaFile) &&
    readFileSync(schemaFile, "utf8").includes("scopeRequired: true");
  const sql = custom
    ? "-- Custom SQL migration file, put your code below! --"
    : schemaSql(previous, required);
  if (sql === null) return OK;

  const tag = `${String(existing.length).padStart(4, "0")}_${name}`;
  const entries = [...existing, tag].map((t, idx) => ({ idx, tag: t }));
  mkdirSync(join(dir, `${MIGRATIONS}/meta`), { recursive: true });
  writeFileSync(join(dir, JOURNAL), JSON.stringify({ entries }));
  writeFileSync(join(dir, `${MIGRATIONS}/${tag}.sql`), sql);
  writeFileSync(snapshotFile(tag), snapshot(custom ? previous : required));
  generated.push(tag);
  return OK;
}

async function init(answers: Record<string, Answers>): Promise<void> {
  const ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    log: createLogger({ quiet: true }),
  });
  ctx.exec = fakeExec;
  await run(ctx, modulesByIds(WITH_AUDIT), { answers });
}

function upgrade(answers: readonly string[], apply: boolean) {
  return upgradeCommand({
    moduleIds: [],
    apply,
    adopt: [],
    keep: [],
    take: [],
    answers,
    assumeDefaults: false,
    cwd: dir,
    modules: listBuiltInModules(),
    format: noFormat,
    formatWritten: noFormat,
    exec: fakeExec,
  }).then(outcomeExit);
}

function schemaFile(): string {
  return readFileSync(join(dir, SCHEMA_PATH), "utf8");
}

describe("audit.scopeRequired migrations", () => {
  test("a first apply generates the table with a NOT NULL scope and nothing more", async () => {
    await init({ db: {}, audit: { scopeRequired: true } });
    expect(tags()).toEqual(["0000_audit_table", "0001_audit_append_only"]);
    expect(migrationSql("0000_audit_table")).toContain(
      `"scope_id" text NOT NULL`,
    );
  });

  test("the default first apply keeps the scope nullable", async () => {
    await init({ db: {}, audit: {} });
    expect(migrationSql("0000_audit_table")).toContain(`"scope_id" text);`);
    expect(schemaFile()).toBe(DEFAULT_SCHEMA_FILE);
  });

  test("a dry run plans SET NOT NULL, warns about null rows and writes nothing", async () => {
    await init({ db: {}, audit: {} });
    const before = schemaFile();

    expect(await upgrade(["audit.scopeRequired=true"], false)).toBe(0);

    expect(generated).toEqual(["0000_audit_table", "0001_audit_append_only"]);
    expect(schemaFile()).toBe(before);
    const output = warnings.join("\n");
    expect(output).toContain(
      "audit: bun run db:migrate fails if any row of audit_events has a null scope_id.",
    );
    expect(output).toContain(
      "SELECT count(*) FROM audit_events WHERE scope_id IS NULL",
    );
  });

  test("--apply updates the schema file, generates SET NOT NULL and records the answer", async () => {
    await init({ db: {}, audit: {} });

    expect(await upgrade(["audit.scopeRequired=true"], true)).toBe(0);

    expect(schemaFile()).toContain("  scopeRequired: true,\n");
    expect(tags().at(-1)).toBe("0002_audit_scope_required");
    expect(migrationSql("0002_audit_scope_required")).toBe(
      `ALTER TABLE "audit_events" ALTER COLUMN "scope_id" SET NOT NULL;`,
    );
    const manifest = await readManifest(dir);
    expect(manifest?.modules.audit?.answers?.scopeRequired).toBe(true);
    expect(warnings.join("\n")).toContain("has a null scope_id");

    generateCalls = 0;
    expect(await upgrade([], true)).toBe(0);
    expect(generateCalls).toBe(0);
  });

  test("turning it off again generates DROP NOT NULL without the warning", async () => {
    await init({ db: {}, audit: { scopeRequired: true } });

    expect(await upgrade(["audit.scopeRequired=false"], true)).toBe(0);

    expect(schemaFile()).not.toContain("scopeRequired");
    expect(tags().at(-1)).toBe("0002_audit_scope_optional");
    expect(migrationSql("0002_audit_scope_optional")).toContain(
      "DROP NOT NULL",
    );
    expect(warnings.join("\n")).not.toContain("has a null scope_id");
  });

  test("a db re-apply after the flip adds no scope migration", async () => {
    await init({ db: {}, audit: {} });
    await upgrade(["audit.scopeRequired=true"], true);
    const before = tags();

    expect(await upgrade(["db.appRole=app_user"], true)).toBe(0);

    const added = tags().slice(before.length);
    expect(added.some((tag) => tag.includes("scope"))).toBe(false);
  });

  test("an answer the schema file does not declare is reported, not guessed", async () => {
    await init({ db: {}, audit: {} });
    const ctx = await createCtx({
      cwd: dir,
      scope: "@demo",
      appName: "demo",
      preset: "api",
      log: createLogger({ quiet: true }),
    });
    ctx.exec = fakeExec;
    const warn = spyOn(ctx.log, "warn");

    await syncAuditMigrations(ctx, resolveAudit({ scopeRequired: true }));

    expect(tags()).toHaveLength(2);
    expect(warn.mock.calls.map((call) => String(call[0]))).toContain(
      `audit: scopeRequired is true, but db:generate found nothing to migrate: ${SCHEMA_PATH} does not declare it yet. Set scopeRequired: true in its createAuditTable options, then run bun run db:generate.`,
    );
  });

  test("setsFrom through upgrade rewrites audit.ts to import the project's sets", async () => {
    await init({ db: {}, audit: {} });

    expect(await upgrade([`audit.setsFrom=${SETS_FROM}`], true)).toBe(0);

    const source = readFileSync(
      join(dir, "apps/backend/src/lib/audit.ts"),
      "utf8",
    );
    expect(source).toContain(`} from "@demo/shared/constants";`);
    expect(source).not.toContain("export const AUDIT_SURFACES");
    const manifest = await readManifest(dir);
    expect(manifest?.modules.audit?.answers?.setsFrom).toBe(SETS_FROM);
  });
});
