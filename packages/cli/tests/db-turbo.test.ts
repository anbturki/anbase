import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Ctx, createCtx, createLogger, run } from "@anbase/scaffold";
import { modulesByIds } from "../src/discovery";
import type { BuiltInModuleId } from "../src/module-ids";
import { MIGRATION_URL_ENV_ANSWER } from "../src/modules/db/app-role-answers";

const API_WITH_TURBO: readonly BuiltInModuleId[] = [
  "base",
  "biome",
  "anbase",
  "shared",
  "db",
  "backend",
  "compose",
  "turborepo",
];

let dir: string;
let ctx: Ctx;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-db-turbo-"));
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

async function testEnv(db: Record<string, unknown>): Promise<unknown> {
  await run(ctx, modulesByIds(API_WITH_TURBO), { answers: { db } });
  const config = JSON.parse(await ctx.read("turbo.json")) as {
    tasks: Record<string, { env?: string[]; passThroughEnv?: string[] }>;
  };
  expect(config.tasks.test?.env).toBeUndefined();
  return config.tasks.test?.passThroughEnv;
}

describe("db's turbo env", () => {
  test("an empty migrationUrlEnv declares DATABASE_URL only", async () => {
    expect(await testEnv({})).toEqual(["DATABASE_URL"]);
  });

  test("a migrationUrlEnv is declared on test next to DATABASE_URL", async () => {
    const env = await testEnv({
      [MIGRATION_URL_ENV_ANSWER]: "DATABASE_MIGRATION_URL",
    });
    expect(env).toEqual(["DATABASE_URL", "DATABASE_MIGRATION_URL"]);
  });

  test("a migrationUrlEnv of DATABASE_URL is not declared twice", async () => {
    const env = await testEnv({ [MIGRATION_URL_ENV_ANSWER]: "DATABASE_URL" });
    expect(env).toEqual(["DATABASE_URL"]);
  });
});
