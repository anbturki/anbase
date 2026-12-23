export interface CursorAdvance {
  index: number;
  fetchMore: boolean;
}

export interface AdvanceOptions {
  /** Start again at 0 instead of stopping at the end. Default `true`. */
  wrap?: boolean;
  /**
   * Ask for the next page this many items before the end, so the reader is
   * not waiting at the boundary. Default `0` - fetch only on reaching it.
   */
  prefetchWithin?: number;
}

/**
 * Pure step function for `useCursor`, kept free of React so the three
 * branches below are directly testable: there is a cached next item; that
 * was the last cached item and more exist (fetch, do not wrap - wrapping
 * while real data is still coming would show a stale repeat instead of it);
 * or that was genuinely the last item (wrap, or stop).
 */
export function advanceCursor(
  index: number,
  total: number,
  hasMore: boolean,
  options?: AdvanceOptions,
): CursorAdvance {
  const wrap = options?.wrap ?? true;
  const prefetchWithin = options?.prefetchWithin ?? 0;
  const nextIndex = index + 1;

  if (nextIndex < total) {
    const itemsAfterNext = total - nextIndex - 1;
    return {
      index: nextIndex,
      fetchMore: hasMore && itemsAfterNext <= prefetchWithin,
    };
  }

  if (hasMore) {
    return { index: nextIndex, fetchMore: true };
  }

  if (wrap && total > 0) {
    return { index: 0, fetchMore: false };
  }

  return { index: nextIndex, fetchMore: false };
}
