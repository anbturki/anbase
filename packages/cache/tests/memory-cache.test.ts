import { describe, expect, test } from "bun:test";
import { memoryCache } from "../src/index";

describe("memoryCache", () => {
  test("round-trips a value through set, get, has and delete", async () => {
    const cache = memoryCache();
    await cache.set("key", "value");
    expect(await cache.get<string>("key")).toBe("value");
    expect(await cache.has("key")).toBe(true);
    await cache.delete("key");
    expect(await cache.get<string>("key")).toBeUndefined();
    expect(await cache.has("key")).toBe(false);
  });

  test("expires an entry once its ttl has elapsed", async () => {
    const cache = memoryCache();
    await cache.set("key", "value", 10);
    expect(await cache.get<string>("key")).toBe("value");
    await Bun.sleep(20);
    expect(await cache.get<string>("key")).toBeUndefined();
    expect(await cache.has("key")).toBe(false);
  });

  test("getOrSet calls produce only once for concurrent calls on the same key", async () => {
    const cache = memoryCache();
    let calls = 0;
    const produce = async () => {
      calls += 1;
      await Bun.sleep(10);
      return "produced";
    };

    const results = await Promise.all([
      cache.getOrSet("key", undefined, produce),
      cache.getOrSet("key", undefined, produce),
      cache.getOrSet("key", undefined, produce),
    ]);

    expect(calls).toBe(1);
    expect(results).toEqual(["produced", "produced", "produced"]);
  });

  test("getOrSet does not call produce when the key is already cached", async () => {
    const cache = memoryCache();
    await cache.set("key", "cached");
    let calls = 0;
    const value = await cache.getOrSet("key", undefined, async () => {
      calls += 1;
      return "produced";
    });

    expect(value).toBe("cached");
    expect(calls).toBe(0);
  });

  test("a failing produce rejects the caller and does not poison the in-flight map", async () => {
    const cache = memoryCache();
    let calls = 0;
    const failingProduce = async () => {
      calls += 1;
      throw new Error("boom");
    };

    await expect(
      cache.getOrSet("key", undefined, failingProduce),
    ).rejects.toThrow("boom");
    expect(calls).toBe(1);

    const value = await cache.getOrSet("key", undefined, async () => {
      calls += 1;
      return "recovered";
    });

    expect(value).toBe("recovered");
    expect(calls).toBe(2);
  });

  test("never expires when ttlMs is undefined", async () => {
    const cache = memoryCache();
    await cache.set("key", "value");
    await Bun.sleep(20);
    expect(await cache.get<string>("key")).toBe("value");
  });

  test("evicts the least-recently-used entry once maxEntries is exceeded", async () => {
    const cache = memoryCache({ maxEntries: 2 });
    await cache.set("a", "1");
    await cache.set("b", "2");
    await cache.set("c", "3");

    expect(await cache.has("a")).toBe(false);
    expect(await cache.has("b")).toBe(true);
    expect(await cache.has("c")).toBe(true);
  });

  test("reading an entry protects it from eviction", async () => {
    const cache = memoryCache({ maxEntries: 2 });
    await cache.set("a", "1");
    await cache.set("b", "2");
    await cache.get<string>("a");
    await cache.set("c", "3");

    expect(await cache.has("a")).toBe(true);
    expect(await cache.has("b")).toBe(false);
    expect(await cache.has("c")).toBe(true);
  });

  test("overwriting an existing key never evicts while under capacity", async () => {
    const cache = memoryCache({ maxEntries: 2 });
    await cache.set("a", "1");
    await cache.set("b", "2");
    await cache.set("a", "1-updated");

    expect(await cache.get<string>("a")).toBe("1-updated");
    expect(await cache.has("b")).toBe(true);
  });

  test("grows without bound when maxEntries is not set", async () => {
    const cache = memoryCache();
    for (let i = 0; i < 100; i++) {
      await cache.set(`key-${i}`, i);
    }
    expect(await cache.has("key-0")).toBe(true);
    expect(await cache.has("key-99")).toBe(true);
  });

  test("close clears cached and in-flight entries", async () => {
    const cache = memoryCache();
    await cache.set("key", "value");
    const pending = cache.getOrSet("other", undefined, async () => {
      await Bun.sleep(20);
      return "produced";
    });

    await cache.close();
    expect(await cache.get<string>("key")).toBeUndefined();
    await expect(pending).resolves.toBe("produced");
  });
});
