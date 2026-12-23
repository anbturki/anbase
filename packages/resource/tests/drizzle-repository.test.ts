import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import { createKeysetCursorCodec } from "@anbase/db";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import { eq, sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { createDrizzleRepository, plainCursorCodec } from "../src/drizzle";
import {
  ResourceConfigError,
  ResourceConflictError,
  ResourceScopeMissingError,
} from "../src/errors";
import { countersIn, notesIn } from "./support/tables";

/**
 * Runs only with a reachable Postgres: `RESOURCE_TEST_DATABASE_URL=postgres://...`.
 * Each run works in its own schema and drops it afterwards.
 */
// biome-ignore lint/suspicious/noUndeclaredEnvVars: `bun test` runs outside turbo, so no turbo cache key depends on it.
const databaseUrl = process.env.RESOURCE_TEST_DATABASE_URL ?? "";
const schemaName = `resource_test_${process.pid}_${Date.now()}`;
const ACCOUNT = "acct_1";
const OTHER_ACCOUNT = "acct_2";
const MISSING_ID = "00000000-0000-4000-8000-000000000000";

describe.skipIf(databaseUrl === "")(
  "createDrizzleRepository on Postgres",
  () => {
    const client = postgres(databaseUrl, { max: 2, onnotice: () => {} });
    const db = drizzle(client);
    const notes = notesIn(schemaName);
    const counters = countersIn(schemaName);
    const repository = createDrizzleRepository(() => db, notes, {
      name: "note",
      id: "id",
      scope: "accountId",
      sort: "createdAt",
      softDelete: "deletedAt",
      pageSize: { default: 2, max: 3 },
    });
    const scope = { scopeId: ACCOUNT };
    const other = { scopeId: OTHER_ACCOUNT };

    beforeAll(async () => {
      await client.unsafe(`create schema "${schemaName}"`);
      const statements = await generateMigration(
        generateDrizzleJson({}),
        generateDrizzleJson({ notes, counters }),
      );
      for (const statement of statements) await client.unsafe(statement);
    });

    beforeEach(async () => {
      await db.execute(sql`truncate ${notes}, ${counters}`);
    });

    afterAll(async () => {
      await client.unsafe(`drop schema "${schemaName}" cascade`);
      await client.end();
    });

    test("create sets the scope from the session, never from the body", async () => {
      const body = { title: "a", accountId: OTHER_ACCOUNT, id: MISSING_ID };
      const row = await repository.create(scope, body);
      expect(row.accountId).toBe(ACCOUNT);
      expect(row.id).not.toBe(MISSING_ID);
      expect(row.pinned).toBe(false);
      expect(row.deletedAt).toBeNull();
    });

    test("another scope's row reads as missing for get, update and delete", async () => {
      const row = await repository.create(scope, { title: "mine" });
      expect(await repository.get(other, row.id)).toBeNull();
      expect(
        await repository.update(other, row.id, { title: "theirs" }),
      ).toBeNull();
      expect(await repository.delete(other, row.id)).toBe(false);
      expect((await repository.get(scope, row.id))?.title).toBe("mine");
    });

    test("update changes only the given fields and keeps the scope", async () => {
      const row = await repository.create(scope, { title: "a", body: "b" });
      const body = { title: "c", accountId: OTHER_ACCOUNT };
      const updated = await repository.update(scope, row.id, body);
      expect(updated?.title).toBe("c");
      expect(updated?.body).toBe("b");
      expect(updated?.accountId).toBe(ACCOUNT);
    });

    test("an update with nothing writable returns the row unchanged", async () => {
      const row = await repository.create(scope, { title: "a" });
      expect((await repository.update(scope, row.id, {}))?.title).toBe("a");
      expect(await repository.update(scope, MISSING_ID, {})).toBeNull();
    });

    test("soft delete hides the row from get, list and a second delete", async () => {
      const row = await repository.create(scope, { title: "gone" });
      expect(await repository.delete(scope, row.id)).toBe(true);
      expect(await repository.get(scope, row.id)).toBeNull();
      expect((await repository.list(scope, {})).items).toEqual([]);
      expect(await repository.delete(scope, row.id)).toBe(false);
      const [stored] = await db.select().from(notes);
      expect(stored?.deletedAt).toBeInstanceOf(Date);
    });

    test("lists newest first in keyset pages, clamped to the max page size", async () => {
      const created = [];
      for (let index = 0; index < 5; index += 1) {
        created.push(await repository.create(scope, { title: `n${index}` }));
      }
      await repository.create(other, { title: "elsewhere" });
      const newestFirst = [...created]
        .sort(
          (a, b) =>
            b.createdAt.getTime() - a.createdAt.getTime() ||
            b.id.localeCompare(a.id),
        )
        .map((row) => row.id);

      const first = await repository.list(scope, {});
      expect(first.items.map((row) => row.id)).toEqual(newestFirst.slice(0, 2));
      expect(first.hasMore).toBe(true);
      const rest = await repository.list(scope, {
        cursor: first.nextCursor ?? undefined,
        limit: 50,
      });
      expect(rest.items.map((row) => row.id)).toEqual(newestFirst.slice(2));
      expect(rest.hasMore).toBe(false);
      expect(rest.nextCursor).toBeNull();
    });

    test("a write that breaks a unique rule is a ResourceConflictError", async () => {
      await repository.create(scope, { title: "a", slug: "same" });
      await expect(
        repository.create(scope, { title: "b", slug: "same" }),
      ).rejects.toBeInstanceOf(ResourceConflictError);
      const other = await repository.create(scope, {
        title: "c",
        slug: "other",
      });
      await expect(
        repository.update(scope, other.id, { slug: "same" }),
      ).rejects.toBeInstanceOf(ResourceConflictError);
    });

    test("isConflict decides which write failures are conflicts, and now stamps soft deletes", async () => {
      const stamp = new Date("2026-01-02T03:04:05.000Z");
      const custom = createDrizzleRepository(() => db, notes, {
        name: "note",
        id: "id",
        scope: "accountId",
        softDelete: "deletedAt",
        isConflict: () => false,
        now: () => stamp,
      });
      await custom.create(scope, { title: "a", slug: "taken" });
      const error = await custom
        .create(scope, { title: "b", slug: "taken" })
        .catch((thrown: unknown) => thrown);
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(ResourceConflictError);
      const row = await custom.create(scope, { title: "c" });
      await custom.delete(scope, row.id);
      const [stored] = await db
        .select()
        .from(notes)
        .where(eq(notes.id, row.id));
      expect(stored?.deletedAt?.toISOString()).toBe(stamp.toISOString());
    });

    test("a cursorCodec passed in encodes and reads every cursor", async () => {
      const codec = createKeysetCursorCodec(btoa("k".repeat(32)));
      const encrypted = createDrizzleRepository(() => db, notes, {
        name: "note",
        id: "id",
        scope: "accountId",
        sort: "createdAt",
        pageSize: { default: 1, max: 1 },
        cursorCodec: codec,
      });
      await encrypted.create(scope, { title: "a" });
      await encrypted.create(scope, { title: "b" });
      const first = await encrypted.list(scope, {});
      const cursor = first.nextCursor ?? "";
      expect(codec.decode(cursor, String)?.id).toBe(first.items[0]?.id);
      expect(plainCursorCodec.decode(cursor, String)).toBeNull();
      const second = await encrypted.list(scope, { cursor });
      expect(second.items).toHaveLength(1);
      expect(second.items[0]?.id).not.toBe(first.items[0]?.id);
    });

    test("an unreadable cursor, or one Postgres cannot cast, starts from the first page", async () => {
      await repository.create(scope, { title: "only" });
      const forged = [
        "not-a-cursor",
        plainCursorCodec.encode({ sortValue: "not-a-date", id: MISSING_ID }),
        plainCursorCodec.encode({ sortValue: "12", id: MISSING_ID }),
        plainCursorCodec.encode({ sortValue: "0", id: MISSING_ID }),
        plainCursorCodec.encode({
          sortValue: "+275760-09-13T00:00:00.001Z",
          id: MISSING_ID,
        }),
        plainCursorCodec.encode({
          sortValue: new Date().toISOString(),
          id: "1; drop",
        }),
      ];
      for (const cursor of forged) {
        const page = await repository.list(scope, { cursor });
        expect(page.items.map((row) => row.title)).toEqual(["only"]);
      }
    });

    test("a scoped repository refuses a call without a scope before any query", async () => {
      const none = { scopeId: null };
      await expect(repository.list(none, {})).rejects.toBeInstanceOf(
        ResourceScopeMissingError,
      );
      await expect(
        repository.create(none, { title: "x" }),
      ).rejects.toBeInstanceOf(ResourceScopeMissingError);
      await expect(repository.get(none, MISSING_ID)).rejects.toBeInstanceOf(
        ResourceScopeMissingError,
      );
    });

    test("an unscoped table with no sort column pages by id and deletes for real", async () => {
      const shared = createDrizzleRepository(() => db, counters, {
        name: "counter",
        id: "id",
        direction: "asc",
        pageSize: { default: 2, max: 2 },
      });
      const none = { scopeId: null };
      const created = [];
      for (const label of ["a", "b", "c"]) {
        created.push(await shared.create(none, { label }));
      }
      const ids = created.map((row) => row.id).sort();
      const first = await shared.list(none, {});
      const second = await shared.list(none, {
        cursor: first.nextCursor ?? undefined,
      });
      expect([...first.items, ...second.items].map((row) => row.id)).toEqual(
        ids,
      );
      const [row] = created;
      expect(row).toBeDefined();
      expect(await shared.delete(none, row?.id ?? MISSING_ID)).toBe(true);
      expect(await db.select().from(counters)).toHaveLength(2);
    });
  },
);

describe("createDrizzleRepository options", () => {
  const notes: PgTable = notesIn("unused");

  test("refuses a column the table does not have", () => {
    expect(() =>
      createDrizzleRepository(
        () => {
          throw new Error("never queried");
        },
        notes,
        { name: "note", id: "nope" },
      ),
    ).toThrow(
      new ResourceConfigError(
        'note: the id column "nope" is not a column of the table.',
      ),
    );
  });

  test("refuses a page size whose default exceeds its max", () => {
    expect(() =>
      createDrizzleRepository(
        () => {
          throw new Error("never queried");
        },
        notes,
        { name: "note", id: "id", pageSize: { default: 5, max: 2 } },
      ),
    ).toThrow(ResourceConfigError);
  });
});
