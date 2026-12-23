import { describe, expect, test } from "bun:test";
import type { Sql } from "postgres";
import { countPendingMigrations } from "../src/pending-migrations";

const MIGRATIONS_FOLDER = `${import.meta.dir}/fixtures/migrations`;

/**
 * A literal fake standing in for postgres.js's `Sql`: it only implements the
 * two call shapes `countPendingMigrations` actually uses (tagged-template
 * query, single-string identifier), so it is cast rather than built out to
 * satisfy every member of the real (much larger) client interface.
 */
function fakeClient(options: {
  tableExists: boolean;
  lastCreatedAt: string | undefined;
}): Sql {
  const fake = ((first: TemplateStringsArray | string) => {
    if (typeof first === "string") return first;
    const isExistenceCheck = first.some((part) => part.includes("to_regclass"));
    if (isExistenceCheck) {
      return Promise.resolve([{ tableExists: options.tableExists }]);
    }
    const rows =
      options.lastCreatedAt === undefined
        ? []
        : [{ createdAt: options.lastCreatedAt }];
    return Promise.resolve(rows);
  }) as unknown as Sql;
  return fake;
}

describe("countPendingMigrations", () => {
  test("counts every migration as pending when the ledger table does not exist", async () => {
    const pending = countPendingMigrations({
      client: fakeClient({ tableExists: false, lastCreatedAt: undefined }),
      migrationsFolder: MIGRATIONS_FOLDER,
    });

    expect(await pending()).toBe(3);
  });

  test("counts every migration as pending when the ledger table exists but is empty", async () => {
    const pending = countPendingMigrations({
      client: fakeClient({ tableExists: true, lastCreatedAt: undefined }),
      migrationsFolder: MIGRATIONS_FOLDER,
    });

    expect(await pending()).toBe(3);
  });

  test("counts only migrations strictly newer than the last applied one", async () => {
    const pending = countPendingMigrations({
      client: fakeClient({ tableExists: true, lastCreatedAt: "1000" }),
      migrationsFolder: MIGRATIONS_FOLDER,
    });

    expect(await pending()).toBe(2);
  });

  test("treats the migration matching the last applied timestamp as already applied", async () => {
    const pending = countPendingMigrations({
      client: fakeClient({ tableExists: true, lastCreatedAt: "3000" }),
      migrationsFolder: MIGRATIONS_FOLDER,
    });

    expect(await pending()).toBe(0);
  });

  test("returns zero once the ledger is at or past every migration file", async () => {
    const pending = countPendingMigrations({
      client: fakeClient({ tableExists: true, lastCreatedAt: "999999" }),
      migrationsFolder: MIGRATIONS_FOLDER,
    });

    expect(await pending()).toBe(0);
  });
});
