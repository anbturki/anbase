const SQL_STATES = {
  uniqueViolation: "23505",
} as const;

/** Headroom over the real driver/ORM nesting (2 levels); guards a cyclic or adversarial `.cause` chain. */
const MAX_CAUSE_DEPTH = 5;

/**
 * postgres.js puts the SQLSTATE on the error it throws, but drizzle re-throws
 * it as a DrizzleQueryError carrying the original on `.cause` (drizzle-orm
 * 0.44.7, pg-core/session.js), so a shallow `error.code` check silently never
 * matches.
 */
export function hasSqlState(error: unknown, state: string): boolean {
  let depth = 0;
  for (
    let cursor: unknown = error;
    cursor instanceof Error && depth < MAX_CAUSE_DEPTH;
    cursor = cursor.cause, depth += 1
  ) {
    if ("code" in cursor && cursor.code === state) return true;
  }
  return false;
}

export function isUniqueViolation(error: unknown): boolean {
  return hasSqlState(error, SQL_STATES.uniqueViolation);
}
