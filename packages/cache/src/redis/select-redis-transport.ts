import { createBunRedisTransport } from "./adapters/bun";
import { createUpstashRedisTransport } from "./adapters/upstash";
import type { RedisTransportPort } from "./redis-transport-port";

export const REDIS_PROVIDERS = ["bun", "upstash"] as const;
export type RedisProvider = (typeof REDIS_PROVIDERS)[number];

export type RedisConfig =
  | { provider: "bun"; url: string }
  | { provider: "upstash"; url: string; token: string };

/**
 * Bun/Docker deployments keep a redis:// TCP connection; Cloudflare Workers
 * (no raw TCP) use Upstash's REST client instead. Selected by which config
 * shape the caller passes - never a runtime environment check - so each
 * deployment is explicit about which transport it runs.
 */
export function createRedisTransport(config: RedisConfig): RedisTransportPort {
  switch (config.provider) {
    case "bun":
      return createBunRedisTransport(config.url);
    case "upstash":
      return createUpstashRedisTransport(config.url, config.token);
  }
}
