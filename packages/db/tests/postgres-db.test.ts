import { describe, expect, test } from "bun:test";
import { createPostgresDb } from "../src/postgres-db";

const url = "postgres://user:pass@localhost:59999/db";

describe("createPostgresDb", () => {
  test("returns a db and a queryClient without connecting", () => {
    const { db, queryClient } = createPostgresDb({ url, schema: {} });
    expect(db).toBeDefined();
    expect(typeof queryClient).toBe("function");
  });

  test("passes options through to the underlying postgres() call", () => {
    const { queryClient } = createPostgresDb({
      url,
      schema: {},
      options: { max: 3, prepare: false, fetch_types: false },
    });
    expect(queryClient.options.max).toBe(3);
    expect(queryClient.options.prepare).toBe(false);
    expect(queryClient.options.fetch_types).toBe(false);
  });

  test("db is built from the same queryClient instance returned alongside it", () => {
    const { db, queryClient } = createPostgresDb({ url, schema: {} });
    expect(db.$client).toBe(queryClient);
  });
});
