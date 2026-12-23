import { describe, expect, test } from "bun:test";
import { getTableConfig } from "drizzle-orm/pg-core";
import {
  createRateLimitTable,
  DEFAULT_RATE_LIMIT_TABLE,
} from "../src/drizzle-postgres";
import { rateLimitTableDdl } from "./ddl";

describe("createRateLimitTable", () => {
  test("defaults to rate_limits in the search path, one row per key", async () => {
    const config = getTableConfig(createRateLimitTable());
    expect(config.name).toBe(DEFAULT_RATE_LIMIT_TABLE.tableName);
    expect(config.schema).toBeUndefined();
    expect(await rateLimitTableDdl()).toEqual([
      'CREATE TABLE "rate_limits" (\n\t"key" text PRIMARY KEY NOT NULL,\n\t"count" integer NOT NULL,\n\t"window_start" timestamp (3) with time zone NOT NULL,\n\t"expires_at" timestamp (3) with time zone NOT NULL\n);\n',
      'CREATE INDEX "rate_limits_expires_at_idx" ON "rate_limits" USING btree ("expires_at");',
    ]);
  });

  test("takes a table name and a schema", async () => {
    const [create, index] = await rateLimitTableDdl({
      tableName: "api_limits",
      schema: "limits",
    });
    expect(create).toStartWith('CREATE TABLE "limits"."api_limits" (');
    expect(index).toBe(
      'CREATE INDEX "api_limits_expires_at_idx" ON "limits"."api_limits" USING btree ("expires_at");',
    );
  });

  test("declares no foreign keys", () => {
    expect(getTableConfig(createRateLimitTable()).foreignKeys).toEqual([]);
  });
});
