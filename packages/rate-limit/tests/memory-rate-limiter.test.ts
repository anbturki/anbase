import { describe, expect, test } from "bun:test";
import { memoryRateLimiter } from "../src/index";

describe("memoryRateLimiter eviction", () => {
  test("evicts the least-recently-touched key once maxKeys is exceeded", async () => {
    const limiter = memoryRateLimiter({
      limit: 1,
      windowMs: 1000,
      maxKeys: 2,
      now: () => 0,
    });
    expect((await limiter.admit("a")).allowed).toBe(true);
    expect((await limiter.admit("a")).allowed).toBe(false);

    await limiter.admit("b");
    await limiter.admit("c");

    expect((await limiter.admit("a")).allowed).toBe(true);
  });

  test("touching a key keeps it alive while an untouched sibling gets evicted", async () => {
    const limiter = memoryRateLimiter({
      limit: 1,
      windowMs: 1000,
      maxKeys: 2,
      now: () => 0,
    });
    await limiter.admit("keep");
    await limiter.admit("filler-1");
    await limiter.admit("keep");
    await limiter.admit("filler-2");

    expect((await limiter.admit("keep")).allowed).toBe(false);
    expect((await limiter.admit("filler-1")).allowed).toBe(true);
  });
});
