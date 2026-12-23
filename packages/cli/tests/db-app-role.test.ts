import { afterEach, beforeEach, describe, expect, test } from "bun:test";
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
import { type Ctx, createCtx, recordModule } from "@anbase/scaffold";
import { parseAnswers } from "../src/answers";
import dbModule from "../src/modules/db";
import {
  type AppRoleState,
  MIGRATION_URL_ENV_ANSWER,
  resolveAppRole,
} from "../src/modules/db/app-role-answers";
import {
  AppRoleDeltaError,
  appRoleMigration,
  appRoleStatements,
  parseAppRoleHeader,
} from "../src/modules/db/app-role-sql";

const ON: AppRoleState = {
  role: "app_user",
  access: "dml",
  schema: "public",
  revokePublicCreate: true,
  ledgerRead: true,
};
const OFF: AppRoleState = { ...ON, role: "" };

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-db-app-role-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("app-role answers", () => {
  test("default to off, dml on public, with the ledger readable", () => {
    expect(resolveAppRole({}, "postgres")).toEqual({
      ...OFF,
      role: "",
    });
  });

  test("reject names Postgres reserves and the owner role", () => {
    for (const role of ["public", "pg_app", "current_user"]) {
      expect(() => resolveAppRole({ appRole: role }, "postgres")).toThrow(
        "reserves",
      );
    }
    expect(() => resolveAppRole({ appRole: "postgres" }, "postgres")).toThrow(
      "must differ from db.user",
    );
    expect(() => resolveAppRole({ appRole: "App-User" }, "postgres")).toThrow(
      "lowercase Postgres identifier",
    );
    expect(() =>
      resolveAppRole({ appRole: "app", appRoleAccess: "write" }, "postgres"),
    ).toThrow("dml, read");
  });
});

describe("app-role statements", () => {
  test("a first migration creates the role and grants dml, sequences and the ledger", () => {
    const sql = appRoleStatements(null, ON).join("\n");
    expect(sql).toContain(
      `CREATE ROLE "app_user" NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;`,
    );
    expect(sql).toContain(`REVOKE CREATE ON SCHEMA "public" FROM PUBLIC;`);
    expect(sql).toContain(
      `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "public" TO "app_user";`,
    );
    expect(sql).toContain(
      `ALTER DEFAULT PRIVILEGES IN SCHEMA "public" GRANT USAGE ON SEQUENCES TO "app_user";`,
    );
    expect(sql).toContain(
      `GRANT SELECT ON TABLE "drizzle"."__drizzle_migrations" TO "app_user";`,
    );
  });

  test("read access grants select only and no sequences", () => {
    const sql = appRoleStatements(null, { ...ON, access: "read" }).join("\n");
    expect(sql).toContain(
      `GRANT SELECT ON ALL TABLES IN SCHEMA "public" TO "app_user";`,
    );
    expect(sql).not.toContain("INSERT");
    expect(sql).not.toContain("SEQUENCES");
  });

  test("unchanged answers need no migration, and off stays off", () => {
    expect(appRoleStatements(ON, ON)).toEqual([]);
    expect(appRoleStatements(null, OFF)).toEqual([]);
  });

  test("dml to read revokes only the writes", () => {
    expect(appRoleStatements(ON, { ...ON, access: "read" })).toEqual([
      `REVOKE INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "public" FROM "app_user";`,
      `ALTER DEFAULT PRIVILEGES IN SCHEMA "public" REVOKE INSERT, UPDATE, DELETE ON TABLES FROM "app_user";`,
      `REVOKE USAGE ON ALL SEQUENCES IN SCHEMA "public" FROM "app_user";`,
      `ALTER DEFAULT PRIVILEGES IN SCHEMA "public" REVOKE USAGE ON SEQUENCES FROM "app_user";`,
    ]);
  });

  test("the ledger grant follows appRoleLedgerRead both ways", () => {
    const off = { ...ON, ledgerRead: false };
    expect(appRoleStatements(ON, off).join("\n")).toContain(
      `REVOKE SELECT ON TABLE "drizzle"."__drizzle_migrations" FROM "app_user";`,
    );
    expect(appRoleStatements(off, ON).join("\n")).toContain(
      `GRANT SELECT ON TABLE "drizzle"."__drizzle_migrations" TO "app_user";`,
    );
  });

  test("turning the role off revokes its grants and keeps the role", () => {
    const sql = appRoleStatements(ON, OFF).join("\n");
    expect(sql).toContain(
      `REVOKE SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "public" FROM "app_user";`,
    );
    expect(sql).not.toContain("DROP ROLE");
  });

  test("a new schema moves the grants", () => {
    const sql = appRoleStatements(ON, { ...ON, schema: "app" }).join("\n");
    expect(sql).toContain(`REVOKE USAGE ON SCHEMA "public" FROM "app_user";`);
    expect(sql).toContain(`GRANT USAGE ON SCHEMA "app" TO "app_user";`);
  });

  test("a rename and re-granting CREATE to PUBLIC are refused", () => {
    expect(() => appRoleStatements(ON, { ...ON, role: "other" })).toThrow(
      AppRoleDeltaError,
    );
    expect(() =>
      appRoleStatements(ON, { ...ON, revokePublicCreate: false }),
    ).toThrow(AppRoleDeltaError);
  });

  test("the migration header records the state it leaves", () => {
    const sql = appRoleMigration(ON, appRoleStatements(null, ON));
    expect(parseAppRoleHeader(sql)).toEqual(ON);
    expect(sql).toContain("\n--> statement-breakpoint\n");
    expect(parseAppRoleHeader("-- Custom SQL migration file")).toBeNull();
    const tampered = sql.replace('"role":"app_user"', '"role":"x\\"; drop"');
    expect(parseAppRoleHeader(tampered)).toBeNull();
  });
});

const JOURNAL = "packages/db/drizzle/meta/_journal.json";

function tags(): string[] {
  const journal = JSON.parse(readFileSync(join(dir, JOURNAL), "utf8")) as {
    entries: { tag: string }[];
  };
  return journal.entries.map((entry) => entry.tag);
}

function migration(tag: string): string {
  return readFileSync(join(dir, `packages/db/drizzle/${tag}.sql`), "utf8");
}

interface GenerateCall {
  args: readonly string[];
  env: Readonly<Record<string, string>>;
}

// Stands in for `bun run db:generate --custom --name=<n>`: drizzle-kit 0.31
// appends a journal entry and writes its placeholder file.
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
      writeFileSync(
        join(dir, `packages/db/drizzle/${tag}.sql`),
        "-- Custom SQL migration file, put your code below! --",
      );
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
  });
  fakeDrizzleKit(ctx, calls);
  return ctx;
}

async function applyDb(
  calls: GenerateCall[],
  answers: Record<string, unknown>,
): Promise<void> {
  const ctx = await diskCtx(calls);
  await dbModule.apply(ctx, answers);
  recordModule(ctx.manifest, "db", dbModule.version, answers);
  await ctx.saveManifest();
}

describe("db app-role migration on disk", () => {
  test("off by default: no migration, test or initdb script", async () => {
    const calls: GenerateCall[] = [];
    await applyDb(calls, {});
    expect(calls).toEqual([]);
    expect(existsSync(join(dir, "packages/db/src/app-role.test.ts"))).toBe(
      false,
    );
    expect(existsSync(join(dir, "packages/db/drizzle"))).toBe(false);
  });

  test("writes the grants into the file drizzle-kit creates, through db:generate", async () => {
    const calls: GenerateCall[] = [];
    await applyDb(calls, { appRole: "app_user" });

    expect(calls).toHaveLength(1);
    expect(calls[0]?.args).toEqual([
      "run",
      "db:generate",
      "--custom",
      "--name=app_role_grants",
    ]);
    expect(calls[0]?.env).toEqual({
      DATABASE_MIGRATION_URL: "postgres://postgres:postgres@localhost:5432/app",
    });
    expect(tags()).toEqual(["0000_app_role_grants"]);
    expect(parseAppRoleHeader(migration("0000_app_role_grants"))).toEqual(ON);
  });

  test("same answers add nothing; a changed answer adds a delta and leaves the first file alone", async () => {
    const calls: GenerateCall[] = [];
    await applyDb(calls, { appRole: "app_user" });
    const first = migration("0000_app_role_grants");

    await applyDb(calls, { appRole: "app_user" });
    expect(tags()).toEqual(["0000_app_role_grants"]);

    await applyDb(calls, { appRole: "app_user", appRoleAccess: "read" });
    expect(tags()).toEqual(["0000_app_role_grants", "0001_app_role_grants"]);
    expect(migration("0000_app_role_grants")).toBe(first);
    const delta = migration("0001_app_role_grants");
    expect(delta).toContain(
      `REVOKE INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "public" FROM "app_user";`,
    );
    expect(delta).not.toContain("CREATE ROLE");
  });

  test("an empty custom migration a failed run left is filled, not duplicated", async () => {
    const calls: GenerateCall[] = [];
    const ctx = await diskCtx(calls);
    await ctx.exec("bun", [
      "run",
      "db:generate",
      "--custom",
      "--name=app_role_grants",
    ]);
    calls.length = 0;

    await applyDb(calls, { appRole: "app_user" });
    expect(calls).toEqual([]);
    expect(tags()).toEqual(["0000_app_role_grants"]);
    expect(parseAppRoleHeader(migration("0000_app_role_grants"))).toEqual(ON);
  });

  test("a rename is refused before drizzle-kit runs", async () => {
    const calls: GenerateCall[] = [];
    await applyDb(calls, { appRole: "app_user" });
    await expect(applyDb(calls, { appRole: "other_role" })).rejects.toThrow(
      "cannot change from app_user to other_role",
    );
    expect(calls).toHaveLength(1);
  });

  test("migrationUrlEnv moves drizzle.config and the grant tests to that variable", async () => {
    const calls: GenerateCall[] = [];
    await applyDb(calls, {
      appRole: "app_user",
      [MIGRATION_URL_ENV_ANSWER]: "DATABASE_MIGRATION_URL",
    });
    const config = readFileSync(
      join(dir, "packages/db/drizzle.config.ts"),
      "utf8",
    );
    expect(config).toContain("url: process.env.DATABASE_MIGRATION_URL,");
    expect(calls[0]?.env.DATABASE_MIGRATION_URL).toBeDefined();
    const grants = readFileSync(
      join(dir, "packages/db/src/app-role.test.ts"),
      "utf8",
    );
    expect(grants).toContain('const OWNER_URL_ENV = "DATABASE_MIGRATION_URL";');
    const env = readFileSync(join(dir, ".env.example"), "utf8");
    expect(env).toContain(
      "DATABASE_MIGRATION_URL=postgres://postgres:postgres@localhost:5432/app",
    );
    const pkg = JSON.parse(
      readFileSync(join(dir, "packages/db/package.json"), "utf8"),
    ) as { scripts: Record<string, string> };
    expect(pkg.scripts["test:app-role"]).toBe(
      "bun --env-file=../../.env test ./src/app-role.test.ts",
    );
  });
});

const TODAYS_DRIZZLE_CONFIG = `import { defineConfig } from "drizzle-kit";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is not set");
}

export default defineConfig({
  out: "./drizzle",
  schema: "./src/schemas",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL,
  },
});
`;

describe("db app-role render", () => {
  test("defaults render drizzle.config.ts exactly as before", async () => {
    const ctx = await createCtx({
      cwd: dir,
      scope: "@demo",
      appName: "demo",
      preset: "api",
      target: "render",
    });
    await dbModule.apply(ctx, {});
    expect(await ctx.read("packages/db/drizzle.config.ts")).toBe(
      TODAYS_DRIZZLE_CONFIG,
    );
    expect(await ctx.exists("packages/db/initdb")).toBe(false);
  });

  test("a render writes the tests but never a migration", async () => {
    const ctx = await createCtx({
      cwd: dir,
      scope: "@demo",
      appName: "demo",
      preset: "api",
      target: "render",
    });
    await dbModule.apply(ctx, { appRole: "app_user", appRoleAccess: "read" });
    expect(await ctx.exists("packages/db/src/app-role.test.ts")).toBe(true);
    expect(await ctx.exists("packages/db/drizzle")).toBe(false);
    const grants = await ctx.read("packages/db/src/app-role.test.ts");
    expect(grants).toContain("deny insert, update and delete");
    expect(grants).toContain(
      "no existing table in the schema lets the app role write",
    );
    expect(ctx.recorded.some((c) => c.args.includes("db:generate"))).toBe(
      false,
    );
  });
});

describe("db app-role + compose", () => {
  async function composeCtx(dbAnswers: Record<string, unknown>): Promise<Ctx> {
    const ctx = await createCtx({
      cwd: dir,
      scope: "@demo",
      appName: "demo",
      preset: "api",
      target: "render",
    });
    await ctx.write(
      "compose.yaml",
      "services:\n  backend:\n    image: backend\n",
    );
    recordModule(ctx.manifest, "db", dbModule.version, dbAnswers);
    return ctx;
  }

  const event = { id: "compose", version: "0.3.0", answers: {} };

  function field(value: unknown, key: string): unknown {
    if (typeof value !== "object" || value === null) return undefined;
    return Object.getOwnPropertyDescriptor(value, key)?.value;
  }

  async function backendDatabaseUrl(ctx: Ctx): Promise<unknown> {
    const compose = Bun.YAML.parse(await ctx.read("compose.yaml"));
    const backend = field(field(compose, "services"), "backend");
    return field(field(backend, "environment"), "DATABASE_URL");
  }

  test("default compose postgres has no initdb mount", async () => {
    const ctx = await composeCtx({});
    await dbModule.onSiblingApplied?.(ctx, event);
    const compose = await ctx.read("compose.yaml");
    expect(compose).not.toContain("docker-entrypoint-initdb.d");
    expect(await ctx.exists("packages/db/initdb/app-role.sql")).toBe(false);
  });

  test("an app role gets LOGIN from an initdb script reading its password env", async () => {
    const ctx = await composeCtx({
      appRole: "app_user",
      appRolePasswordEnv: "APP_PW",
    });
    await dbModule.onSiblingApplied?.(ctx, event);
    const compose = await ctx.read("compose.yaml");
    expect(compose).toContain(
      "./packages/db/initdb:/docker-entrypoint-initdb.d:ro",
    );
    expect(compose).toContain(`APP_PW: \${APP_PW:?set APP_PW in .env}`);
    const script = await ctx.read("packages/db/initdb/app-role.sql");
    expect(script).toContain("\\getenv password APP_PW\n");
    expect(script).toContain(
      `CREATE ROLE "app_user" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD :'password';`,
    );
    expect(await ctx.read(".env.example")).toContain("APP_PW=app_role");
  });

  test("appRolePassword sets the dev password .env.example gives the app role", async () => {
    const ctx = await composeCtx({
      appRole: "app_user",
      appRolePassword: "local-dev.pw",
    });
    await dbModule.onSiblingApplied?.(ctx, event);
    expect(await ctx.read(".env.example")).toContain(
      "DATABASE_APP_ROLE_PASSWORD=local-dev.pw",
    );
  });

  test("an appRolePassword that would need escaping in DATABASE_URL is refused", () => {
    expect(() =>
      parseAnswers(["db.appRolePassword=p@ss:word"], [dbModule]),
    ).toThrow("letters, digits and . _ ~ - only");
  });

  test("the backend connects as the app role, owner credentials stay out of it", async () => {
    const ctx = await composeCtx({ appRole: "app_user" });
    await dbModule.onSiblingApplied?.(ctx, event);
    expect(await backendDatabaseUrl(ctx)).toBe(
      `postgres://app_user:\${DATABASE_APP_ROLE_PASSWORD:?set DATABASE_APP_ROLE_PASSWORD in .env}@postgres:5432/app`,
    );
  });

  test("without an app role the backend connects as the owner, as before", async () => {
    const ctx = await composeCtx({});
    await dbModule.onSiblingApplied?.(ctx, event);
    expect(await backendDatabaseUrl(ctx)).toBe(
      "postgres://postgres:postgres@postgres:5432/app",
    );
  });
});

describe("db app-role runtime and owner URLs", () => {
  function envLines(): string[] {
    return readFileSync(join(dir, ".env.example"), "utf8")
      .split("\n")
      .filter((line) => /^[A-Z_]+=/.test(line));
  }

  test("DATABASE_URL names the app role and DATABASE_MIGRATION_URL the owner", async () => {
    await applyDb([], { appRole: "app_user" });
    expect(envLines()).toEqual([
      "DATABASE_APP_ROLE_PASSWORD=app_role",
      `DATABASE_URL=postgres://app_user:\${DATABASE_APP_ROLE_PASSWORD}@localhost:5432/app`,
      "DATABASE_MIGRATION_URL=postgres://postgres:postgres@localhost:5432/app",
    ]);
    const config = readFileSync(
      join(dir, "packages/db/drizzle.config.ts"),
      "utf8",
    );
    expect(config).toContain("url: process.env.DATABASE_MIGRATION_URL,");
  });

  test("without an app role only the owner DATABASE_URL is written", async () => {
    await applyDb([], {});
    expect(envLines()).toEqual([
      "DATABASE_URL=postgres://postgres:postgres@localhost:5432/app",
    ]);
  });

  test("migrationUrlEnv cannot point migrations at the app role's DATABASE_URL", async () => {
    await expect(
      applyDb([], { appRole: "app_user", migrationUrlEnv: "DATABASE_URL" }),
    ).rejects.toThrow("cannot be DATABASE_URL while appRole is set");
  });
});
