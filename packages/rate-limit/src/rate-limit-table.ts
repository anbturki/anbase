import {
  index,
  integer,
  type PgTableFn,
  pgSchema,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export interface RateLimitTableOptions {
  tableName?: string;
  /** Postgres schema holding the table; omitted means the connection's search path. */
  schema?: string;
}

export const DEFAULT_RATE_LIMIT_TABLE = {
  tableName: "rate_limits",
} as const;

/** Windows are whole milliseconds, the unit the port's `retryAfterMs` uses. */
const MILLISECOND_PRECISION = 3;

function windowTimestamp(name: string) {
  return timestamp(name, {
    withTimezone: true,
    mode: "date",
    precision: MILLISECOND_PRECISION,
  }).notNull();
}

/**
 * One row per rate-limit key: the current fixed window's count, start and
 * end. Rows are updated in place, so the table needs no append-only guard.
 */
export function createRateLimitTable(options: RateLimitTableOptions = {}) {
  const tableName = options.tableName ?? DEFAULT_RATE_LIMIT_TABLE.tableName;
  const table: PgTableFn<string | undefined> =
    options.schema === undefined ? pgTable : pgSchema(options.schema).table;

  return table(
    tableName,
    {
      key: text("key").primaryKey(),
      count: integer("count").notNull(),
      windowStart: windowTimestamp("window_start"),
      expiresAt: windowTimestamp("expires_at"),
    },
    (columns) => [index(`${tableName}_expires_at_idx`).on(columns.expiresAt)],
  );
}

export type RateLimitTable = ReturnType<typeof createRateLimitTable>;
