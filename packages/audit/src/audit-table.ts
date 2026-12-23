import { sql } from "drizzle-orm";
import {
  index,
  integer,
  jsonb,
  type PgTableFn,
  pgSchema,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { AuditMetadata, AuditTarget } from "./audit-event";

export interface AuditTableOptions {
  tableName?: string;
  /** Postgres schema holding the table; omitted means the connection's search path. */
  schema?: string;
  scopeColumn?: string;
  /**
   * Marks the scope column `not null`, for a log where every event belongs to
   * a scope. The column stays `string | null` in TypeScript; the adapter
   * rejects a null scope before it reaches the database.
   */
  scopeRequired?: boolean;
}

export const DEFAULT_AUDIT_TABLE = {
  tableName: "audit_events",
  scopeColumn: "scope_id",
  scopeRequired: false,
} as const;

/**
 * `mode: "date"` reads through `new Date(...)`, which holds milliseconds
 * only; storing more digits than that would make keyset cursors skip rows
 * (the same reason as `@anbase/db`'s `timestamps`).
 */
const MILLISECOND_PRECISION = 3;

// notNull() sets the builder's config and returns the same builder, so the
// column keeps one declared type whichever way scopeRequired goes.
function scopeText(name: string, required: boolean) {
  const column = text(name);
  if (required) column.notNull();
  return column;
}

function auditTimestamp(name: string) {
  return timestamp(name, {
    withTimezone: true,
    mode: "date",
    precision: MILLISECOND_PRECISION,
  })
    .notNull()
    .defaultNow();
}

/**
 * The audit table for a consumer's drizzle schema. It carries no foreign
 * keys: an event must outlive the user, scope or record it names, and an
 * `ON DELETE` would rewrite history.
 */
export function createAuditTable(options: AuditTableOptions = {}) {
  const tableName = options.tableName ?? DEFAULT_AUDIT_TABLE.tableName;
  const scopeColumn = options.scopeColumn ?? DEFAULT_AUDIT_TABLE.scopeColumn;
  const scopeRequired =
    options.scopeRequired ?? DEFAULT_AUDIT_TABLE.scopeRequired;
  const table: PgTableFn<string | undefined> =
    options.schema === undefined ? pgTable : pgSchema(options.schema).table;

  return table(
    tableName,
    {
      id: uuid("id").primaryKey().defaultRandom(),
      occurredAt: auditTimestamp("occurred_at"),
      recordedAt: auditTimestamp("recorded_at"),
      scopeId: scopeText(scopeColumn, scopeRequired),
      action: text("action").notNull(),
      actorKind: text("actor_kind").notNull(),
      actorId: text("actor_id").notNull(),
      targets: jsonb("targets").$type<AuditTarget[]>().notNull().default([]),
      surface: text("surface").notNull(),
      requestId: text("request_id").notNull(),
      version: integer("version").notNull(),
      metadata: jsonb("metadata").$type<AuditMetadata>().notNull().default({}),
      idempotencyKey: text("idempotency_key"),
    },
    (columns) => [
      index(`${tableName}_scope_keyset_idx`).on(
        columns.scopeId,
        columns.occurredAt.desc(),
        columns.id.desc(),
      ),
      uniqueIndex(`${tableName}_scope_idempotency_idx`)
        .on(columns.scopeId, columns.idempotencyKey)
        .where(
          sql`${columns.idempotencyKey} is not null and ${columns.scopeId} is not null`,
        ),
      // Kept with scopeRequired (it stays empty), so toggling it migrates
      // one NOT NULL and no index.
      uniqueIndex(`${tableName}_unscoped_idempotency_idx`)
        .on(columns.idempotencyKey)
        .where(
          sql`${columns.idempotencyKey} is not null and ${columns.scopeId} is null`,
        ),
    ],
  );
}

export type AuditTable = ReturnType<typeof createAuditTable>;
