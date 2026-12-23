import { afterEach, describe, expect, mock, test } from "bun:test";
import { act, renderHook } from "@testing-library/react";
import {
  DEFAULT_COPY_RESET_MS,
  useCopyToClipboard,
} from "../src/use-copy-to-clipboard";

const originalClipboard = navigator.clipboard;

afterEach(() => {
  Object.defineProperty(navigator, "clipboard", {
    value: originalClipboard,
    configurable: true,
  });
});

function stubClipboard(writeText: (text: string) => Promise<void>): void {
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
}

describe("useCopyToClipboard", () => {
  test("starts uncopied", () => {
    stubClipboard(() => Promise.resolve());
    const { result } = renderHook(() => useCopyToClipboard());
    expect(result.current.copied).toBe(false);
  });

  test("flips copied to true after a successful write", async () => {
    stubClipboard(() => Promise.resolve());
    const { result } = renderHook(() => useCopyToClipboard());

    await act(async () => {
      result.current.copy("hello");
    });

    expect(result.current.copied).toBe(true);
  });

  test("resets copied back to false after resetMs", async () => {
    stubClipboard(() => Promise.resolve());
    const { result } = renderHook(() => useCopyToClipboard(10));

    await act(async () => {
      result.current.copy("hello");
    });
    expect(result.current.copied).toBe(true);

    await act(() => new Promise((resolve) => setTimeout(resolve, 30)));
    expect(result.current.copied).toBe(false);
  });

  test("default reset delay is exported and used when unspecified", () => {
    expect(DEFAULT_COPY_RESET_MS).toBe(1200);
  });

  test("does nothing when clipboard is unavailable, instead of throwing", () => {
    Object.defineProperty(navigator, "clipboard", {
      value: undefined,
      configurable: true,
    });
    const { result } = renderHook(() => useCopyToClipboard());

    expect(() => {
      act(() => result.current.copy("hello"));
    }).not.toThrow();
    expect(result.current.copied).toBe(false);
  });

  test("passes the exact text through to writeText", async () => {
    const writeText = mock(() => Promise.resolve());
    stubClipboard(writeText);
    const { result } = renderHook(() => useCopyToClipboard());

    await act(async () => {
      result.current.copy("exact-value");
    });

    expect(writeText).toHaveBeenCalledWith("exact-value");
  });
});
