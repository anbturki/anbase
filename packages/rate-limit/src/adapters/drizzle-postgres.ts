import { eq, lte, type SQL, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type { RateLimitTable } from "../rate-limit-table";
import type { AdmitResult, RateLimiterPort } from "../rate-limiter-port";

/** A drizzle Postgres database; not a transaction, so a rollback cannot undo a count. */
export type DrizzlePostgresRateLimitExecutor = Pick<
  PgDatabase<PgQueryResultHKT, Record<string, unknown>>,
  "insert" | "delete"
>;

export interface DrizzlePostgresRateLimiterOptions {
  db: DrizzlePostgresRateLimitExecutor;
  table: RateLimitTable;
  limit: number;
  windowMs: number;
  /**
   * Prepended to every key, so limiters with different limits or windows can
   * share one table without sharing counts.
   */
  keyPrefix?: string;
  /**
   * Epoch milliseconds. Omitted means the database clock, so every
   * application instance reads the same time.
   */
  now?: () => number;
}

export interface PruneExpiredRateLimitsOptions {
  db: DrizzlePostgresRateLimitExecutor;
  table: RateLimitTable;
  now?: () => number;
}

export const DEFAULT_DRIZZLE_POSTGRES_RATE_LIMITER = {
  keyPrefix: "",
} as const;

// blockedCount (limit + 1) is bound as a Postgres integer (int4, max 2147483647).
const MAX_LIMIT = 2 ** 31 - 2;

function assertPositiveInteger(name: string, value: number, max: number): void {
  if (Number.isInteger(value) && value >= 1 && value <= max) return;
  throw new RangeError(
    `${name} must be a positive integer no greater than ${max}, got ${value}.`,
  );
}

function clockExpression(now: (() => number) | undefined): SQL {
  if (now === undefined) {
    return sql`date_trunc('milliseconds', statement_timestamp())`;
  }
  const value = now();
  if (!Number.isFinite(value)) {
    throw new RangeError(
      `now() must return a finite epoch millisecond, got ${value}.`,
    );
  }
  return sql`${new Date(value).toISOString()}::timestamptz`;
}

/**
 * One `INSERT ... ON CONFLICT (key) DO UPDATE ... RETURNING` per admit, so
 * concurrent requests for one key serialise on its row and never read a
 * stale count. A blocked call stores `limit + 1` and leaves the window as it
 * was, so the returned count alone says whether this call was admitted.
 */
export function drizzlePostgresRateLimiter(
  options: DrizzlePostgresRateLimiterOptions,
): RateLimiterPort {
  const { db, table, limit, windowMs, now } = options;
  const keyPrefix =
    options.keyPrefix ?? DEFAULT_DRIZZLE_POSTGRES_RATE_LIMITER.keyPrefix;
  assertPositiveInteger("limit", limit, MAX_LIMIT);
  assertPositiveInteger("windowMs", windowMs, Number.MAX_SAFE_INTEGER);
  const blockedCount = limit + 1;

  async function admit(key: string): Promise<AdmitResult> {
    const clock = clockExpression(now);
    const windowEnd = sql`${clock} + ${windowMs}::double precision * interval '1 millisecond'`;
    const expired = sql`${table.expiresAt} <= ${clock}`;
    const [row] = await db
      .insert(table)
      .values({
        key: `${keyPrefix}${key}`,
        count: 1,
        windowStart: clock,
        expiresAt: windowEnd,
      })
      .onConflictDoUpdate({
        target: table.key,
        set: {
          count: sql`case when ${expired} then 1 else least(${table.count} + 1, ${blockedCount}::integer) end`,
          windowStart: sql`case when ${expired} then ${clock} else ${table.windowStart} end`,
          expiresAt: sql`case when ${expired} then ${windowEnd} else ${table.expiresAt} end`,
        },
      })
      .returning({
        count: table.count,
        retryAfterMs:
          sql`(extract(epoch from (${table.expiresAt} - ${clock})) * 1000)::bigint`.mapWith(
            Number,
          ),
      });
    if (row === undefined) {
      throw new Error("The rate-limit upsert returned no row.");
    }
    if (row.count <= limit) return { allowed: true };
    return { allowed: false, retryAfterMs: row.retryAfterMs };
  }

  async function reset(key: string): Promise<void> {
    await db.delete(table).where(eq(table.key, `${keyPrefix}${key}`));
  }

  return { kind: "drizzle-postgres", admit, reset };
}

/**
 * Deletes every row whose window has ended; run it on a schedule. Give it
 * the same clock as the limiter it prunes for - a prune running ahead of the
 * limiter's clock can delete a row a caller is still blocked on, resetting
 * the window early.
 */
export async function pruneExpiredRateLimits(
  options: PruneExpiredRateLimitsOptions,
): Promise<number> {
  const { db, table, now } = options;
  const deleted = await db
    .delete(table)
    .where(lte(table.expiresAt, clockExpression(now)))
    .returning({ key: table.key });
  return deleted.length;
}
