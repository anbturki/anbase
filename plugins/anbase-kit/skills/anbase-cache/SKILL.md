---
name: anbase-cache
description: Use when adding an in-process or Redis-backed cache to any Bun/TypeScript service - caching a fetched/computed value by key with a TTL, memoizing an expensive call, protecting a cold cache key from a "thundering herd"/cache-stampede under concurrent load, or sharing a cache across processes/Workers isolates via Redis (Bun native TCP or Upstash REST on Cloudflare Workers). @anbase/cache is a cache port (get/set/has/delete/getOrSet/close) with a stampede-safe in-memory adapter (memoryCache) and a Redis-backed adapter (redisCache) - reach for this instead of a bare `Map`-based cache, a hand-rolled memoization helper, or a hand-rolled Redis cache wrapper, especially whenever concurrent requests might race to populate the same cold key.
---

# @anbase/cache

A cache port - `get`/`set`/`has`/`delete`/`getOrSet`/`close` - with in-memory and Redis adapters (`memoryCache`, `redisCache`). The one behavior worth understanding before reaching for anything else: `getOrSet` is stampede-safe.

See the `anbase` skill for how to install it and how to propose changes.

## Port and adapters (`CachePort`)

- `cache-port.ts` exports `CachePort` - the interface every adapter implements.
- `adapters/memory.ts` exports `memoryCache(options?: MemoryCacheOptions): CachePort` - in-process only (`MemoryCacheOptions = { defaultTtlMs?: number }`).
- `adapters/redis.ts` exports `redisCache(config: RedisConfig, options?: RedisCacheOptions): CachePort` - Redis-backed, values JSON-serialized at the boundary. `RedisConfig` is `{ provider: "bun"; url }` (Bun/Docker's native `redis://` TCP client) or `{ provider: "upstash"; url; token }` (Upstash's REST client, the only shape reachable from Cloudflare Workers, which can't hold raw TCP) - picked by which shape you pass, never auto-detected from the environment.

```ts
export interface CachePort {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T, ttlMs?: number): Promise<void>;
  has(key: string): Promise<boolean>;
  delete(key: string): Promise<void>;
  getOrSet<T>(key: string, ttlMs: number | undefined, produce: () => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
```

## getOrSet is stampede-safe - this is the reason to use it over a plain Map

Concurrent `getOrSet` calls for the **same key** while nothing is cached collapse into a **single** call to `produce`. Every caller waiting on that key receives the same resolved (or rejected) result - the in-memory adapter tracks an `inFlight` map of key -> in-progress `Promise`, and clears the in-flight entry once `produce` settles (success or failure) so a subsequent call retries cleanly rather than staying poisoned.

A naive `Map`-based cache (`if (!map.has(key)) map.set(key, await fetch())`) does **not** have this property: N concurrent requests for a cold key trigger N calls to `fetch`. `memoryCache`'s `getOrSet` collapses them to one.

## Usage

```ts
import { memoryCache } from "@anbase/cache";

const cache = memoryCache({ defaultTtlMs: 60_000 });

const user = await cache.getOrSet("user:1", 30_000, async () => {
  return fetchUser("1");
});

await cache.set("flag:beta", true);
await cache.has("flag:beta");
await cache.delete("flag:beta");
await cache.close();
```

Pass `ttlMs` explicitly per call or fall back to `defaultTtlMs`; pass `undefined` for `ttlMs` (both `set` and `getOrSet`) to never expire the entry. `close()` clears both the cached store and any in-flight productions (an in-flight call already underway still resolves normally afterward - it just won't be reused as an in-flight entry going forward).

## `redisCache` - Redis-backed adapter

Same `CachePort` shape as `memoryCache`, backed by Redis instead of an in-process `Map`:

```ts
import { redisCache } from "@anbase/cache";

// Bun/Docker
const cache = redisCache({ provider: "bun", url: process.env.REDIS_URL! });

// Cloudflare Workers - no raw TCP, so Upstash's REST client instead
const cache = redisCache({
  provider: "upstash",
  url: process.env.UPSTASH_REDIS_REST_URL!,
  token: process.env.UPSTASH_REDIS_REST_TOKEN!,
});
```

Two behaviors deliberately diverge from `memoryCache`:

- **`close()` never wipes stored keys.** `memoryCache.close()` clears its own privately-owned `Map`, safe since nothing else touches it. Redis's keyspace is shared infrastructure, so `redisCache`'s `close()` only tears down the client connection (a no-op for the Upstash REST transport, which holds no persistent connection to begin with).
- **`getOrSet`'s stampede guard is per-process only**, same as `memoryCache`'s. Concurrent calls for the same key within one process still collapse into a single `produce` call; concurrent calls from *different* processes racing a cold key do not - that would need a distributed lock (e.g. Redis `SET NX`), which this adapter does not build.

Real behavior proven by the package's own tests (`packages/cache/tests/memory-cache.test.ts`):

```ts
const results = await Promise.all([
  cache.getOrSet("key", undefined, produce),
  cache.getOrSet("key", undefined, produce),
  cache.getOrSet("key", undefined, produce),
]);
// produce was called exactly once; all three callers get its result
```

```ts
// a failing produce rejects the caller but does not poison the in-flight map -
// the next call retries produce rather than replaying the old rejection
await expect(cache.getOrSet("key", undefined, failingProduce)).rejects.toThrow("boom");
const value = await cache.getOrSet("key", undefined, recoveredProduce); // runs again, succeeds
```

## Extension points

Change what a cache call does without forking the package or writing an
adapter. Reach for the lowest rung that works (the contract every package
follows is in the `anbase-extend` skill):

| Need | Rung | Use |
|---|---|---|
| Another store (Valkey cluster, a KV binding) | adapter | any object implementing `CachePort` |
| Hit and miss metrics, key prefixes, refusing oversized values, logging failures | hook | `beforeGet`, `afterGet`, `beforeSet`, `afterSet`, `beforeHas`, `afterHas`, `beforeDelete`, `afterDelete`, `beforeGetOrSet`, `afterGetOrSet`, `onError` |
| Replace or wrap a write (skip writes in a read-only replica, mirror deletes) | override | `set`, `has`, `delete`, each gets `next` |
| Ship a reusable bundle of the above | plugin | `plugins: [...]` |
| Anything else | eject | the `anbase-eject` skill |

`extendCachePort(port, extensions)` adds them around any `CachePort`,
`memoryCache` and `redisCache` included. With no `extensions`, or ones that
add nothing, it returns `port` itself. `close` passes straight through.

```ts
import { extendCachePort, redisCache } from "@anbase/cache";

const cache = extendCachePort(redisCache({ provider: "bun", url }), {
  hooks: {
    beforeGet: (input) => ({ key: `${keyPrefix}:${input.key}` }),
    beforeSet: (input) => ({ ...input, key: `${keyPrefix}:${input.key}` }),
    afterGet: (value) => metrics.cache(value === undefined ? "miss" : "hit"),
    onError: (error, event) => logger.warn({ op: event.op, err: error }, "cache call failed"),
  },
});
```

| Point | Kind | Signature | Default | Effect |
|---|---|---|---|---|
| `beforeGet` | hook | `(input: { key }, context) => { key } \| void` | none | runs before `get(key)`; return a replacement, nothing to keep it, or throw a coded error to refuse |
| `afterGet` | hook | `(value: unknown, event: { input }) => void` | none | runs after `get`; `undefined` is a miss |
| `beforeSet` | hook | `(input: { key, value, ttlMs? }, context) => { key, value, ttlMs? } \| void` | none | runs before `set`; can change the key, the value or the TTL |
| `afterSet` | hook | `(result: void, event: { input }) => void` | none | runs after the value is stored |
| `beforeHas` | hook | `(input: { key }, context) => { key } \| void` | none | runs before `has(key)` |
| `afterHas` | hook | `(present: boolean, event: { input }) => void` | none | runs after `has` |
| `beforeDelete` | hook | `(input: { key }, context) => { key } \| void` | none | runs before `delete(key)` |
| `afterDelete` | hook | `(result: void, event: { input }) => void` | none | runs after `delete` |
| `beforeGetOrSet` | hook | `(input: { key, ttlMs? }, context) => { key, ttlMs? } \| void` | none | runs before `getOrSet`; `produce` is not part of the input |
| `afterGetOrSet` | hook | `(value: unknown, event: { input }) => void` | none | runs after `getOrSet`, with the cached or produced value |
| `onError` | hook | `(error, event: { op, phase: "before" \| "operation", input }) => void` | none | sees every failed call (`op` is `get`, `set`, `has`, `delete` or `getOrSet`), a refusing before hook included; the original error is rethrown after it |
| `set`, `has`, `delete` | override | `(input, next) => result` | the adapter's method | replaces the call; `next(input)` runs the adapter (or the override before this one) |

`get` and `getOrSet` have no override point: they return the caller's own
type, which an override could not produce safely. The hook context is
empty. Plugins (`CachePlugin`: `id`, optional `requires`, `hooks`,
`overrides`) run in list order before the caller's own hooks; the caller's
own override is outermost. Errors carry a stable `code`: `HOOK_FAILED`
(with `operationCompleted: true` from an after hook: the write happened),
and `PLUGIN_DUPLICATE`, `PLUGIN_REQUIRES`, `INVALID_PLUGIN_ID`,
`UNKNOWN_EXTENSION_POINT` when the cache is built. Exported for listing
them: `CACHE_HOOK_POINTS`, `CACHE_OVERRIDE_POINTS`, `CACHE_OPERATIONS` and
`CACHE_EXTENSION_POINTS`.

Adopting it: `bun update @anbase/cache`; `@anbase/extend` comes with it as a
peer dependency. Nothing changes until something passes extensions. In a
generated backend, wrap the cache `src/lib/cache.ts` exports.

Gotchas:

- `getOrSet` runs once as itself, so its stampede guard still collapses
  concurrent calls, and the `get`/`set` hooks do not fire inside it: a key
  prefix needs `beforeGetOrSet` too.
- `redisCache`'s own `onError` option (degrade to a miss instead of
  throwing) predates this contract and stays: with it set, a Redis failure
  becomes a miss before the hooks see it, so `onError` hooks never run for
  it.
- Values reach `afterGet` and `afterSet` as stored: log a size or a key,
  never the value, which can hold user data.

## Common mistakes

| Mistake | Fix |
|---|---|
| Hand-rolling `if (!map.has(key)) map.set(key, await fetch())` for "cache this expensive call" | Use `cache.getOrSet(key, ttlMs, produce)` - it collapses concurrent calls into one `produce` invocation, the Map pattern does not |
| Assuming a failed `produce` leaves the key permanently broken | It doesn't - the in-flight entry is cleared in a `finally`, so the next `getOrSet` call retries `produce` from scratch |
| Passing `ttlMs: 0` expecting "never cache" | `0` is a valid TTL (expires almost immediately); pass `undefined` for "never expires", or just don't cache the value if you don't want it cached at all |
| Forgetting `close()` at shutdown/test teardown | Not strictly required for the in-memory adapter's own correctness, but call it anyway - `redisCache`'s `close()` needs it for a real connection teardown |
| Expecting `redisCache`'s `getOrSet` to coalesce a stampede across multiple processes/Workers isolates | It only coalesces within one process, same as `memoryCache` - a cross-process guarantee needs a distributed lock, which this adapter does not build |

## Don't hand-roll this

Don't write a bespoke `Map<string, { value, expiresAt }>` cache with manual expiry checks, don't write your own "in-flight promise" deduplication for a cache-stampede guard, and don't hand-roll a Bun-vs-Upstash Redis transport split - `@anbase/cache` already does all of it, tested for the exact concurrent-call-collapsing behavior.
