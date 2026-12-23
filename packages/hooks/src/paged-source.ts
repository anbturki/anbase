/**
 * Anything that yields items incrementally - a TanStack infinite query, a
 * plain array wrapped in a constant `hasMore: false`, or a hand-rolled
 * loader. `useCursor` only reads this shape; it never knows where the items
 * came from.
 */
export interface PagedSource<T> {
  items: readonly T[];
  hasMore: boolean;
  isLoadingMore: boolean;
  loadMore: () => void;
}
