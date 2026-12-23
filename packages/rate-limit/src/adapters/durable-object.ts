import { admitFixedWindow, type FixedWindow } from "../fixed-window";
import type { AdmitResult, RateLimiterPort } from "../rate-limiter-port";

/** The subset of a Durable Object's `ctx.storage` the counter uses. */
export interface CounterStorageLike {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<boolean>;
}

/** What the consumer's Durable Object class exposes over RPC. */
export interface FixedWindowCounter {
  admit(limit: number, windowMs: number): Promise<AdmitResult>;
  reset(): Promise<void>;
}

/** A Durable Object namespace binding, reduced to getting a stub by name. */
export interface CounterNamespaceLike {
  getByName(name: string): FixedWindowCounter;
}

export type DurableObjectRateLimiterOptions = {
  namespace: CounterNamespaceLike;
  limit: number;
  windowMs: number;
};

const WINDOW_KEY = "window";

/**
 * The counter logic for one key, run inside the consumer's Durable Object:
 *
 * ```ts
 * export class RateLimitCounter extends DurableObject {
 *   counter = fixedWindowCounter(this.ctx.storage);
 *   admit(limit: number, windowMs: number) { return this.counter.admit(limit, windowMs); }
 *   reset() { return this.counter.reset(); }
 * }
 * ```
 *
 * The read-modify-write needs no transaction: a Durable Object runs one
 * event at a time, and a get followed by a put with only storage I/O in
 * between is atomic. Adding any other await in between would break that.
 */
export function fixedWindowCounter(
  storage: CounterStorageLike,
  now: () => number = Date.now,
): FixedWindowCounter {
  return {
    async admit(limit, windowMs) {
      const current = await storage.get<FixedWindow>(WINDOW_KEY);
      const { result, window } = admitFixedWindow(
        current,
        now(),
        limit,
        windowMs,
      );
      if (window !== current) await storage.put(WINDOW_KEY, window);
      return result;
    },
    async reset() {
      await storage.delete(WINDOW_KEY);
    },
  };
}

/**
 * One Durable Object per rate-limit key holds that key's window, so the
 * limit holds across every isolate and location - unlike `memoryRateLimiter`
 * on Workers.
 */
export function durableObjectRateLimiter(
  options: DurableObjectRateLimiterOptions,
): RateLimiterPort {
  const { namespace, limit, windowMs } = options;
  return {
    kind: "durable-object",
    admit: (key) => namespace.getByName(key).admit(limit, windowMs),
    reset: (key) => namespace.getByName(key).reset(),
  };
}
