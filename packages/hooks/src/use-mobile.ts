"use client";

import { type UseMediaQueryOptions, useMediaQuery } from "./use-media-query";

export const DEFAULT_MOBILE_BREAKPOINT_PX = 768;

export function useMobile(
  breakpointPx: number = DEFAULT_MOBILE_BREAKPOINT_PX,
  options?: UseMediaQueryOptions,
): boolean {
  return useMediaQuery(`(max-width: ${breakpointPx}px)`, options);
}
