import { afterEach, describe, expect, mock, test } from "bun:test";
import { renderHook } from "@testing-library/react";
import { DEFAULT_MOBILE_BREAKPOINT_PX, useMobile } from "../src/use-mobile";

const originalMatchMedia = window.matchMedia;

afterEach(() => {
  window.matchMedia = originalMatchMedia;
});

function stubMatchMediaCapture(): { queries: string[] } {
  const captured = { queries: [] as string[] };
  window.matchMedia = mock((query: string) => {
    captured.queries.push(query);
    return {
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as MediaQueryList;
  });
  return captured;
}

describe("useMobile", () => {
  test("queries the default breakpoint when none is given", () => {
    const captured = stubMatchMediaCapture();
    renderHook(() => useMobile());
    expect(captured.queries).toEqual([
      `(max-width: ${DEFAULT_MOBILE_BREAKPOINT_PX}px)`,
    ]);
  });

  test("queries a custom breakpoint when given", () => {
    const captured = stubMatchMediaCapture();
    renderHook(() => useMobile(1024));
    expect(captured.queries).toEqual(["(max-width: 1024px)"]);
  });
});
