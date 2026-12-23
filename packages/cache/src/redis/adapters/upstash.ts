import { Redis } from "@upstash/redis/cloudflare";
import type { RedisTransportPort } from "../redis-transport-port";

/**
 * Upstash's REST client (fetch, not a TCP socket) - the only Redis shape
 * reachable from Cloudflare Workers, which cannot hold a raw TCP
 * connection. automaticDeserialization is off so get/set stay plain
 * strings, matching the Bun transport's semantics exactly rather than each
 * backend parsing JSON differently underneath redisCache's own
 * JSON.stringify/parse boundary.
 */
export function createUpstashRedisTransport(
  url: string,
  token: string,
): RedisTransportPort {
  const client = new Redis({ url, token, automaticDeserialization: false });

  return {
    get: (key) => client.get<string>(key),
    set: async (key, value, options) => {
      await client.set<string>(
        key,
        value,
        options?.pxMs !== undefined ? { px: options.pxMs } : undefined,
      );
    },
    del: async (key) => {
      await client.del(key);
    },
    exists: async (key) => Boolean(await client.exists(key)),
    // REST-based, no persistent connection to tear down.
    close: () => {},
  };
}
