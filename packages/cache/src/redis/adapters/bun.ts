import type { RedisTransportPort } from "../redis-transport-port";

/**
 * Bun's native redis:// TCP client. Auto-connects lazily on first command
 * (verified: bun-types' own redis.mdx - "The Redis client automatically
 * handles connections in the background") - no explicit connect() call
 * needed before issuing commands.
 */
export function createBunRedisTransport(url: string): RedisTransportPort {
  // The global, not `import ... from "bun"`: a static import of the "bun"
  // module makes the whole package unloadable on Node and Workers, including
  // the Upstash adapter that exists for Workers.
  const client = new Bun.RedisClient(url);

  return {
    get: (key) => client.get(key),
    set: async (key, value, options) => {
      if (options?.pxMs !== undefined) {
        await client.set(key, value, "PX", options.pxMs);
        return;
      }
      await client.set(key, value);
    },
    del: async (key) => {
      await client.del(key);
    },
    exists: (key) => client.exists(key),
    close: () => client.close(),
  };
}
