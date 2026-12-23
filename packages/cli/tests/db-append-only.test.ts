import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readManifest } from "@anbase/scaffold";
import { appendOnlyAnswerSpecs } from "../src/modules/db/append-only-answers";
import { parseAppendOnlyHeader } from "../src/modules/db/append-only-header";
import {
  APPEND_ONLY_SUFFIXES,
  APPEND_ONLY_TABLE_NAME_MAX,
} from "../src/modules/db/append-only-sql";
import {
  API,
  declareTable,
  dropTable,
  init,
  manifestText,
  migration,
  tags,
  upgrade,
} from "./support/append-only-project";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-append-only-"));
  spyOn(console, "log").mockImplementation(() => {});
  spyOn(console, "error").mockImplementation(() => {});
  spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const EVENT_REVOKE = `REVOKE UPDATE, DELETE ON TABLE "public"."event" FROM "app_user";`;

describe("db.appendOnlyTables", () => {
  test("by default no migration names an append-only table", async () => {
    await init(dir, { db: { appRole: "app_user" } });
    expect(tags(dir)).toEqual(["0000_app_role_grants"]);
    expect(migration(dir, "0000_app_role_grants")).not.toContain(
      "REVOKE UPDATE",
    );
  });

  test("upgrade --apply guards a migrated table and revokes the app role's UPDATE and DELETE", async () => {
    await init(dir, { db: { appRole: "app_user" } });
    declareTable(dir, "public.event");

    expect(await upgrade(dir, ["db.appendOnlyTables=event"])).toBe(0);

    const tag = tags(dir).at(-1) ?? "";
    expect(tag).toEndWith("_append_only_tables");
    const sql = migration(dir, tag);
    expect(parseAppendOnlyHeader(sql)).toEqual({ tables: ["public.event"] });
    expect(sql).toContain(
      `CREATE OR REPLACE FUNCTION "public"."event_append_only"() RETURNS trigger`,
    );
    expect(sql).toContain("is not allowed: the table is append-only");
    expect(sql).toContain(
      `CREATE TRIGGER "event_no_update_delete" BEFORE UPDATE OR DELETE ON "public"."event" FOR EACH ROW`,
    );
    expect(sql).toContain(
      `CREATE TRIGGER "event_no_truncate" BEFORE TRUNCATE ON "public"."event" FOR EACH STATEMENT`,
    );
    expect(sql).toContain(EVENT_REVOKE);
    const manifest = await readManifest(dir);
    expect(manifest?.modules.db?.answers?.appendOnlyTables).toBe("event");
  });

  test("without an app role only the triggers are written", async () => {
    await init(dir, { db: {} });
    declareTable(dir, "audit.ledger_entry");

    expect(await upgrade(dir, ["db.appendOnlyTables=audit.ledger_entry"])).toBe(
      0,
    );

    const sql = migration(dir, tags(dir).at(-1) ?? "");
    expect(sql).toContain(`ON "audit"."ledger_entry"`);
    expect(sql).not.toContain("REVOKE");
  });

  test("a later app-role migration revokes UPDATE and DELETE again", async () => {
    await init(dir, { db: { appRole: "app_user", appRoleAccess: "read" } });
    declareTable(dir, "public.event");
    expect(await upgrade(dir, ["db.appendOnlyTables=event"])).toBe(0);

    expect(await upgrade(dir, ["db.appRoleAccess=dml"])).toBe(0);

    const grants = migration(dir, tags(dir).at(-1) ?? "");
    expect(grants).toContain("GRANT INSERT, UPDATE, DELETE ON ALL TABLES");
    expect(grants.trimEnd()).toEndWith(EVENT_REVOKE);
  });

  for (const apply of [false, true]) {
    test(`a table no migration creates is refused before anything is recorded (apply: ${apply})`, async () => {
      await init(dir, { db: { appRole: "app_user" } });
      const before = manifestText(dir);

      expect(await upgrade(dir, ["db.appendOnlyTables=event"], apply)).toBe(1);

      expect(manifestText(dir)).toBe(before);
      expect(tags(dir)).toEqual(["0000_app_role_grants"]);
    });
  }

  test("dropping a guarded table from the list is refused", async () => {
    await init(dir, { db: { appRole: "app_user" } });
    declareTable(dir, "public.event");
    expect(await upgrade(dir, ["db.appendOnlyTables=event"])).toBe(0);
    const before = manifestText(dir);
    const count = tags(dir).length;

    expect(await upgrade(dir, ["db.appendOnlyTables="])).toBe(1);

    expect(manifestText(dir)).toBe(before);
    expect(tags(dir)).toHaveLength(count);
  });

  test("adding a second table guards only the new one", async () => {
    await init(dir, { db: {} });
    declareTable(dir, "public.event");
    declareTable(dir, "public.ledger_entry");
    expect(await upgrade(dir, ["db.appendOnlyTables=event"])).toBe(0);

    expect(await upgrade(dir, ["db.appendOnlyTables=event,ledger_entry"])).toBe(
      0,
    );

    const sql = migration(dir, tags(dir).at(-1) ?? "");
    expect(parseAppendOnlyHeader(sql)?.tables).toEqual([
      "public.event",
      "public.ledger_entry",
    ]);
    expect(sql).toContain(`"public"."ledger_entry"`);
    expect(sql).not.toContain(`"public"."event"`);
  });

  test("an unchanged list writes nothing", async () => {
    await init(dir, { db: {} });
    declareTable(dir, "public.event");
    expect(await upgrade(dir, ["db.appendOnlyTables=event"])).toBe(0);
    const count = tags(dir).length;

    expect(await upgrade(dir, [])).toBe(0);

    expect(tags(dir)).toHaveLength(count);
  });

  test("a malformed list fails with the format", async () => {
    await init(dir, { db: {} });
    const errors = spyOn(console, "error").mockImplementation(() => {});

    expect(await upgrade(dir, ["db.appendOnlyTables=Event"])).toBe(1);

    const printed = errors.mock.calls.flat().join("\n");
    expect(printed).toContain("appendOnlyTables");
  });

  test("a guarded table dropped, taken off the list, re-created and listed again is guarded again", async () => {
    await init(dir, { db: {} });
    declareTable(dir, "public.event");
    expect(await upgrade(dir, ["db.appendOnlyTables=event"])).toBe(0);
    dropTable(dir, "public.event");
    expect(await upgrade(dir, ["db.appendOnlyTables="])).toBe(0);
    declareTable(dir, "public.event");
    const count = tags(dir).length;

    expect(await upgrade(dir, ["db.appendOnlyTables=event"])).toBe(0);

    expect(tags(dir)).toHaveLength(count + 1);
    const sql = migration(dir, tags(dir).at(-1) ?? "");
    expect(sql).toContain(
      `CREATE OR REPLACE FUNCTION "public"."event_append_only"()`,
    );
    expect(sql).toContain(`CREATE TRIGGER "event_no_update_delete"`);
  });

  test("another table listed while a guarded one is gone guards only the new one", async () => {
    await init(dir, { db: {} });
    declareTable(dir, "public.event");
    declareTable(dir, "public.ledger_entry");
    expect(await upgrade(dir, ["db.appendOnlyTables=event"])).toBe(0);
    dropTable(dir, "public.event");

    expect(await upgrade(dir, ["db.appendOnlyTables=ledger_entry"])).toBe(0);

    const sql = migration(dir, tags(dir).at(-1) ?? "");
    expect(parseAppendOnlyHeader(sql)).toEqual({
      tables: ["public.ledger_entry"],
    });
    expect(sql).toContain(`"public"."ledger_entry"`);
    expect(sql).not.toContain(`"public"."event"`);
  });

  test("a dropped table kept on the list is guarded again once re-created, after another table was added", async () => {
    await init(dir, { db: {} });
    declareTable(dir, "public.event");
    declareTable(dir, "public.ledger_entry");
    expect(await upgrade(dir, ["db.appendOnlyTables=event"])).toBe(0);
    dropTable(dir, "public.event");
    expect(await upgrade(dir, ["db.appendOnlyTables=event,ledger_entry"])).toBe(
      0,
    );
    expect(
      parseAppendOnlyHeader(migration(dir, tags(dir).at(-1) ?? "")),
    ).toEqual({
      tables: ["public.ledger_entry"],
    });
    declareTable(dir, "public.event");

    expect(await upgrade(dir, [])).toBe(0);

    const sql = migration(dir, tags(dir).at(-1) ?? "");
    expect(parseAppendOnlyHeader(sql)).toEqual({
      tables: ["public.event", "public.ledger_entry"],
    });
    expect(sql).toContain(`CREATE TRIGGER "event_no_update_delete"`);
  });

  test("a guarded table a later migration dropped may leave the list", async () => {
    await init(dir, { db: {} });
    declareTable(dir, "public.event");
    expect(await upgrade(dir, ["db.appendOnlyTables=event"])).toBe(0);
    dropTable(dir, "public.event");
    const count = tags(dir).length;

    expect(await upgrade(dir, ["db.appendOnlyTables="])).toBe(0);

    expect(tags(dir)).toHaveLength(count);
  });

  test("a later app-role migration revokes only on listed tables that still exist", async () => {
    await init(dir, { db: { appRole: "app_user", appRoleAccess: "read" } });
    declareTable(dir, "public.event");
    declareTable(dir, "public.ledger_entry");
    expect(await upgrade(dir, ["db.appendOnlyTables=event,ledger_entry"])).toBe(
      0,
    );
    dropTable(dir, "public.event");

    expect(await upgrade(dir, ["db.appRoleAccess=dml"])).toBe(0);

    const grants = migration(dir, tags(dir).at(-1) ?? "");
    expect(grants).toContain(`ON TABLE "public"."ledger_entry" FROM`);
    expect(grants).not.toContain(`ON TABLE "public"."event" FROM`);
  });

  test("the audit module's table is refused before anything is recorded", async () => {
    await init(dir, { db: {}, audit: {} }, [...API, "audit"]);
    declareTable(dir, "public.audit_events");
    const before = manifestText(dir);
    const errors = spyOn(console, "error").mockImplementation(() => {});

    expect(await upgrade(dir, ["db.appendOnlyTables=audit_events"])).toBe(1);

    expect(manifestText(dir)).toBe(before);
    expect(errors.mock.calls.flat().join("\n")).toContain(
      "the audit module's table",
    );
  });

  test("the rate-limit module's table is refused before anything is recorded", async () => {
    await init(dir, { db: {}, "rate-limit": { storage: "database" } }, [
      ...API,
      "rate-limit",
    ]);
    declareTable(dir, "public.rate_limits");
    const before = manifestText(dir);
    const errors = spyOn(console, "error").mockImplementation(() => {});

    expect(await upgrade(dir, ["db.appendOnlyTables=rate_limits"])).toBe(1);

    expect(manifestText(dir)).toBe(before);
    expect(errors.mock.calls.flat().join("\n")).toContain(
      "the rate-limit module's table",
    );
  });

  test("with memory storage the rate-limit module has no table to refuse", async () => {
    await init(dir, { db: {}, "rate-limit": {} }, [...API, "rate-limit"]);
    declareTable(dir, "public.rate_limits");

    expect(await upgrade(dir, ["db.appendOnlyTables=rate_limits"])).toBe(0);
  });

  test("upgrade --apply to rate-limit storage=database runs db:generate after writing", async () => {
    await init(dir, { db: {}, "rate-limit": {} }, [...API, "rate-limit"]);
    expect(tags(dir)).toEqual([]);

    expect(await upgrade(dir, ["rate-limit.storage=database"])).toBe(0);

    expect(tags(dir)).toEqual(["0000_rate_limit_table"]);
  });

  test("a table name is capped so every guard object name fits Postgres's 63 characters", () => {
    for (const suffix of Object.values(APPEND_ONLY_SUFFIXES)) {
      expect(APPEND_ONLY_TABLE_NAME_MAX + suffix.length).toBeLessThanOrEqual(
        63,
      );
    }
    expect(APPEND_ONLY_TABLE_NAME_MAX).toBe(
      63 - APPEND_ONLY_SUFFIXES.rowTrigger.length,
    );
    const spec = appendOnlyAnswerSpecs.appendOnlyTables;
    const pattern = spec?.kind === "text" ? spec.pattern : undefined;
    expect(pattern?.test("a".repeat(APPEND_ONLY_TABLE_NAME_MAX))).toBe(true);
    expect(pattern?.test("a".repeat(APPEND_ONLY_TABLE_NAME_MAX + 1))).toBe(
      false,
    );
  });
});
