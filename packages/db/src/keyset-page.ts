export interface KeysetPage<T> {
  items: T[];
  hasMore: boolean;
  nextCursor: string | null;
}

/**
 * Fetches one row beyond `limit` so "is there another page" is answered by
 * the read itself rather than by a second counting query. The `where`/
 * `orderBy` that defines the page's order stays with the caller - this
 * function only fetches, slices off the lookahead row, and derives the next
 * cursor.
 */
export async function fetchKeysetPage<T>(
  fetchPage: (limit: number) => Promise<T[]>,
  limit: number,
  toCursor: (lastItem: T) => string,
): Promise<KeysetPage<T>> {
  const rows = await fetchPage(limit + 1);
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const lastItem = items.at(-1);
  return {
    items,
    hasMore,
    nextCursor: hasMore && lastItem ? toCursor(lastItem) : null,
  };
}
