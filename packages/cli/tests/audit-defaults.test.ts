import { describe, expect, test } from "bun:test";
import {
  createAuditTable,
  DEFAULT_AUDIT_POLICY,
  DEFAULT_AUDIT_TABLE,
} from "@anbase/audit";
import { MAX_PAGE_SIZE } from "@anbase/db";
import { getTableColumns } from "drizzle-orm";
import { getTableConfig } from "drizzle-orm/pg-core";
import {
  AUDIT_COLUMNS,
  AUDIT_DEFAULTS,
  TABLE_NAME_MAX_LENGTH,
} from "../src/modules/audit/answers";

// Postgres truncates identifiers to NAMEDATALEN - 1 bytes
// (postgresql.org/docs/current/sql-syntax-lexical.html#SQL-SYNTAX-IDENTIFIERS).
const POSTGRES_IDENTIFIER_MAX_BYTES = 63;

// The audit module writes these values into generated code, so its defaults
// must equal what the packages do when given no options.
describe("audit answers mirror the packages' defaults", () => {
  test("table name, scope column and scope nullability", () => {
    expect(AUDIT_DEFAULTS.tableName).toBe(DEFAULT_AUDIT_TABLE.tableName);
    expect(AUDIT_DEFAULTS.scopeColumn).toBe(DEFAULT_AUDIT_TABLE.scopeColumn);
    expect(AUDIT_DEFAULTS.scopeRequired).toBe(
      DEFAULT_AUDIT_TABLE.scopeRequired,
    );
  });

  test("metadata size limit", () => {
    expect(AUDIT_DEFAULTS.metadataMaxBytes).toBe(
      DEFAULT_AUDIT_POLICY.metadataMaxBytes,
    );
  });

  test("page size cap", () => {
    expect(AUDIT_DEFAULTS.maxPageSize).toBe(MAX_PAGE_SIZE);
  });

  test("the columns the scope column may not take are the table's own", () => {
    const table = createAuditTable();
    const names = Object.values(getTableColumns(table)).map((c) => c.name);
    const own = names.filter((name) => name !== AUDIT_DEFAULTS.scopeColumn);
    expect([...own].sort()).toEqual([...AUDIT_COLUMNS].sort());
  });

  test("the longest table name keeps every index name within Postgres' limit", () => {
    const tableName = "t".repeat(TABLE_NAME_MAX_LENGTH);
    const { indexes } = getTableConfig(createAuditTable({ tableName }));
    const lengths = indexes.map((index) => index.config.name?.length ?? 0);
    expect(indexes.length).toBeGreaterThan(0);
    expect(Math.max(...lengths)).toBeLessThanOrEqual(
      POSTGRES_IDENTIFIER_MAX_BYTES,
    );
  });
});
