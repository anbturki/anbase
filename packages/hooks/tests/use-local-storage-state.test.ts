import { beforeEach, describe, expect, test } from "bun:test";
import { act, renderHook } from "@testing-library/react";
import { useLocalStorageState } from "../src/use-local-storage-state";

beforeEach(() => {
  window.localStorage.clear();
});

describe("useLocalStorageState", () => {
  test("returns the initial value when nothing is stored", () => {
    const { result } = renderHook(() =>
      useLocalStorageState("greeting", "hello"),
    );
    expect(result.current[0]).toBe("hello");
  });

  test("reads a JSON-serialized value already in storage", () => {
    window.localStorage.setItem("count", JSON.stringify(42));
    const { result } = renderHook(() => useLocalStorageState("count", 0));
    expect(result.current[0]).toBe(42);
  });

  test("persists an updated value as JSON", () => {
    const { result } = renderHook(() =>
      useLocalStorageState("count", 0 as number),
    );

    act(() => {
      result.current[1](5);
    });

    expect(result.current[0]).toBe(5);
    expect(window.localStorage.getItem("count")).toBe("5");
  });

  test("supports a functional updater based on the previous value", () => {
    const { result } = renderHook(() =>
      useLocalStorageState("count", 1 as number),
    );

    act(() => {
      result.current[1]((previous) => previous + 1);
    });

    expect(result.current[0]).toBe(2);
  });

  test("syncs when a storage event fires for the same key", () => {
    const { result } = renderHook(() =>
      useLocalStorageState("count", 0 as number),
    );

    act(() => {
      window.localStorage.setItem("count", JSON.stringify(9));
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: "count",
          newValue: JSON.stringify(9),
        }),
      );
    });

    expect(result.current[0]).toBe(9);
  });

  test("ignores storage events for a different key", () => {
    const { result } = renderHook(() =>
      useLocalStorageState("count", 0 as number),
    );

    act(() => {
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: "other-key",
          newValue: JSON.stringify(99),
        }),
      );
    });

    expect(result.current[0]).toBe(0);
  });
});
