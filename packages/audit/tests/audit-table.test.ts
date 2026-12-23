import { describe, expect, test } from "bun:test";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import { getTableConfig } from "drizzle-orm/pg-core";
import { createAuditTable, DEFAULT_AUDIT_TABLE } from "../src/audit-table";
import { auditTableDdl } from "./ddl";

describe("createAuditTable", () => {
  test("defaults to audit_events with a scope_id column in the search path", () => {
    const config = getTableConfig(createAuditTable());
    expect(config.name).toBe(DEFAULT_AUDIT_TABLE.tableName);
    expect(config.schema).toBeUndefined();
    expect(config.columns.map((column) => column.name)).toEqual([
      "id",
      "occurred_at",
      "recorded_at",
      "scope_id",
      "action",
      "actor_kind",
      "actor_id",
      "targets",
      "surface",
      "request_id",
      "version",
      "metadata",
      "idempotency_key",
    ]);
  });

  test("never declares a foreign key", () => {
    expect(getTableConfig(createAuditTable()).foreignKeys).toEqual([]);
  });

  test("stores timestamps at millisecond precision with a time zone", async () => {
    const [create] = await auditTableDdl();
    expect(create).toContain(
      '"occurred_at" timestamp (3) with time zone DEFAULT now() NOT NULL',
    );
    expect(create).toContain(
      '"recorded_at" timestamp (3) with time zone DEFAULT now() NOT NULL',
    );
  });

  test("indexes the keyset order per scope and scopes idempotency keys per scope", async () => {
    const statements = await auditTableDdl();
    expect(statements).toContain(
      'CREATE INDEX "audit_events_scope_keyset_idx" ON "audit_events" USING btree ("scope_id","occurred_at" DESC NULLS LAST,"id" DESC NULLS LAST);',
    );
    expect(
      statements.some((statement) =>
        statement.startsWith(
          'CREATE UNIQUE INDEX "audit_events_scope_idempotency_idx" ON "audit_events" USING btree ("scope_id","idempotency_key") WHERE',
        ),
      ),
    ).toBe(true);
    expect(
      statements.some((statement) =>
        statement.startsWith(
          'CREATE UNIQUE INDEX "audit_events_unscoped_idempotency_idx" ON "audit_events" USING btree ("idempotency_key") WHERE',
        ),
      ),
    ).toBe(true);
  });

  test("takes the table name, Postgres schema and scope column", async () => {
    const table = createAuditTable({
      tableName: "events",
      schema: "audit",
      scopeColumn: "account_id",
    });
    const config = getTableConfig(table);
    expect(config.name).toBe("events");
    expect(config.schema).toBe("audit");
    expect(table.scopeId.name).toBe("account_id");

    const [create] = await auditTableDdl({
      tableName: "events",
      schema: "audit",
      scopeColumn: "account_id",
    });
    expect(create).toStartWith('CREATE TABLE "audit"."events" (');
    expect(create).toContain('"account_id" text,');
    expect(create).not.toContain('"scope_id"');
  });
});

describe("createAuditTable scopeRequired", () => {
  test("defaults to a nullable scope column", async () => {
    expect(createAuditTable().scopeId.notNull).toBe(false);
    const [create] = await auditTableDdl();
    expect(create).toContain('"scope_id" text,');
  });

  test("marks the scope column not null and keeps every index", async () => {
    const required = createAuditTable({ scopeRequired: true });
    expect(required.scopeId.notNull).toBe(true);
    const [create, ...indexes] = await auditTableDdl({ scopeRequired: true });
    expect(create).toContain('"scope_id" text NOT NULL,');
    const [, ...defaultIndexes] = await auditTableDdl();
    expect(indexes).toEqual(defaultIndexes);
  });

  test("turning it on for an existing table migrates to SET NOT NULL and back", async () => {
    const nullable = generateDrizzleJson({ table: createAuditTable() });
    const required = generateDrizzleJson({
      table: createAuditTable({ scopeRequired: true }),
    });
    expect(await generateMigration(nullable, required)).toEqual([
      'ALTER TABLE "audit_events" ALTER COLUMN "scope_id" SET NOT NULL;',
    ]);
    expect(await generateMigration(required, nullable)).toEqual([
      'ALTER TABLE "audit_events" ALTER COLUMN "scope_id" DROP NOT NULL;',
    ]);
  });
});
