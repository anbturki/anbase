import type { AnyElysia } from "elysia";

/**
 * Wraps `.fetch` for every Next.js Route Handler verb - works unchanged
 * regardless of which `ElysiaRuntime` the app was built with, since Next.js
 * itself may later run on a Bun server or on Cloudflare Workers; the caller
 * already picked the matching runtime when constructing `app`.
 */
export function toNextRouteHandlers(app: AnyElysia) {
  const handler = app.fetch;
  return {
    GET: handler,
    HEAD: handler,
    POST: handler,
    PUT: handler,
    PATCH: handler,
    DELETE: handler,
    OPTIONS: handler,
  };
}
