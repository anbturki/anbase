"use client";

import { useCallback, useState } from "react";
import { type AdvanceOptions, advanceCursor } from "./advance-cursor";
import type { PagedSource } from "./paged-source";

export interface UseCursorResult<T> {
  current: T | undefined;
  /** 1-based, for "number 3 of the ones we found". */
  position: number;
  next: () => void;
  reset: () => void;
  /** True when past the end and the next page has not landed yet. */
  isWaiting: boolean;
}

export interface UseCursorOptions extends AdvanceOptions {
  /** Changing this resets to the first item - a new filter is a new pool. */
  resetKey?: unknown;
}

/**
 * Steps a cursor through a `PagedSource` one item at a time. `wrap`
 * defaults to `true` (see `advanceCursor`) - a cursor whose only control
 * disables itself at the end is the failure this exists to prevent. Past
 * the end while a fetch is in flight, `current` is `undefined` and
 * `isWaiting` is `true` rather than the cursor silently refusing to move.
 */
export function useCursor<T>(
  source: PagedSource<T>,
  options?: UseCursorOptions,
): UseCursorResult<T> {
  const resetKey = options?.resetKey;
  const [index, setIndex] = useState(0);
  const [prevResetKey, setPrevResetKey] = useState(resetKey);

  if (resetKey !== prevResetKey) {
    setPrevResetKey(resetKey);
    setIndex(0);
  }

  const total = source.items.length;
  const { hasMore, loadMore } = source;
  const { wrap, prefetchWithin } = options ?? {};

  const next = useCallback(() => {
    const advance = advanceCursor(index, total, hasMore, {
      wrap,
      prefetchWithin,
    });
    setIndex(advance.index);
    if (advance.fetchMore) {
      loadMore();
    }
  }, [index, total, hasMore, loadMore, wrap, prefetchWithin]);

  const reset = useCallback(() => setIndex(0), []);

  return {
    current: source.items[index],
    position: index + 1,
    next,
    reset,
    isWaiting: index >= total && hasMore,
  };
}
