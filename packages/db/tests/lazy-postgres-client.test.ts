import { describe, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { createLazySingleton, createPostgresDb } from "../src/index";
import { queryParts } from "./query-parts";

const unreachableUrl = "postgres://user:pass@localhost:59999/db";

/** Set to a reachable Postgres to also run a real query: `DB_TEST_DATABASE_URL=postgres://...`. */
// biome-ignore lint/suspicious/noUndeclaredEnvVars: `bun test` runs outside turbo, so no turbo cache key depends on it.
const databaseUrl = process.env.DB_TEST_DATABASE_URL ?? "";

function lazyDatabase(url: string) {
  return createLazySingleton(() =>
    createPostgresDb({ url, schema: {}, options: { max: 3 } }),
  );
}

describe("createLazySingleton over createPostgresDb", () => {
  test("queryClient keeps the postgres.js client's own properties", () => {
    const database = lazyDatabase(unreachableUrl);
    expect(database.queryClient.options.max).toBe(3);
    expect(typeof database.queryClient.end).toBe("function");
    expect(typeof database.queryClient.unsafe).toBe("function");
  });

  test("drizzle(queryClient) constructs", () => {
    const database = lazyDatabase(unreachableUrl);
    const db = drizzle(database.queryClient);
    expect(db.$client.options).toBe(database.db.$client.options);
  });

  test("a tagged-template call and a method call reach the real client", async () => {
    const database = lazyDatabase(unreachableUrl);
    const query = database.queryClient`select ${1}`;
    expect(queryParts(query).strings).toEqual(["select ", ""]);
    expect(queryParts(query).args).toEqual([1]);
    expect(queryParts(database.queryClient.unsafe("select 1")).strings).toEqual(
      ["select 1"],
    );
    await database.queryClient.end();
  });
});

describe.skipIf(databaseUrl === "")(
  "createLazySingleton over createPostgresDb against Postgres",
  () => {
    test("drizzle(queryClient) runs a query", async () => {
      const database = lazyDatabase(databaseUrl);
      const db = drizzle(database.queryClient);
      const rows = await db.execute(sql`select 1 as one`);
      expect(rows[0]).toEqual({ one: 1 });
      const [row] = await database.queryClient`select ${2}::int as two`;
      expect(row).toEqual({ two: 2 });
      await database.queryClient.end();
    });
  },
);
