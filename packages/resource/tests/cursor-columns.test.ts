import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import {
  bigserial,
  date,
  doublePrecision,
  numeric,
  pgSchema,
  real,
  serial,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { createDrizzleRepository, plainCursorCodec } from "../src/drizzle";
import {
  CURSOR_COLUMN_ROLE,
  cursorValueCheck,
} from "../src/drizzle/cursor-values";
import { ResourceConfigError } from "../src/errors";
import type { ResourceRepository } from "../src/repository-port";

/**
 * Column types the package takes directly (the generator never writes them):
 * every page is reached once, and a forged cursor falls back to page one.
 * Runs only with `RESOURCE_TEST_DATABASE_URL=postgres://...`.
 */
// biome-ignore lint/suspicious/noUndeclaredEnvVars: `bun test` runs outside turbo, so no turbo cache key depends on it.
const databaseUrl = process.env.RESOURCE_TEST_DATABASE_URL ?? "";
const schemaName = `resource_cursor_${process.pid}_${Date.now()}`;
const schema = pgSchema(schemaName);
const NONE = { scopeId: null };
const PAGE = { default: 2, max: 2 };
const MAX_PAGES = 20;

const reals = schema.table("reals", {
  id: serial("id").primaryKey(),
  score: real("score").notNull(),
});
const doubles = schema.table("doubles", {
  id: serial("id").primaryKey(),
  score: doublePrecision("score").notNull(),
});
const bigs = schema.table("bigs", {
  id: bigserial("id", { mode: "bigint" }).primaryKey(),
  label: text("label").notNull(),
});
const stamped = schema.table("stamped", {
  id: serial("id").primaryKey(),
  at: timestamp("at", {
    withTimezone: true,
    mode: "string",
    precision: 3,
  }).notNull(),
});
const unsupported = schema.table("unsupported", {
  id: serial("id").primaryKey(),
  amount: numeric("amount").notNull(),
  day: date("day").notNull(),
});

/** Every row id across the pages, refusing to walk more than MAX_PAGES. */
async function walk<Row extends { id: unknown }>(
  repository: ResourceRepository<Row, never, never, unknown>,
): Promise<string[]> {
  const ids: string[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = await repository.list(NONE, { cursor });
    ids.push(...result.items.map((row) => String(row.id)));
    if (result.nextCursor === null) return ids;
    cursor = result.nextCursor;
  }
  throw new Error(`still paging after ${MAX_PAGES} pages: ${ids.join(",")}`);
}

function forged(sortValue: string, id: string): string {
  return plainCursorCodec.encode({ sortValue, id });
}

describe.skipIf(databaseUrl === "")("cursor columns on Postgres", () => {
  const client = postgres(databaseUrl, { max: 2, onnotice: () => {} });
  const db = drizzle(client);

  beforeAll(async () => {
    await client.unsafe(`create schema "${schemaName}"`);
    const statements = await generateMigration(
      generateDrizzleJson({}),
      generateDrizzleJson({ reals, doubles, bigs, stamped }),
    );
    for (const statement of statements) await client.unsafe(statement);
    await db
      .insert(reals)
      .values([1.5, 2.5, 3.5, 4.5, 5.5].map((score) => ({ score })));
    await db
      .insert(doubles)
      .values(
        [0.1, 1e-7, 1e20, Number.NaN, Number.NEGATIVE_INFINITY].map(
          (score) => ({ score }),
        ),
      );
    await db
      .insert(bigs)
      .values(["a", "b", "c", "d", "e"].map((label) => ({ label })));
    await db.insert(stamped).values(
      [1, 2, 3, 4, 5].map((day) => ({
        at: `2026-01-0${day} 00:00:00.123+00`,
      })),
    );
  });

  afterAll(async () => {
    await client.unsafe(`drop schema "${schemaName}" cascade`);
    await client.end();
  });

  test("a real sort column reaches every row once, then stops", async () => {
    const repository = createDrizzleRepository(() => db, reals, {
      name: "real",
      id: "id",
      sort: "score",
      pageSize: PAGE,
    });
    const ids = await walk(repository);
    expect(ids).toHaveLength(5);
    expect(new Set(ids).size).toBe(5);
  });

  test("a double precision sort column, exponents, NaN and infinity included, pages through", async () => {
    const repository = createDrizzleRepository(() => db, doubles, {
      name: "double",
      id: "id",
      sort: "score",
      direction: "asc",
      pageSize: PAGE,
    });
    expect(new Set(await walk(repository)).size).toBe(5);
  });

  test("a bigint id pages through, and a forged one falls back to page one", async () => {
    const repository = createDrizzleRepository(() => db, bigs, {
      name: "big",
      id: "id",
      pageSize: PAGE,
    });
    expect(new Set(await walk(repository)).size).toBe(5);
    const first = await repository.list(NONE, {});
    for (const id of ["abc", "99999999999999999999", "1.5"]) {
      const page = await repository.list(NONE, { cursor: forged(id, id) });
      expect(page.items.map((row) => row.id)).toEqual(
        first.items.map((row) => row.id),
      );
    }
  });

  test("a string-mode timestamp sort pages through, and forged values fall back", async () => {
    const repository = createDrizzleRepository(() => db, stamped, {
      name: "stamp",
      id: "id",
      sort: "at",
      pageSize: PAGE,
    });
    expect(new Set(await walk(repository)).size).toBe(5);
    const first = await repository.list(NONE, {});
    for (const at of [
      "12",
      "not-a-date",
      "2026-02-30 00:00:00+00",
      "2026-01-01 25:00:00",
    ]) {
      const page = await repository.list(NONE, { cursor: forged(at, "1") });
      expect(page.items.map((row) => row.id)).toEqual(
        first.items.map((row) => row.id),
      );
    }
  });

  test("an integer id or real sort value Postgres cannot hold falls back to page one", async () => {
    const repository = createDrizzleRepository(() => db, reals, {
      name: "real",
      id: "id",
      sort: "score",
      pageSize: PAGE,
    });
    const first = await repository.list(NONE, {});
    const cursors = [
      forged("2.5", "99999999999999"),
      forged("2.5", "2147483648"),
      forged("1e39", "1"),
      forged("1e-50", "1"),
      forged("abc", "1"),
      forged("7e-46", "1"),
    ];
    for (const cursor of cursors) {
      const page = await repository.list(NONE, { cursor });
      expect(page.items.map((row) => row.id)).toEqual(
        first.items.map((row) => row.id),
      );
    }
  });
});

describe("cursor column types the repository refuses", () => {
  test("a numeric sort, a date sort or a date id is refused before any query", () => {
    let queried = false;
    const executor = () => {
      queried = true;
      throw new Error("never queried");
    };
    for (const options of [
      { name: "x", id: "id", sort: "amount" },
      { name: "x", id: "id", sort: "day" },
      { name: "x", id: "day" },
    ] as const) {
      expect(() =>
        createDrizzleRepository(executor, unsupported, options),
      ).toThrow(ResourceConfigError);
    }
    expect(queried).toBe(false);
  });
});

describe("cursor values Postgres prints back", () => {
  const real = cursorValueCheck("x", CURSOR_COLUMN_ROLE.sort, reals.score);
  const double = cursorValueCheck("x", CURSOR_COLUMN_ROLE.sort, doubles.score);

  test.each(["3.4028235e+38", "1e-45", "-0", "NaN", "-Infinity", ".5"])(
    "a real cursor of %s is taken",
    (value) => expect(real(value)).toBe(true),
  );

  test.each(["3.40282357e38", "7e-46", "0x10", "1e", ""])(
    "a real cursor of %s is refused",
    (value) => expect(real(value)).toBe(false),
  );

  test("a double takes its own extremes and refuses past them", () => {
    expect(double("1.7976931348623157e+308")).toBe(true);
    expect(double("5e-324")).toBe(true);
    expect(double("1.7976931348623159e308")).toBe(false);
    expect(double("2e-324")).toBe(false);
  });
});
