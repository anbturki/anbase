import { admitFixedWindow, type FixedWindow } from "../fixed-window";
import type { AdmitResult, RateLimiterPort } from "../rate-limiter-port";

export type MemoryRateLimiterOptions = {
  limit: number;
  windowMs: number;
  now?: () => number;
  maxKeys?: number;
};

export const MEMORY_RATE_LIMITER_DEFAULTS = {
  maxKeys: 50_000,
} as const satisfies Required<Pick<MemoryRateLimiterOptions, "maxKeys">>;

/**
 * Per-process counts. On Cloudflare Workers each isolate has its own memory,
 * so this limiter does not enforce a limit there - use
 * `durableObjectRateLimiter`.
 */
export function memoryRateLimiter(
  options: MemoryRateLimiterOptions,
): RateLimiterPort {
  const { limit, windowMs } = options;
  const now = options.now ?? Date.now;
  const maxKeys = options.maxKeys ?? MEMORY_RATE_LIMITER_DEFAULTS.maxKeys;
  // Map iteration order is insertion order, so re-inserting on every touch
  // keeps the least-recently-touched key first for eviction.
  const windows = new Map<string, FixedWindow>();

  function evictOldestIfFull(): void {
    if (windows.size < maxKeys) return;
    const oldestKey = windows.keys().next().value;
    if (oldestKey !== undefined) windows.delete(oldestKey);
  }

  async function admit(key: string): Promise<AdmitResult> {
    const current = windows.get(key);
    const { result, window } = admitFixedWindow(
      current,
      now(),
      limit,
      windowMs,
    );
    if (current === undefined) evictOldestIfFull();
    windows.delete(key);
    windows.set(key, window);
    return result;
  }

  async function reset(key: string): Promise<void> {
    windows.delete(key);
  }

  return { kind: "memory", admit, reset };
}
