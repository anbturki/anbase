import type { AnalyticsContext, AnalyticsPort } from "@anbase/analytics";
import { Elysia } from "elysia";
import { seedOf } from "./seed";

export type ResolveAnalyticsContext = (request: Request) => AnalyticsContext;

export type AnalyticsContextPluginOptions = {
  /**
   * Reads distinctId/sessionId off the request. Injected rather than a
   * fixed header name - which header, cookie or claim a consumer reads
   * identity from is that consumer's own convention, not this package's to
   * assume, the same reasoning `createSessionReader`'s `readCookieHeader`
   * and `errorPlugin`'s `resolve` already apply.
   */
  resolveContext: ResolveAnalyticsContext;
};

/**
 * Enters a request-scoped analytics context as early as possible, so a
 * `capture()`/`captureException()` call anywhere during this request -
 * including this package's own `analyticsCapturePlugin`, or arbitrary
 * application code in a route handler - picks up distinctId/sessionId
 * automatically instead of re-deriving it at every call site.
 *
 * `enterContext` is backed by `AsyncLocalStorage.enterWith()` (see
 * `@anbase/analytics`), which only stays request-scoped when the entering
 * call and every later read share one request's own async continuation -
 * proven true for Elysia's `onRequest` → handler → `onAfterResponse` chain
 * under concurrent load in this package's own test suite before this
 * plugin was written, not assumed from the vendor's docs alone.
 *
 * Bun and Node only: on Cloudflare Workers use `analyticsContextAround`.
 */
export function analyticsContextPlugin(
  port: AnalyticsPort,
  options: AnalyticsContextPluginOptions,
) {
  const seed = `${seedOf(port)}:${seedOf(options.resolveContext)}`;

  return new Elysia({ name: "anbase-analytics-context", seed }).onRequest(
    ({ request }) => {
      port.enterContext(options.resolveContext(request));
    },
  );
}
