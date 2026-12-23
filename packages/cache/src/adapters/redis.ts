import type { CachePort } from "../cache-port";
import type { RedisTransportPort } from "../redis/redis-transport-port";
import type { RedisConfig } from "../redis/select-redis-transport";
import { createRedisTransport } from "../redis/select-redis-transport";

export const REDIS_CACHE_TRANSPORT_OPS = [
  "get",
  "set",
  "has",
  "delete",
] as const;
export type RedisCacheTransportOp = (typeof REDIS_CACHE_TRANSPORT_OPS)[number];

export type RedisCacheOptions = {
  defaultTtlMs?: number;
  /** Degrades to "always compute" instead of crashing. Omitted preserves throw-through. */
  onError?: (error: unknown, op: RedisCacheTransportOp) => void;
};

export function redisCache(
  config: RedisConfig,
  options?: RedisCacheOptions,
): CachePort {
  return redisCacheWithTransport(createRedisTransport(config), options);
}

/**
 * Takes an already-built transport rather than a RedisConfig, so tests can
 * inject a fake transport instead of a live Redis or Upstash connection.
 */
export function redisCacheWithTransport(
  transport: RedisTransportPort,
  options?: RedisCacheOptions,
): CachePort {
  const inFlight = new Map<string, Promise<unknown>>();

  function resolveTtlMs(ttlMs: number | undefined): number | undefined {
    return ttlMs ?? options?.defaultTtlMs;
  }

  async function callTransport<T>(
    op: RedisCacheTransportOp,
    fallback: T,
    fn: () => Promise<T>,
  ): Promise<T> {
    if (!options?.onError) {
      return fn();
    }
    try {
      return await fn();
    } catch (error) {
      options.onError(error, op);
      return fallback;
    }
  }

  async function get<T>(key: string): Promise<T | undefined> {
    const raw = await callTransport("get", null, () => transport.get(key));
    return raw === null ? undefined : (JSON.parse(raw) as T);
  }

  async function set<T>(key: string, value: T, ttlMs?: number): Promise<void> {
    await callTransport("set", undefined, () =>
      transport.set(key, JSON.stringify(value), {
        pxMs: resolveTtlMs(ttlMs),
      }),
    );
  }

  async function has(key: string): Promise<boolean> {
    return callTransport("has", false, () => transport.exists(key));
  }

  async function del(key: string): Promise<void> {
    await callTransport("delete", undefined, () => transport.del(key));
  }

  async function produceAndCache<T>(
    key: string,
    ttlMs: number | undefined,
    produce: () => Promise<T>,
  ): Promise<T> {
    const cached = await get<T>(key);
    if (cached !== undefined) {
      return cached;
    }
    const value = await produce();
    await set(key, value, ttlMs);
    return value;
  }

  async function getOrSet<T>(
    key: string,
    ttlMs: number | undefined,
    produce: () => Promise<T>,
  ): Promise<T> {
    // Must read the in-flight map synchronously, before any `await`, so
    // concurrent same-process calls see each other's entry before any of
    // them reaches produceAndCache's Redis round-trip - otherwise every
    // concurrent caller races past an empty map at once and each ends up
    // calling `produce`, defeating the guard.
    const pending = inFlight.get(key);
    if (pending !== undefined) {
      return pending as Promise<T>;
    }

    const production = produceAndCache(key, ttlMs, produce).finally(() => {
      inFlight.delete(key);
    });

    inFlight.set(key, production);
    return production;
  }

  async function close(): Promise<void> {
    inFlight.clear();
    transport.close();
  }

  return { kind: "redis", get, set, has, delete: del, getOrSet, close };
}
