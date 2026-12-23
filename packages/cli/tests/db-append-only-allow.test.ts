import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readManifest } from "@anbase/scaffold";
import { parseAppendOnlyHeader } from "../src/modules/db/append-only-header";
import {
  declareTable,
  init,
  manifestText,
  newestMigration,
  tags,
  upgrade,
} from "./support/append-only-project";

let dir: string;
let errors: ReturnType<typeof spyOn>;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-cli-append-only-allow-"));
  spyOn(console, "log").mockImplementation(() => {});
  spyOn(console, "warn").mockImplementation(() => {});
  errors = spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function printed(): string {
  return errors.mock.calls.flat().join("\n");
}

const TABLE = "db.appendOnlyTables=event";

describe("db.appendOnlyAllow", () => {
  test("delete allowed: the guard refuses only UPDATE and TRUNCATE, and the role keeps DELETE", async () => {
    await init(dir, { db: { appRole: "app_user" } });
    declareTable(dir, "public.event");

    expect(await upgrade(dir, [TABLE, "db.appendOnlyAllow=event:delete"])).toBe(
      0,
    );

    const sql = newestMigration(dir);
    expect(parseAppendOnlyHeader(sql)).toEqual({
      tables: ["public.event"],
      allowed: { "public.event": ["delete"] },
    });
    expect(sql).toContain(
      `CREATE TRIGGER "event_no_update" BEFORE UPDATE ON "public"."event" FOR EACH ROW`,
    );
    expect(sql).not.toContain("BEFORE UPDATE OR DELETE");
    expect(sql).toContain(`CREATE TRIGGER "event_no_truncate" BEFORE TRUNCATE`);
    expect(sql).toContain(
      `REVOKE UPDATE ON TABLE "public"."event" FROM "app_user";`,
    );
    const manifest = await readManifest(dir);
    expect(manifest?.modules.db?.answers?.appendOnlyAllow).toBe("event:delete");
  });

  test("update and delete allowed: only TRUNCATE is refused and nothing is revoked", async () => {
    await init(dir, { db: { appRole: "app_user" } });
    declareTable(dir, "public.event");

    const allow = "db.appendOnlyAllow=event:update,event:delete";
    expect(await upgrade(dir, [TABLE, allow])).toBe(0);

    const sql = newestMigration(dir);
    expect(sql).not.toContain("FOR EACH ROW");
    expect(sql).toContain(`CREATE TRIGGER "event_no_truncate"`);
    expect(sql).not.toContain("REVOKE");
  });

  test("a later app-role migration revokes only what the table refuses", async () => {
    await init(dir, { db: { appRole: "app_user", appRoleAccess: "read" } });
    declareTable(dir, "public.event");
    expect(await upgrade(dir, [TABLE, "db.appendOnlyAllow=event:delete"])).toBe(
      0,
    );

    expect(await upgrade(dir, ["db.appRoleAccess=dml"])).toBe(0);

    expect(newestMigration(dir).trimEnd()).toEndWith(
      `REVOKE UPDATE ON TABLE "public"."event" FROM "app_user";`,
    );
  });

  test("changing what a guarded table allows is refused before anything is recorded", async () => {
    await init(dir, { db: {} });
    declareTable(dir, "public.event");
    expect(await upgrade(dir, [TABLE])).toBe(0);
    const before = manifestText(dir);
    const count = tags(dir).length;

    expect(await upgrade(dir, ["db.appendOnlyAllow=event:delete"])).toBe(1);

    expect(manifestText(dir)).toBe(before);
    expect(tags(dir)).toHaveLength(count);
    expect(printed()).toContain(
      "appendOnlyAllow changes the operations public.event allows",
    );
  });

  test("an entry for a table appendOnlyTables does not list is refused", async () => {
    await init(dir, { db: {} });
    declareTable(dir, "public.event");

    expect(
      await upgrade(dir, [TABLE, "db.appendOnlyAllow=ledger:delete"]),
    ).toBe(1);

    expect(printed()).toContain(
      "appendOnlyAllow names public.ledger, which appendOnlyTables does not list",
    );
  });

  test("allowing every operation is refused", async () => {
    await init(dir, { db: {} });
    declareTable(dir, "public.event");

    const all = "db.appendOnlyAllow=event:update,event:delete,event:truncate";
    expect(await upgrade(dir, [TABLE, all])).toBe(1);

    expect(printed()).toContain(
      "allows every operation on public.event, so nothing about it is append-only",
    );
  });

  test("a malformed allowed entry in a header keeps its tables and skips unknown operations", () => {
    const header = `-- anbase:append-only ${JSON.stringify({
      tables: ["public.event", "public.ledger"],
      allowed: { "public.event": ["delete", "insert"], "public.ledger": 7 },
    })}\nSELECT 1;`;
    expect(parseAppendOnlyHeader(header)).toEqual({
      tables: ["public.event", "public.ledger"],
      allowed: { "public.event": ["delete"] },
    });
    const notAnObject = `-- anbase:append-only {"tables":["public.event"],"allowed":"x"}`;
    expect(parseAppendOnlyHeader(notAnObject)?.tables).toEqual([
      "public.event",
    ]);
  });

  test("an unknown operation fails with the format", async () => {
    await init(dir, { db: {} });

    expect(await upgrade(dir, [TABLE, "db.appendOnlyAllow=event:insert"])).toBe(
      1,
    );

    expect(printed()).toContain(
      "each operation one of update, delete, truncate",
    );
  });
});
