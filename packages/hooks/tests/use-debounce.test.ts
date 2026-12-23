import { describe, expect, test } from "bun:test";
import { act, renderHook } from "@testing-library/react";
import { DEFAULT_DEBOUNCE_DELAY_MS, useDebounce } from "../src/use-debounce";

const TEST_DEBOUNCE_DELAY_MS = 30;
const SETTLE_BUFFER_MS = 40;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe("useDebounce", () => {
  test("keeps the initial value on first render", () => {
    const { result } = renderHook(() =>
      useDebounce("initial", TEST_DEBOUNCE_DELAY_MS),
    );
    expect(result.current).toBe("initial");
  });

  test("uses the default delay constant when none is given", () => {
    expect(DEFAULT_DEBOUNCE_DELAY_MS).toBe(300);
  });

  test("does not update before the delay elapses", async () => {
    const { result, rerender } = renderHook(
      ({ value }) => useDebounce(value, TEST_DEBOUNCE_DELAY_MS),
      { initialProps: { value: "first" } },
    );

    rerender({ value: "second" });
    expect(result.current).toBe("first");
  });

  test("updates to the latest value once the delay elapses", async () => {
    const { result, rerender } = renderHook(
      ({ value }) => useDebounce(value, TEST_DEBOUNCE_DELAY_MS),
      { initialProps: { value: "first" } },
    );

    rerender({ value: "second" });
    await act(() => wait(TEST_DEBOUNCE_DELAY_MS + SETTLE_BUFFER_MS));

    expect(result.current).toBe("second");
  });

  test("only commits the last value from a rapid burst of updates", async () => {
    const { result, rerender } = renderHook(
      ({ value }) => useDebounce(value, TEST_DEBOUNCE_DELAY_MS),
      { initialProps: { value: "a" } },
    );

    rerender({ value: "b" });
    rerender({ value: "c" });
    rerender({ value: "d" });
    await act(() => wait(TEST_DEBOUNCE_DELAY_MS + SETTLE_BUFFER_MS));

    expect(result.current).toBe("d");
  });
});
