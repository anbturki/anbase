# @anbase/cache

A cache port: get/set/has/delete plus stampede-safe getOrSet, with in-memory
and Redis adapters.

Part of [anbase](../../README.md). Zero business logic: see the boundary check
at `tools/boundary/`.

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

`getOrSet` collapses concurrent calls for the same key into a single call to
`produce`, so a cold cache under concurrent load never triggers more than one
underlying fetch per key.

## `redisCache` - Redis-backed adapter

Same `CachePort` shape as `memoryCache`, backed by Redis instead of an
in-process `Map`. Values are JSON-serialized at the Redis boundary.

```ts
import { redisCache } from "@anbase/cache";

// Bun/Docker: Bun's native redis:// TCP client
const cache = redisCache({ provider: "bun", url: process.env.REDIS_URL! });

// Cloudflare Workers: no raw TCP, so Upstash's REST client instead
const cache = redisCache({
  provider: "upstash",
  url: process.env.UPSTASH_REDIS_REST_URL!,
  token: process.env.UPSTASH_REDIS_REST_TOKEN!,
});
```

The provider is picked by which config shape you pass, never auto-detected
from the environment, so a deployment is always explicit about which
transport it runs.

Two behaviors deliberately diverge from `memoryCache`:

- **`close()` never wipes stored keys.** `memoryCache.close()` clears its own
  privately-owned `Map`, which is safe since nothing else touches it. Redis's
  keyspace is shared infrastructure, so `redisCache`'s `close()` only tears
  down the client connection (a no-op for the Upstash REST transport, which
  holds no persistent connection to begin with).
- **`getOrSet`'s stampede guard is per-process only**, same as
  `memoryCache`'s. Concurrent calls for the same key within one process
  still collapse into a single `produce` call; concurrent calls from
  *different* processes each racing a cold key do not - that would need a
  distributed lock (e.g. Redis `SET NX`), which this adapter does not build.
