import { describe, expect, mock, test } from "bun:test";
import { act, renderHook } from "@testing-library/react";
import type { PagedSource } from "../src/paged-source";
import { useCursor } from "../src/use-cursor";

function fakeSource<T>(
  overrides: Partial<PagedSource<T>> = {},
): PagedSource<T> {
  return {
    items: [],
    hasMore: false,
    isLoadingMore: false,
    loadMore: mock(() => {}),
    ...overrides,
  };
}

describe("useCursor", () => {
  test("starts on the first item", () => {
    const source = fakeSource({ items: ["a", "b", "c"] });
    const { result } = renderHook(() => useCursor(source));

    expect(result.current.current).toBe("a");
    expect(result.current.position).toBe(1);
    expect(result.current.isWaiting).toBe(false);
  });

  test("next moves to the following cached item", () => {
    const source = fakeSource({ items: ["a", "b", "c"] });
    const { result } = renderHook(() => useCursor(source));

    act(() => result.current.next());

    expect(result.current.current).toBe("b");
    expect(result.current.position).toBe(2);
  });

  test("wraps to the first item by default once the source is exhausted", () => {
    const source = fakeSource({ items: ["a", "b"] });
    const { result } = renderHook(() => useCursor(source));

    act(() => result.current.next());
    act(() => result.current.next());

    expect(result.current.current).toBe("a");
    expect(result.current.position).toBe(1);
  });

  test("wrap: false leaves the cursor past the end instead of wrapping", () => {
    const source = fakeSource({ items: ["a", "b"] });
    const { result } = renderHook(() => useCursor(source, { wrap: false }));

    act(() => result.current.next());
    act(() => result.current.next());

    expect(result.current.current).toBeUndefined();
    expect(result.current.isWaiting).toBe(false);
  });

  test("calls loadMore on reaching the last cached item, and reports isWaiting once past it", () => {
    const loadMore = mock(() => {});
    const source = fakeSource({ items: ["a", "b"], hasMore: true, loadMore });
    const { result } = renderHook(() => useCursor(source));

    act(() => result.current.next());
    expect(loadMore).toHaveBeenCalledTimes(1);
    expect(result.current.current).toBe("b");
    expect(result.current.isWaiting).toBe(false);

    act(() => result.current.next());
    expect(loadMore).toHaveBeenCalledTimes(2);
    expect(result.current.current).toBeUndefined();
    expect(result.current.isWaiting).toBe(true);
  });

  test("picks up the fetched item once the source grows past the boundary", () => {
    const source = fakeSource({ items: ["a", "b"], hasMore: true });
    const { result, rerender } = renderHook(
      ({ source: currentSource }) => useCursor(currentSource),
      { initialProps: { source } },
    );

    act(() => result.current.next());
    act(() => result.current.next());
    expect(result.current.isWaiting).toBe(true);

    rerender({
      source: fakeSource({ items: ["a", "b", "c"], hasMore: false }),
    });

    expect(result.current.current).toBe("c");
    expect(result.current.isWaiting).toBe(false);
  });

  test("reset returns to the first item", () => {
    const source = fakeSource({ items: ["a", "b", "c"] });
    const { result } = renderHook(() => useCursor(source));

    act(() => result.current.next());
    act(() => result.current.reset());

    expect(result.current.current).toBe("a");
    expect(result.current.position).toBe(1);
  });

  test("changing resetKey resets to the first item", () => {
    const source = fakeSource({ items: ["a", "b", "c"] });
    const { result, rerender } = renderHook(
      ({ resetKey }) => useCursor(source, { resetKey }),
      { initialProps: { resetKey: "filter-a" } },
    );

    act(() => result.current.next());
    expect(result.current.current).toBe("b");

    rerender({ resetKey: "filter-b" });

    expect(result.current.current).toBe("a");
  });

  test("prefetchWithin calls loadMore before the boundary is reached", () => {
    const loadMore = mock(() => {});
    const source = fakeSource({
      items: ["a", "b", "c"],
      hasMore: true,
      loadMore,
    });
    const { result } = renderHook(() =>
      useCursor(source, { prefetchWithin: 1 }),
    );

    act(() => result.current.next());

    expect(result.current.current).toBe("b");
    expect(loadMore).toHaveBeenCalledTimes(1);
  });
});
