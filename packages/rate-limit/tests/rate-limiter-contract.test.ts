import { describe, expect, test } from "bun:test";
import {
  type CounterStorageLike,
  durableObjectRateLimiter,
  type FixedWindowCounter,
  fixedWindowCounter,
  memoryRateLimiter,
  type RateLimiterPort,
} from "../src/index";

type LimiterFactory = (options: {
  limit: number;
  windowMs: number;
  now: () => number;
}) => RateLimiterPort;

function fakeStorage(): CounterStorageLike {
  const values = new Map<string, unknown>();
  return {
    async get<T>(key: string) {
      return values.get(key) as T | undefined;
    },
    async put<T>(key: string, value: T) {
      values.set(key, structuredClone(value));
    },
    async delete(key: string) {
      return values.delete(key);
    },
  };
}

const durableObject: LimiterFactory = ({ limit, windowMs, now }) => {
  const counters = new Map<string, FixedWindowCounter>();
  return durableObjectRateLimiter({
    limit,
    windowMs,
    namespace: {
      getByName(name) {
        const existing = counters.get(name);
        if (existing) return existing;
        const counter = fixedWindowCounter(fakeStorage(), now);
        counters.set(name, counter);
        return counter;
      },
    },
  });
};

const ADAPTERS: [string, LimiterFactory][] = [
  ["memoryRateLimiter", memoryRateLimiter],
  ["durableObjectRateLimiter", durableObject],
];

describe.each(ADAPTERS)("%s", (_name, create) => {
  function limiter(limit: number, clock: { now: number }) {
    return create({ limit, windowMs: 1000, now: () => clock.now });
  }

  test("admits up to the limit and blocks the next request", async () => {
    const port = limiter(3, { now: 0 });
    for (let i = 0; i < 3; i++) {
      expect((await port.admit("k")).allowed).toBe(true);
    }
    expect((await port.admit("k")).allowed).toBe(false);
  });

  test("retryAfterMs is the time left in the window", async () => {
    const clock = { now: 0 };
    const port = limiter(1, clock);
    await port.admit("k");
    clock.now = 400;
    expect(await port.admit("k")).toEqual({
      allowed: false,
      retryAfterMs: 600,
    });
  });

  test("a blocked call does not extend the window", async () => {
    const clock = { now: 0 };
    const port = limiter(1, clock);
    await port.admit("k");
    await port.admit("k");
    clock.now = 500;
    expect(await port.admit("k")).toEqual({
      allowed: false,
      retryAfterMs: 500,
    });
    clock.now = 1000;
    expect((await port.admit("k")).allowed).toBe(true);
  });

  test("admits again once the window rolls over", async () => {
    const clock = { now: 0 };
    const port = limiter(1, clock);
    expect((await port.admit("k")).allowed).toBe(true);
    expect((await port.admit("k")).allowed).toBe(false);
    clock.now = 1000;
    expect((await port.admit("k")).allowed).toBe(true);
    expect((await port.admit("k")).allowed).toBe(false);
  });

  test("keys are independent", async () => {
    const port = limiter(1, { now: 0 });
    expect((await port.admit("a")).allowed).toBe(true);
    expect((await port.admit("a")).allowed).toBe(false);
    expect((await port.admit("b")).allowed).toBe(true);
  });

  test("reset starts a fresh window, and resetting an unknown key is a no-op", async () => {
    const port = limiter(1, { now: 0 });
    await port.admit("k");
    expect((await port.admit("k")).allowed).toBe(false);
    await port.reset("k");
    expect((await port.admit("k")).allowed).toBe(true);
    await expect(port.reset("never-admitted")).resolves.toBeUndefined();
  });
});
