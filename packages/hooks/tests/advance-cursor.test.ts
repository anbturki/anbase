import { describe, expect, test } from "bun:test";
import { advanceCursor } from "../src/advance-cursor";

describe("advanceCursor", () => {
  test("moves to the next cached item without fetching", () => {
    const advance = advanceCursor(0, 5, false);
    expect(advance).toEqual({ index: 1, fetchMore: false });
  });

  test("fetches on reaching the last cached item when more exist", () => {
    const advance = advanceCursor(4, 5, true);
    expect(advance).toEqual({ index: 5, fetchMore: true });
  });

  test("wraps to the first item when the last item is genuinely the end", () => {
    const advance = advanceCursor(4, 5, false);
    expect(advance).toEqual({ index: 0, fetchMore: false });
  });

  test("wrap: false stops past the end instead of wrapping", () => {
    const advance = advanceCursor(4, 5, false, { wrap: false });
    expect(advance).toEqual({ index: 5, fetchMore: false });
  });

  test("prefetches within the configured distance from the boundary", () => {
    const advance = advanceCursor(2, 5, true, { prefetchWithin: 2 });
    expect(advance).toEqual({ index: 3, fetchMore: true });
  });

  test("does not prefetch outside the configured distance", () => {
    const advance = advanceCursor(0, 5, true, { prefetchWithin: 2 });
    expect(advance).toEqual({ index: 1, fetchMore: false });
  });

  test("does not fetch mid-list when no more pages exist", () => {
    const advance = advanceCursor(0, 5, false, { prefetchWithin: 5 });
    expect(advance).toEqual({ index: 1, fetchMore: false });
  });

  test("prefers fetching over wrapping when more items exist, even with wrap true", () => {
    const advance = advanceCursor(4, 5, true, { wrap: true });
    expect(advance.index).toBe(5);
    expect(advance.fetchMore).toBe(true);
  });

  test("an empty source with wrap true does not wrap into a nonexistent item", () => {
    const advance = advanceCursor(0, 0, false);
    expect(advance).toEqual({ index: 1, fetchMore: false });
  });
});
