"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";

export type UseMediaQueryOptions = {
  /**
   * What the query reports on the server and on the very first client render.
   * React requires the server snapshot to match the initial client one, so
   * this is returned verbatim rather than probed from `matchMedia` - probing
   * would hydrate a different value than the server sent.
   *
   * Viewport width is not knowable server-side, so an app that server-renders
   * a layout branched on a media query has to seed this itself (a UA hint, a
   * stored preference). Left at `false`, a mobile visitor gets the desktop
   * branch until hydration completes.
   */
  defaultMatches?: boolean;
};

const NOOP_UNSUBSCRIBE = (): void => {};

function matchMediaOrNull(query: string): MediaQueryList | null {
  if (typeof window === "undefined" || !window.matchMedia) {
    return null;
  }
  return window.matchMedia(query);
}

/**
 * Subscribes to a CSS media query.
 *
 * Built on `useSyncExternalStore` rather than `useState` + `useEffect`
 * (react.dev/reference/react/useSyncExternalStore, "a value exposed by the
 * browser that changes over time"). The distinction matters: an effect-based
 * hook always renders its default first and corrects after mount, so a
 * component that branches its tree on the result mounts the wrong branch and
 * then remounts. Reading the snapshot during render removes that entirely
 * once the client owns the render.
 */
export function useMediaQuery(
  query: string,
  { defaultMatches = false }: UseMediaQueryOptions = {},
): boolean {
  // Memoised because React calls getSnapshot on every render and again to
  // compare, and a fresh matchMedia() per call would allocate a new
  // MediaQueryList each time.
  const mediaQueryList = useMemo(() => matchMediaOrNull(query), [query]);

  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (!mediaQueryList) {
        return NOOP_UNSUBSCRIBE;
      }
      mediaQueryList.addEventListener("change", onStoreChange);
      return () => {
        mediaQueryList.removeEventListener("change", onStoreChange);
      };
    },
    [mediaQueryList],
  );

  const getSnapshot = useCallback(
    () => mediaQueryList?.matches ?? defaultMatches,
    [mediaQueryList, defaultMatches],
  );

  const getServerSnapshot = useCallback(() => defaultMatches, [defaultMatches]);

  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
