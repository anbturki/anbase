import type { Ctx } from "@anbase/scaffold";
import type { BuiltInModule } from "../../module-ids";
import { anbaseSpec } from "../../versions";
import { externalSpecs, modulePackages } from "../external-packages";
import { BACKEND_DIR, COMPOSE_DATA_DIR } from "../paths";
import {
  CONTAINER_PORTS,
  localUrl,
  projectPorts,
  publishedPort,
} from "../ports";

const MODULE_VERSION = "0.1.0";

export const CACHE_EXTERNAL_PACKAGES = modulePackages(["zod"]);

const CACHE_PATH = `${BACKEND_DIR}/src/lib/cache.ts`;

const REDIS_SCHEME = "redis";

function localRedisUrl(ctx: Ctx): string {
  return localUrl(ctx, projectPorts(ctx).redis, REDIS_SCHEME);
}

function redisService(ctx: Ctx) {
  return {
    image: "redis:8-alpine",
    restart: "unless-stopped",
    ports: [publishedPort(ctx, projectPorts(ctx).redis, CONTAINER_PORTS.redis)],
    // appendonly keeps writes across a container restart, which a dev session
    // notices immediately and a cache otherwise wouldn't.
    command: ["redis-server", "--appendonly", "yes"],
    volumes: [`./${COMPOSE_DATA_DIR}/redis:/data`],
    healthcheck: {
      test: ["CMD", "redis-cli", "ping"],
      interval: "5s",
      timeout: "3s",
      retries: 5,
    },
  };
}

const BACKEND_CACHE_WIRING = {
  environment: {
    REDIS_URL: `${REDIS_SCHEME}://redis:${CONTAINER_PORTS.redis}`,
  },
  depends_on: {
    redis: { condition: "service_healthy" },
  },
};

async function wireCompose(ctx: Ctx): Promise<void> {
  await ctx.addComposeService("redis", redisService(ctx));
  await ctx.patchComposeService("backend", BACKEND_CACHE_WIRING);
}

async function unwireCompose(ctx: Ctx): Promise<void> {
  await ctx.removeComposeService("redis");
  await ctx.unpatchComposeService("backend", BACKEND_CACHE_WIRING);
}

function cacheClient(redisUrl: string): string {
  return `import { redisCache } from "@anbase/cache";
import { loadEnv } from "@anbase/env";
import { z } from "zod";

const env = loadEnv(
  z.object({
    REDIS_URL: z.string().default("${redisUrl}"),
  }),
);

// provider: "bun" is a raw TCP connection. A Cloudflare Workers deployment
// cannot hold one - switch to { provider: "upstash", url, token } there.
export const cache = redisCache({ provider: "bun", url: env.REDIS_URL });
`;
}

const cacheModule: BuiltInModule = {
  id: "cache",
  name: "Cache on @anbase/cache",
  description:
    "Redis-backed cache in apps/backend over @anbase/cache's stampede-safe getOrSet, plus a redis compose service. REDIS_URL is read by this module's own composition root rather than the shared config package, so removing the module takes the whole seam with it.",
  category: "cache",
  version: MODULE_VERSION,
  requires: ["base", "anbase", "shared", "backend"],
  observes: ["compose"],
  defaultEnabled: false,

  async apply(ctx: Ctx) {
    await ctx.bunAdd(BACKEND_DIR, [
      anbaseSpec("@anbase/cache"),
      anbaseSpec("@anbase/env"),
      ...(await externalSpecs(ctx, BACKEND_DIR, CACHE_EXTERNAL_PACKAGES)),
    ]);

    if (!(await ctx.exists(CACHE_PATH))) {
      await ctx.write(CACHE_PATH, cacheClient(localRedisUrl(ctx)));
    }

    await ctx.addEnv({
      REDIS_URL: {
        description: "Redis connection URL",
        value: localRedisUrl(ctx),
      },
    });
  },

  async revert(ctx: Ctx) {
    await ctx.bunRemove(BACKEND_DIR, ["@anbase/cache"]);
    await ctx.deleteFile(CACHE_PATH);
    await ctx.removeEnv(["REDIS_URL"]);
    await unwireCompose(ctx);
  },

  async onSiblingApplied(ctx: Ctx) {
    await wireCompose(ctx);
  },

  async onSiblingReverted(ctx: Ctx) {
    await unwireCompose(ctx);
  },
};

export default cacheModule;
