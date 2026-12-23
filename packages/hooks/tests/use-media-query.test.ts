import { afterEach, describe, expect, mock, test } from "bun:test";
import { act, renderHook } from "@testing-library/react";
import { useMediaQuery } from "../src/use-media-query";

class FakeMediaQueryList extends EventTarget {
  matches: boolean;
  readonly media: string;

  constructor(media: string, matches: boolean) {
    super();
    this.media = media;
    this.matches = matches;
  }

  change(nextMatches: boolean): void {
    this.matches = nextMatches;
    this.dispatchEvent(
      new MediaQueryListEvent("change", {
        matches: nextMatches,
        media: this.media,
      }),
    );
  }
}

function stubMatchMedia(initialMatches: boolean): FakeMediaQueryList {
  const list = new FakeMediaQueryList("(min-width: 768px)", initialMatches);
  window.matchMedia = mock(() => list as unknown as MediaQueryList);
  return list;
}

const originalMatchMedia = window.matchMedia;

afterEach(() => {
  window.matchMedia = originalMatchMedia;
});

describe("useMediaQuery", () => {
  test("reflects the initial match state after mount", () => {
    stubMatchMedia(true);
    const { result } = renderHook(() => useMediaQuery("(min-width: 768px)"));
    expect(result.current).toBe(true);
  });

  test("updates when the media query change event fires", () => {
    const list = stubMatchMedia(false);
    const { result } = renderHook(() => useMediaQuery("(min-width: 768px)"));
    expect(result.current).toBe(false);

    act(() => {
      list.change(true);
    });

    expect(result.current).toBe(true);
  });

  test("unsubscribes the change listener on unmount", () => {
    const list = stubMatchMedia(false);
    const removeEventListenerSpy = mock(list.removeEventListener.bind(list));
    list.removeEventListener = removeEventListenerSpy;

    const { unmount } = renderHook(() => useMediaQuery("(min-width: 768px)"));
    unmount();

    expect(removeEventListenerSpy).toHaveBeenCalledTimes(1);
  });

  test("returns false when matchMedia is unavailable", () => {
    // @ts-expect-error simulating an environment without matchMedia support
    window.matchMedia = undefined;

    const { result } = renderHook(() => useMediaQuery("(min-width: 768px)"));
    expect(result.current).toBe(false);
  });

  /**
   * The regression this hook was rewritten for. A useState + useEffect version
   * renders its default first and corrects after mount, so a caller that
   * branches its tree on the result mounts one branch and immediately remounts
   * the other. Asserting the sequence rather than the final value is what
   * catches a reintroduction - the old implementation ends on `true` too.
   */
  test("a matching query never renders false first", () => {
    stubMatchMedia(true);
    const seen: boolean[] = [];

    renderHook(() => {
      const matches = useMediaQuery("(min-width: 768px)");
      seen.push(matches);
      return matches;
    });

    expect(seen[0]).toBe(true);
    expect(seen).not.toContain(false);
  });

  test("defaultMatches seeds the value when matchMedia is unavailable", () => {
    // @ts-expect-error simulating an environment without matchMedia support
    window.matchMedia = undefined;

    const { result } = renderHook(() =>
      useMediaQuery("(min-width: 768px)", { defaultMatches: true }),
    );
    expect(result.current).toBe(true);
  });

  test("a live matchMedia result wins over defaultMatches", () => {
    stubMatchMedia(false);

    const { result } = renderHook(() =>
      useMediaQuery("(min-width: 768px)", { defaultMatches: true }),
    );
    expect(result.current).toBe(false);
  });
});
