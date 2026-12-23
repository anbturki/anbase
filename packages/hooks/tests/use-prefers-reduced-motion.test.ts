import { afterEach, describe, expect, mock, test } from "bun:test";
import { renderHook } from "@testing-library/react";
import { usePrefersReducedMotion } from "../src/use-prefers-reduced-motion";

class FakeMediaQueryList extends EventTarget {
  matches: boolean;
  readonly media: string;

  constructor(media: string, matches: boolean) {
    super();
    this.media = media;
    this.matches = matches;
  }
}

function stubMatchMedia(matches: boolean): FakeMediaQueryList {
  const list = new FakeMediaQueryList(
    "(prefers-reduced-motion: reduce)",
    matches,
  );
  window.matchMedia = mock(() => list as unknown as MediaQueryList);
  return list;
}

const originalMatchMedia = window.matchMedia;

afterEach(() => {
  window.matchMedia = originalMatchMedia;
});

describe("usePrefersReducedMotion", () => {
  test("reflects the prefers-reduced-motion match state", () => {
    stubMatchMedia(true);
    const { result } = renderHook(() => usePrefersReducedMotion());
    expect(result.current).toBe(true);
  });

  test("queries the prefers-reduced-motion media feature specifically", () => {
    const matchMedia = mock(
      () =>
        new FakeMediaQueryList(
          "(prefers-reduced-motion: reduce)",
          false,
        ) as unknown as MediaQueryList,
    );
    window.matchMedia = matchMedia;

    renderHook(() => usePrefersReducedMotion());

    expect(matchMedia).toHaveBeenCalledWith("(prefers-reduced-motion: reduce)");
  });
});
