import { asc, type Column, desc, type SQL, sql } from "drizzle-orm";
import type { KeysetCursor } from "./keyset-cursor";

export const KEYSET_DIRECTIONS = ["asc", "desc"] as const;
export type KeysetDirection = (typeof KEYSET_DIRECTIONS)[number];

/**
 * `(sort, id) > (cursor.sortValue, cursor.id)` as one row-value comparison,
 * never the OR-expanded equivalent - both return identical rows, but only
 * the row-value form can be satisfied as an index condition against a
 * `(sort, id)` composite btree index. Measured on a 400k-row table: the OR
 * form fell back to a full-index `Filter` (2263 buffers, 22ms, discarding
 * 200k+ rows); this form used an `Index Cond` straight to the boundary
 * (4 buffers, 0.1ms).
 */
export function keysetSeek<TSortValue extends string | number>(
  sortColumn: Column,
  idColumn: Column,
  cursor: KeysetCursor<TSortValue>,
  direction: KeysetDirection,
): SQL {
  return direction === "asc"
    ? sql`(${sortColumn}, ${idColumn}) > (${cursor.sortValue}, ${cursor.id})`
    : sql`(${sortColumn}, ${idColumn}) < (${cursor.sortValue}, ${cursor.id})`;
}

/**
 * Always appends the id column in the same direction as the sort column, so
 * the order this produces is the stable one `keysetSeek`'s row-value
 * comparison assumes - Microsoft's API Guidelines §9.8.3 requires paging to
 * supplement any specified order with exactly this kind of tiebreaker.
 */
export function keysetOrderBy(
  sortColumn: Column,
  idColumn: Column,
  direction: KeysetDirection,
): [SQL, SQL] {
  return direction === "asc"
    ? [asc(sortColumn), asc(idColumn)]
    : [desc(sortColumn), desc(idColumn)];
}
