import type { AdmitResult } from "./rate-limiter-port";

export type FixedWindow = {
  count: number;
  windowStart: number;
};

export type FixedWindowStep = {
  result: AdmitResult;
  window: FixedWindow;
};

/** One admit against a fixed window; a blocked call leaves the window as it was. */
export function admitFixedWindow(
  current: FixedWindow | undefined,
  t: number,
  limit: number,
  windowMs: number,
): FixedWindowStep {
  if (current === undefined || t - current.windowStart >= windowMs) {
    return { result: { allowed: true }, window: { count: 1, windowStart: t } };
  }
  if (current.count >= limit) {
    const retryAfterMs = current.windowStart + windowMs - t;
    return { result: { allowed: false, retryAfterMs }, window: current };
  }
  return {
    result: { allowed: true },
    window: { count: current.count + 1, windowStart: current.windowStart },
  };
}
