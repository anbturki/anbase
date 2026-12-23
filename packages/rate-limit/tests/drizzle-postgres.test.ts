import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import {
  createRateLimitTable,
  drizzlePostgresRateLimiter,
  pruneExpiredRateLimits,
} from "../src/drizzle-postgres";
import { rateLimitTableDdl } from "./ddl";

/**
 * Runs only with a reachable Postgres: `RATE_LIMIT_TEST_DATABASE_URL=postgres://...`.
 * Each run works in its own schema and drops it afterwards.
 */
// biome-ignore lint/suspicious/noUndeclaredEnvVars: `bun test` runs outside turbo, so no turbo cache key depends on it.
const databaseUrl = process.env.RATE_LIMIT_TEST_DATABASE_URL ?? "";
const schemaName = `rate_limit_test_${process.pid}_${Date.now()}`;
const POOL_SIZE = 10;
const WINDOW_MS = 1000;

describe.skipIf(databaseUrl === "")("drizzle-postgres rate limiter", () => {
  const client = postgres(databaseUrl, { max: POOL_SIZE, onnotice: () => {} });
  const db = drizzle(client);
  const table = createRateLimitTable({ schema: schemaName });

  function limiter(limit: number, clock?: { now: number }) {
    return drizzlePostgresRateLimiter({
      db,
      table,
      limit,
      windowMs: WINDOW_MS,
      now: clock === undefined ? undefined : () => clock.now,
    });
  }

  async function storedKeys(): Promise<string[]> {
    const rows = await db.select({ key: table.key }).from(table);
    return rows.map((row) => row.key).sort();
  }

  beforeAll(async () => {
    await client.unsafe(`create schema "${schemaName}"`);
    for (const statement of await rateLimitTableDdl({ schema: schemaName })) {
      await client.unsafe(statement);
    }
  });

  beforeEach(async () => {
    await db.execute(sql`truncate ${table}`);
  });

  afterAll(async () => {
    await client.unsafe(`drop schema "${schemaName}" cascade`);
    await client.end();
  });

  test("admits up to the limit and blocks the next request", async () => {
    const port = limiter(3, { now: 0 });
    for (let i = 0; i < 3; i++) {
      expect(await port.admit("k")).toEqual({ allowed: true });
    }
    expect((await port.admit("k")).allowed).toBe(false);
  });

  test("concurrent admits on a new key admit exactly the limit", async () => {
    const port = limiter(10, { now: 0 });
    const results = await Promise.all(
      Array.from({ length: 50 }, () => port.admit("burst")),
    );
    expect(results.filter((result) => result.allowed)).toHaveLength(10);
    const [row] = await db.select().from(table);
    expect(row?.count).toBe(11);
  });

  test("concurrent admits on an existing key admit exactly what is left", async () => {
    const port = limiter(10, { now: 0 });
    for (let i = 0; i < 4; i++) await port.admit("burst");
    const results = await Promise.all(
      Array.from({ length: 50 }, () => port.admit("burst")),
    );
    expect(results.filter((result) => result.allowed)).toHaveLength(6);
  });

  test("concurrent admits after the window ended start exactly one new window", async () => {
    const clock = { now: 0 };
    const port = limiter(5, clock);
    for (let i = 0; i < 5; i++) await port.admit("burst");
    clock.now = WINDOW_MS;
    const results = await Promise.all(
      Array.from({ length: 40 }, () => port.admit("burst")),
    );
    expect(results.filter((result) => result.allowed)).toHaveLength(5);
    const [row] = await db.select().from(table);
    expect(row?.windowStart.getTime()).toBe(WINDOW_MS);
    expect(row?.expiresAt.getTime()).toBe(2 * WINDOW_MS);
  });

  test("retryAfterMs is the time left in the window", async () => {
    const clock = { now: 0 };
    const port = limiter(1, clock);
    await port.admit("k");
    clock.now = 400;
    expect(await port.admit("k")).toEqual({
      allowed: false,
      retryAfterMs: 600,
    });
  });

  test("a blocked call does not extend the window or grow the count", async () => {
    const clock = { now: 0 };
    const port = limiter(1, clock);
    await port.admit("k");
    for (let i = 0; i < 5; i++) await port.admit("k");
    clock.now = 500;
    expect(await port.admit("k")).toEqual({
      allowed: false,
      retryAfterMs: 500,
    });
    const [row] = await db.select().from(table);
    expect(row?.count).toBe(2);
    clock.now = WINDOW_MS;
    expect((await port.admit("k")).allowed).toBe(true);
  });

  test("keys are independent", async () => {
    const port = limiter(1, { now: 0 });
    expect((await port.admit("a")).allowed).toBe(true);
    expect((await port.admit("a")).allowed).toBe(false);
    expect((await port.admit("b")).allowed).toBe(true);
  });

  test("reset starts a fresh window, and resetting an unknown key is a no-op", async () => {
    const port = limiter(1, { now: 0 });
    await port.admit("k");
    expect((await port.admit("k")).allowed).toBe(false);
    await port.reset("k");
    expect((await port.admit("k")).allowed).toBe(true);
    await expect(port.reset("never-admitted")).resolves.toBeUndefined();
  });

  test("keyPrefix keeps two limiters on one table apart", async () => {
    const options = { db, table, windowMs: WINDOW_MS, now: () => 0 };
    const signIn = drizzlePostgresRateLimiter({
      ...options,
      limit: 1,
      keyPrefix: "sign-in:",
    });
    const api = drizzlePostgresRateLimiter({
      ...options,
      limit: 1,
      keyPrefix: "api:",
    });
    expect((await signIn.admit("1.2.3.4")).allowed).toBe(true);
    expect((await api.admit("1.2.3.4")).allowed).toBe(true);
    expect(await storedKeys()).toEqual(["api:1.2.3.4", "sign-in:1.2.3.4"]);
    await signIn.reset("1.2.3.4");
    expect(await storedKeys()).toEqual(["api:1.2.3.4"]);
  });

  test("without now it windows on the database clock", async () => {
    const port = limiter(1);
    expect((await port.admit("k")).allowed).toBe(true);
    const blocked = await port.admit("k");
    if (blocked.allowed) throw new Error("expected the second call to block");
    expect(blocked.retryAfterMs).toBeGreaterThan(0);
    expect(blocked.retryAfterMs).toBeLessThanOrEqual(WINDOW_MS);
    const [row] = await db.select().from(table);
    expect(row?.expiresAt.getTime()).toBe(
      (row?.windowStart.getTime() ?? 0) + WINDOW_MS,
    );
  });

  test("pruneExpiredRateLimits deletes only ended windows", async () => {
    const clock = { now: 0 };
    const port = limiter(1, clock);
    await port.admit("old");
    clock.now = 600;
    await port.admit("fresh");
    const deleted = await pruneExpiredRateLimits({
      db,
      table,
      now: () => WINDOW_MS,
    });
    expect(deleted).toBe(1);
    expect(await storedKeys()).toEqual(["fresh"]);
  });
});

describe("drizzlePostgresRateLimiter options", () => {
  const db = drizzle.mock();
  const table = createRateLimitTable();

  test.each([
    ["limit", { limit: 0, windowMs: WINDOW_MS }],
    ["limit", { limit: 1.5, windowMs: WINDOW_MS }],
    ["windowMs", { limit: 1, windowMs: 0 }],
    ["windowMs", { limit: 1, windowMs: Number.NaN }],
  ] as const)("refuses a bad %s", (name, values) => {
    expect(() => drizzlePostgresRateLimiter({ db, table, ...values })).toThrow(
      new RegExp(`^${name} must be a positive integer`),
    );
  });
});
