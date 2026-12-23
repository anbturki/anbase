import { type Column, type SQL, sql } from "drizzle-orm";

/**
 * Every (key, value) pair in `filter` must be present on the row (AND),
 * which is exactly Postgres' `@>` jsonb containment - GIN-indexable, so this
 * stays cheap as a table grows. The filter is bound as a parameter, never
 * interpolated, so a key or value can hold any character without becoming
 * SQL.
 */
export function metadataContains(
  column: SQL.Aliased | Column,
  filter: Record<string, unknown>,
): SQL {
  return sql`${column} @> ${JSON.stringify(filter)}::jsonb`;
}
