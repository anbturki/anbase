import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import { createKeysetCursorCodec, MAX_PAGE_SIZE } from "@anbase/db";
import { UnprocessableError } from "@anbase/errors";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import type { AuditEventInput } from "../src/audit-event";
import { createAuditTable } from "../src/audit-table";
import { createAuditPort } from "../src/select-audit-port";
import { auditTableDdl } from "./ddl";

/**
 * Runs only with a reachable Postgres: `AUDIT_TEST_DATABASE_URL=postgres://...`.
 * Each run works in its own schema and drops it afterwards.
 */
// biome-ignore lint/suspicious/noUndeclaredEnvVars: `bun test` runs outside turbo, so no turbo cache key depends on it.
const databaseUrl = process.env.AUDIT_TEST_DATABASE_URL ?? "";
const schemaName = `audit_test_${process.pid}_${Date.now()}`;
const cursorKey = Buffer.from(
  crypto.getRandomValues(new Uint8Array(32)),
).toString("base64");

// SQLSTATE not_null_violation (postgresql.org/docs/current/errcodes-appendix.html).
const NOT_NULL_VIOLATION = "23502";

const baseEvent: AuditEventInput = {
  action: "document.updated",
  actor: { kind: "user", id: "user_1" },
  scopeId: "scope_a",
  surface: "http",
  requestId: "req_1",
};

describe.skipIf(databaseUrl === "")("drizzle-postgres adapter", () => {
  const client = postgres(databaseUrl, { onnotice: () => {} });
  const db = drizzle(client);
  const table = createAuditTable({ schema: schemaName });
  const cursorCodec = createKeysetCursorCodec(cursorKey);
  const audit = createAuditPort({
    adapter: "drizzle-postgres",
    options: { db, table, cursorCodec },
  });

  beforeAll(async () => {
    await client.unsafe(`create schema "${schemaName}"`);
    for (const statement of await auditTableDdl({ schema: schemaName })) {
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

  test("appends an event and lists it back with every field", async () => {
    const occurredAt = new Date("2026-03-04T05:06:07.891Z");
    await audit.append({
      ...baseEvent,
      targets: [{ kind: "document", id: "doc_1" }],
      occurredAt,
      version: 2,
      metadata: { field: "title", token: "secret-value" },
      idempotencyKey: "key_1",
    });

    const page = await audit.list({ scopeId: "scope_a" });
    expect(page.hasMore).toBe(false);
    expect(page.nextCursor).toBeNull();
    expect(page.items).toHaveLength(1);
    const [event] = page.items;
    expect(event?.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(event?.recordedAt).toBeInstanceOf(Date);
    expect(event).toMatchObject({
      action: "document.updated",
      actor: { kind: "user", id: "user_1" },
      targets: [{ kind: "document", id: "doc_1" }],
      scopeId: "scope_a",
      surface: "http",
      requestId: "req_1",
      version: 2,
      occurredAt,
      metadata: { field: "title", token: "[redacted]" },
      idempotencyKey: "key_1",
    });
  });

  test("occurredAt defaults to the database clock", async () => {
    const before = Date.now();
    await audit.append(baseEvent);
    const [event] = (await audit.list({ scopeId: "scope_a" })).items;
    expect(event?.occurredAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
  });

  test("never lists another scope's events, and null lists only unscoped ones", async () => {
    await audit.append({ ...baseEvent, scopeId: "scope_a", requestId: "a" });
    await audit.append({ ...baseEvent, scopeId: "scope_b", requestId: "b" });
    await audit.append({ ...baseEvent, scopeId: null, requestId: "none" });

    const ids = async (scopeId: string | null) =>
      (await audit.list({ scopeId })).items.map((event) => event.requestId);
    expect(await ids("scope_a")).toEqual(["a"]);
    expect(await ids("scope_b")).toEqual(["b"]);
    expect(await ids(null)).toEqual(["none"]);
  });

  test("pages newest first through equal timestamps without skipping or repeating", async () => {
    const same = new Date("2026-01-01T00:00:00.000Z");
    for (let index = 0; index < 7; index += 1) {
      await audit.append({
        ...baseEvent,
        requestId: `r${index}`,
        occurredAt: same,
      });
    }
    await audit.append({
      ...baseEvent,
      requestId: "latest",
      occurredAt: new Date("2026-01-02T00:00:00.000Z"),
    });

    const seen: string[] = [];
    let cursor: string | undefined;
    for (let pages = 0; pages < 10; pages += 1) {
      const page = await audit.list({ scopeId: "scope_a", limit: 3, cursor });
      seen.push(...page.items.map((event) => event.requestId));
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
    }
    expect(seen).toHaveLength(8);
    expect(new Set(seen).size).toBe(8);
    expect(seen[0]).toBe("latest");
  });

  test("order asc lists oldest first", async () => {
    await audit.append({
      ...baseEvent,
      requestId: "old",
      occurredAt: new Date("2026-01-01T00:00:00Z"),
    });
    await audit.append({
      ...baseEvent,
      requestId: "new",
      occurredAt: new Date("2026-02-01T00:00:00Z"),
    });
    const asc = await audit.list({
      scopeId: "scope_a",
      order: "asc",
      limit: 1,
    });
    expect(asc.items.map((event) => event.requestId)).toEqual(["old"]);
    const next = await audit.list({
      scopeId: "scope_a",
      order: "asc",
      limit: 1,
      cursor: asc.nextCursor ?? undefined,
    });
    expect(next.items.map((event) => event.requestId)).toEqual(["new"]);
  });

  test("a tampered cursor starts from the first page", async () => {
    await audit.append({ ...baseEvent, requestId: "only" });
    const page = await audit.list({
      scopeId: "scope_a",
      cursor: "not-a-cursor",
    });
    expect(page.items.map((event) => event.requestId)).toEqual(["only"]);
  });

  test("limit is clamped to MAX_PAGE_SIZE, and maxPageSize lowers it", async () => {
    const rows = Array.from({ length: MAX_PAGE_SIZE + 1 }, (_, index) => ({
      occurredAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)),
      scopeId: "scope_a",
      action: "bulk",
      actorKind: "user",
      actorId: "u",
      surface: "http",
      requestId: `bulk${index}`,
      version: 1,
    }));
    await db.insert(table).values(rows);

    const clamped = await audit.list({ scopeId: "scope_a", limit: 1000 });
    expect(clamped.items).toHaveLength(MAX_PAGE_SIZE);
    expect(clamped.hasMore).toBe(true);

    const small = createAuditPort({
      adapter: "drizzle-postgres",
      options: { db, table, cursorCodec, maxPageSize: 5 },
    });
    expect(
      (await small.list({ scopeId: "scope_a", limit: 50 })).items,
    ).toHaveLength(5);
    expect(() =>
      createAuditPort({
        adapter: "drizzle-postgres",
        options: { db, table, cursorCodec, maxPageSize: 0 },
      }),
    ).toThrow(/maxPageSize/);
  });

  test("filters by action, actor, surface, target and time window", async () => {
    await audit.append({
      ...baseEvent,
      requestId: "1",
      action: "a.created",
      occurredAt: new Date("2026-01-01T00:00:00Z"),
    });
    await audit.append({
      ...baseEvent,
      requestId: "2",
      actor: { kind: "api_key", id: "key_9" },
      surface: "mcp",
      targets: [
        { kind: "document", id: "doc_1" },
        { kind: "folder", id: "f" },
      ],
      occurredAt: new Date("2026-02-01T00:00:00Z"),
    });
    await audit.append({
      ...baseEvent,
      requestId: "3",
      occurredAt: new Date("2026-03-01T00:00:00Z"),
    });

    const ids = async (filter: Parameters<typeof audit.list>[0]["filter"]) =>
      (await audit.list({ scopeId: "scope_a", filter })).items.map(
        (event) => event.requestId,
      );
    expect(await ids({ action: "a.created" })).toEqual(["1"]);
    expect(await ids({ actorKind: "api_key", actorId: "key_9" })).toEqual([
      "2",
    ]);
    expect(await ids({ surface: "mcp" })).toEqual(["2"]);
    expect(await ids({ target: { kind: "document", id: "doc_1" } })).toEqual([
      "2",
    ]);
    expect(await ids({ target: { kind: "document", id: "doc_2" } })).toEqual(
      [],
    );
    expect(
      await ids({
        occurredAtOrAfter: new Date("2026-02-01T00:00:00Z"),
        occurredBefore: new Date("2026-03-01T00:00:00Z"),
      }),
    ).toEqual(["2"]);
  });

  test("a repeated idempotency key in the same scope writes once; other scopes are separate", async () => {
    await audit.append({
      ...baseEvent,
      idempotencyKey: "k",
      requestId: "first",
    });
    await audit.append({
      ...baseEvent,
      idempotencyKey: "k",
      requestId: "retry",
    });
    await audit.append({
      ...baseEvent,
      scopeId: "scope_b",
      idempotencyKey: "k",
      requestId: "other",
    });
    await audit.append({
      ...baseEvent,
      scopeId: null,
      idempotencyKey: "k",
      requestId: "none1",
    });
    await audit.append({
      ...baseEvent,
      scopeId: null,
      idempotencyKey: "k",
      requestId: "none2",
    });
    await audit.append({ ...baseEvent, requestId: "nokey1" });
    await audit.append({ ...baseEvent, requestId: "nokey2" });

    const ids = async (scopeId: string | null) =>
      (await audit.list({ scopeId })).items
        .map((event) => event.requestId)
        .sort();
    expect(await ids("scope_a")).toEqual(["first", "nokey1", "nokey2"]);
    expect(await ids("scope_b")).toEqual(["other"]);
    expect(await ids(null)).toEqual(["none1"]);
  });

  test("the executor option writes inside the caller's transaction", async () => {
    await db
      .transaction(async (tx) => {
        await audit.append(
          { ...baseEvent, requestId: "rolled-back" },
          { executor: tx },
        );
        tx.rollback();
      })
      .catch(() => {});
    await db.transaction(async (tx) => {
      await audit.append(
        { ...baseEvent, requestId: "committed" },
        { executor: tx },
      );
    });
    const page = await audit.list({ scopeId: "scope_a" });
    expect(page.items.map((event) => event.requestId)).toEqual(["committed"]);
  });

  test("the executor option lists inside the caller's transaction", async () => {
    await db
      .transaction(async (tx) => {
        await audit.append(
          { ...baseEvent, requestId: "uncommitted" },
          { executor: tx },
        );
        const inside = await audit.list(
          { scopeId: "scope_a" },
          { executor: tx },
        );
        const outside = await audit.list({ scopeId: "scope_a" });
        expect({
          inside: inside.items.map((event) => event.requestId),
          outside: outside.items.length,
        }).toEqual({ inside: ["uncommitted"], outside: 0 });
        tx.rollback();
      })
      .catch((error: unknown) => {
        if (!(error instanceof Error) || error.message !== "Rollback")
          throw error;
      });
  });

  test("an invalid event is rejected before anything is written", async () => {
    await expect(
      audit.append({
        ...baseEvent,
        action: "",
        metadata: { note: "x".repeat(20_000) },
      }),
    ).rejects.toBeInstanceOf(UnprocessableError);
    expect((await audit.list({ scopeId: "scope_a" })).items).toEqual([]);
  });

  describe("with scopeRequired", () => {
    const options = {
      tableName: "scoped_events",
      schema: schemaName,
      scopeRequired: true,
    };
    const scoped = createAuditTable(options);
    const scopedAudit = createAuditPort({
      adapter: "drizzle-postgres",
      options: { db, table: scoped, cursorCodec },
    });

    beforeAll(async () => {
      for (const statement of await auditTableDdl(options)) {
        await client.unsafe(statement);
      }
    });

    test("a null scope is rejected by the port before the insert", async () => {
      await expect(
        scopedAudit.append({ ...baseEvent, scopeId: null }),
      ).rejects.toBeInstanceOf(UnprocessableError);
      await scopedAudit.append(baseEvent);
      const page = await scopedAudit.list({ scopeId: "scope_a" });
      expect(page.items.map((event) => event.scopeId)).toEqual(["scope_a"]);
    });

    test("the database refuses a null scope written around the port", async () => {
      const error = await db
        .insert(scoped)
        .values({
          scopeId: null,
          action: "x",
          actorKind: "user",
          actorId: "u",
          surface: "http",
          requestId: "r",
          version: 1,
        })
        .then(
          () => null,
          (reason: unknown) => reason,
        );
      expect(error).toBeInstanceOf(Error);
      const cause = error instanceof Error ? error.cause : null;
      expect(cause).toMatchObject({ code: NOT_NULL_VIOLATION });
    });
  });
});
