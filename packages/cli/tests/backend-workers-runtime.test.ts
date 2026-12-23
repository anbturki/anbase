import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Ctx, createCtx, createLogger, run } from "@anbase/scaffold";
import { modulesByIds } from "../src/discovery";
import type { BuiltInModuleId } from "../src/module-ids";
import {
  MISSING_S3_SETTING,
  runGenerated,
  S3_SETTINGS,
} from "./support/generated-harness";

const API: readonly BuiltInModuleId[] = [
  "base",
  "biome",
  "anbase",
  "shared",
  "db",
  "backend",
  "compose",
];

const DB_CLIENT = "packages/db/src/client.ts";
const STORAGE = "apps/backend/src/lib/storage.ts";

// Refused at once on any machine, so a query shows which URL it dialled.
const REQUEST_PORT = 1;
const FALLBACK_PORT = 2;

const SCHEMAS = `import { pgTable, text } from "drizzle-orm/pg-core";

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  email: text("email").notNull(),
});
`;

// better-auth's drizzleAdapter(db) keeps the db it is handed and reads
// db.select, db.query and db._.fullSchema on each call, never at
// construction (@better-auth/drizzle-adapter 1.7.5 dist/index.mjs:49-578).
// The generated auth hands it database.db at module scope, as here.
const AUTH_STYLE_QUERIES = `import { eq } from "drizzle-orm";
import { database, runWithDatabase } from "./client";
import { user } from "./schemas";

const db = database.db;

// drizzle wraps the driver's error, which names the address, in \`cause\`.
function messages(err: unknown): string {
  const found: string[] = [];
  for (let current = err; current instanceof Error; current = current.cause) {
    found.push(current.message);
  }
  return found.join(" <- ");
}

async function dialled(query: () => Promise<unknown>): Promise<string> {
  try {
    await query();
    return "connected";
  } catch (err) {
    return messages(err);
  }
}

const select = () => db.select().from(user).where(eq(user.email, "a@example.com"));
const relational = () => db.query.user.findFirst();
const request = { connectionString: "postgres://u:p@127.0.0.1:${REQUEST_PORT}/app" };

console.log(
  JSON.stringify({
    schema: Object.keys(db._.fullSchema ?? {}),
    requestSelect: await runWithDatabase(() => dialled(select), request),
    requestRelational: await runWithDatabase(() => dialled(relational), request),
    fallbackSelect: await dialled(select),
  }),
);
`;

let dir: string;
let ctx: Ctx;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-worker-runtime-"));
  ctx = await createCtx({
    cwd: dir,
    scope: "@demo",
    appName: "demo",
    preset: "api",
    target: "render",
    log: createLogger({ quiet: true }),
  });
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("the Worker db client", () => {
  test("an auth-style db held at module scope queries the request's own client, else the fallback", async () => {
    await run(ctx, modulesByIds([...API, "backend-workers"]), {});
    const result = await runGenerated(
      dir,
      {
        "client.ts": await ctx.read(DB_CLIENT),
        "schemas/index.ts": SCHEMAS,
        "auth-style.ts": AUTH_STYLE_QUERIES,
      },
      "./auth-style.ts",
      { DATABASE_URL: `postgres://u:p@127.0.0.1:${FALLBACK_PORT}/app` },
    );
    expect(result.stderr).toBe("");
    const dialled = JSON.parse(result.stdout) as Record<string, unknown>;
    expect(dialled.schema).toEqual(["user"]);
    expect(dialled.requestSelect).toContain(`127.0.0.1:${REQUEST_PORT}`);
    expect(dialled.requestRelational).toContain(`127.0.0.1:${REQUEST_PORT}`);
    expect(dialled.fallbackSelect).toContain(`127.0.0.1:${FALLBACK_PORT}`);
  });
});

const IMPORT_STORE = `const { storage } = await import("./storage");
console.log("imported");
console.log(await storage.presignGet("a.txt", 60));
`;

const ASSERT_AT_STARTUP = `const { assertStorageConfigured } = await import("./storage");
assertStorageConfigured();
console.log("started");
`;

const STORE_VARIANTS = {
  "without backend-workers": [...API, "storage"],
  "on the backend Worker": [...API, "storage", "backend-workers"],
} as const satisfies Record<string, readonly BuiltInModuleId[]>;

for (const [variant, ids] of Object.entries(STORE_VARIANTS)) {
  describe(`the generated store on Bun, ${variant}`, () => {
    async function generatedStore(): Promise<string> {
      await run(ctx, modulesByIds(ids), {});
      return ctx.read(STORAGE);
    }

    test("imports without S3 settings, and fails on first use", async () => {
      const result = await runGenerated(
        dir,
        { "storage.ts": await generatedStore(), "start.ts": IMPORT_STORE },
        "./start.ts",
        {},
      );
      expect(result.stdout).toBe("imported\n");
      expect(result.exitCode).not.toBe(0);
      expect(result.stderr).toContain(MISSING_S3_SETTING);
    });

    test("with S3 set the first use builds the store", async () => {
      const result = await runGenerated(
        dir,
        { "storage.ts": await generatedStore(), "start.ts": IMPORT_STORE },
        "./start.ts",
        S3_SETTINGS,
      );
      expect(result.stderr).toBe("");
      expect(result.stdout).toStartWith(
        "imported\nhttp://127.0.0.1:9/uploads/a.txt?",
      );
    });

    test("assertStorageConfigured fails at startup when a setting is missing", async () => {
      const result = await runGenerated(
        dir,
        { "storage.ts": await generatedStore(), "start.ts": ASSERT_AT_STARTUP },
        "./start.ts",
        {},
      );
      expect(result.exitCode).not.toBe(0);
      expect(result.stderr).toContain(MISSING_S3_SETTING);
      expect(result.stdout).not.toContain("started");
    });

    test("assertStorageConfigured passes with S3 set", async () => {
      const result = await runGenerated(
        dir,
        { "storage.ts": await generatedStore(), "start.ts": ASSERT_AT_STARTUP },
        "./start.ts",
        S3_SETTINGS,
      );
      expect(result.stderr).toBe("");
      expect(result.stdout).toBe("started\n");
    });
  });
}
