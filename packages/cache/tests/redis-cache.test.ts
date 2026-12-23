import { describe, expect, test } from "bun:test";
import { redisCacheWithTransport } from "../src/adapters/redis";
import type {
  RedisSetOptions,
  RedisTransportPort,
} from "../src/redis/redis-transport-port";

function fakeRedisTransport(): RedisTransportPort & {
  store: Map<string, string>;
  lastSetOptions: RedisSetOptions | undefined;
  closed: boolean;
} {
  const store = new Map<string, string>();
  let lastSetOptions: RedisSetOptions | undefined;
  let closed = false;

  return {
    store,
    get lastSetOptions() {
      return lastSetOptions;
    },
    get closed() {
      return closed;
    },
    async get(key) {
      return store.get(key) ?? null;
    },
    async set(key, value, options) {
      lastSetOptions = options;
      store.set(key, value);
    },
    async del(key) {
      store.delete(key);
    },
    async exists(key) {
      return store.has(key);
    },
    close() {
      closed = true;
    },
  };
}

function unreachableRedisTransport(): RedisTransportPort {
  const fail = () => {
    throw new Error("redis unreachable");
  };
  return {
    get: fail,
    set: fail,
    del: fail,
    exists: fail,
    close() {},
  };
}

describe("redisCache", () => {
  test("round-trips a value through set, get, has and delete", async () => {
    const transport = fakeRedisTransport();
    const cache = redisCacheWithTransport(transport);

    await cache.set("key", "value");
    expect(await cache.get<string>("key")).toBe("value");
    expect(await cache.has("key")).toBe(true);
    await cache.delete("key");
    expect(await cache.get<string>("key")).toBeUndefined();
    expect(await cache.has("key")).toBe(false);
  });

  test("JSON-serializes non-string values at the Redis boundary", async () => {
    const transport = fakeRedisTransport();
    const cache = redisCacheWithTransport(transport);

    await cache.set("user", { id: 1, active: true });
    expect(transport.store.get("user")).toBe('{"id":1,"active":true}');
    expect(await cache.get<{ id: number; active: boolean }>("user")).toEqual({
      id: 1,
      active: true,
    });
  });

  test("passes ttlMs through to the transport as pxMs", async () => {
    const transport = fakeRedisTransport();
    const cache = redisCacheWithTransport(transport);

    await cache.set("key", "value", 30_000);
    expect(transport.lastSetOptions).toEqual({ pxMs: 30_000 });
  });

  test("falls back to defaultTtlMs when no per-call ttlMs is given", async () => {
    const transport = fakeRedisTransport();
    const cache = redisCacheWithTransport(transport, { defaultTtlMs: 60_000 });

    await cache.set("key", "value");
    expect(transport.lastSetOptions).toEqual({ pxMs: 60_000 });
  });

  test("getOrSet calls produce only once for concurrent calls on the same key", async () => {
    const transport = fakeRedisTransport();
    const cache = redisCacheWithTransport(transport);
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
    const transport = fakeRedisTransport();
    const cache = redisCacheWithTransport(transport);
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
    const transport = fakeRedisTransport();
    const cache = redisCacheWithTransport(transport);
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

  test("without onError, a transport failure rejects the caller", async () => {
    const cache = redisCacheWithTransport(unreachableRedisTransport());
    await expect(cache.get("key")).rejects.toThrow("redis unreachable");
    await expect(cache.set("key", "value")).rejects.toThrow(
      "redis unreachable",
    );
  });

  test("with onError, get/has fail open to a miss instead of throwing", async () => {
    const errors: Array<{ op: string }> = [];
    const cache = redisCacheWithTransport(unreachableRedisTransport(), {
      onError: (_error, op) => errors.push({ op }),
    });

    expect(await cache.get("key")).toBeUndefined();
    expect(await cache.has("key")).toBe(false);
    expect(errors).toEqual([{ op: "get" }, { op: "has" }]);
  });

  test("with onError, set/delete fail open to a no-op instead of throwing", async () => {
    const errors: Array<{ op: string }> = [];
    const cache = redisCacheWithTransport(unreachableRedisTransport(), {
      onError: (_error, op) => errors.push({ op }),
    });

    await expect(cache.set("key", "value")).resolves.toBeUndefined();
    await expect(cache.delete("key")).resolves.toBeUndefined();
    expect(errors).toEqual([{ op: "set" }, { op: "delete" }]);
  });

  test("with onError, getOrSet still computes and returns produce's value when Redis is down", async () => {
    const cache = redisCacheWithTransport(unreachableRedisTransport(), {
      onError: () => {},
    });

    const value = await cache.getOrSet(
      "key",
      undefined,
      async () => "computed",
    );
    expect(value).toBe("computed");
  });

  test("close() closes the transport but never clears stored keys", async () => {
    const transport = fakeRedisTransport();
    const cache = redisCacheWithTransport(transport);
    await cache.set("key", "value");

    await cache.close();

    expect(transport.closed).toBe(true);
    expect(transport.store.get("key")).toBe('"value"');
  });
});
