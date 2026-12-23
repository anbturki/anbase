import { describe, expect, test } from "bun:test";
import { drizzle } from "drizzle-orm/postgres-js";
import { createRequestScopedPostgresDb } from "../src/scoped-postgres-db";
import { queryParts } from "./query-parts";

const fallbackUrl = "postgres://user:pass@localhost:59999/fallback";
const requestUrl = "postgres://user:pass@localhost:59998/request";

describe("createRequestScopedPostgresDb", () => {
  test("falls back to the lazy fallback config when no request scope is active", () => {
    const { queryClient } = createRequestScopedPostgresDb({
      fallback: () => ({ url: fallbackUrl, schema: {} }),
    });
    expect(queryClient.options.host).toEqual(["localhost"]);
    expect(queryClient.options.port).toEqual([59999]);
  });

  test("reuses the same fallback instance across accesses", () => {
    let calls = 0;
    const { queryClient } = createRequestScopedPostgresDb({
      fallback: () => {
        calls += 1;
        return { url: fallbackUrl, schema: {} };
      },
    });
    void queryClient.options;
    void queryClient.options;
    expect(calls).toBe(1);
  });

  test("throws when no request scope is active and no fallback is configured", () => {
    const { queryClient } =
      createRequestScopedPostgresDb<Record<string, never>>();
    expect(() => queryClient.options).toThrow(/no fallback was configured/);
  });

  test("runWithPostgresDb scopes db/queryClient to the request-built client", () => {
    const { queryClient, runWithPostgresDb } = createRequestScopedPostgresDb({
      fallback: () => ({ url: fallbackUrl, schema: {} }),
    });

    runWithPostgresDb({ url: requestUrl, schema: {} }, () => {
      expect(queryClient.options.port).toEqual([59998]);
    });

    // Scope no longer active - falls back again.
    expect(queryClient.options.port).toEqual([59999]);
  });

  test("concurrent requests each see their own scoped client, never each other's", async () => {
    const { queryClient, runWithPostgresDb } = createRequestScopedPostgresDb();

    const [a, b] = await Promise.all([
      runWithPostgresDb({ url: requestUrl, schema: {} }, async () => {
        await Bun.sleep(10);
        return queryClient.options.port;
      }),
      runWithPostgresDb(
        { url: "postgres://user:pass@localhost:59997/other", schema: {} },
        async () => {
          return queryClient.options.port;
        },
      ),
    ]);

    expect(a).toEqual([59998]);
    expect(b).toEqual([59997]);
  });

  test("queryClient is callable and keeps its methods and properties", async () => {
    const { queryClient } = createRequestScopedPostgresDb({
      fallback: () => ({ url: fallbackUrl, schema: {} }),
    });
    const query = queryClient`select ${1}`;
    expect(queryParts(query).args).toEqual([1]);
    expect(queryParts(queryClient.unsafe("select 1")).strings).toEqual([
      "select 1",
    ]);
    expect(Object.keys(queryClient)).toContain("options");
    await queryClient.end();
  });

  test("db.$client keeps the postgres.js client's own properties", () => {
    const { db } = createRequestScopedPostgresDb({
      fallback: () => ({ url: fallbackUrl, schema: {} }),
    });
    expect(db.$client.options.port).toEqual([59999]);
  });

  test("drizzle(queryClient) constructs", () => {
    const { db, queryClient } = createRequestScopedPostgresDb({
      fallback: () => ({ url: fallbackUrl, schema: {} }),
    });
    const built = drizzle(queryClient);
    expect(built.$client.options).toBe(db.$client.options);
    expect(built.$client.options.port).toEqual([59999]);
  });
});
