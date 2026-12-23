import {
  type Logger,
  REQUEST_ID_HEADER,
  resolveRequestId,
} from "@anbase/logger";
import { Elysia } from "elysia";
import { contextOf, trackRequest } from "./request-context";
import { responseStatus } from "./response-status";
import { seedOf } from "./seed";

export type AccessLogOptions = {
  /** Paths never logged - health checks, readiness probes. */
  skipPaths?: readonly string[];
  /**
   * Classify a request as a scanner probe. A matching request is logged at
   * `warn` with `type: "scanner"` instead of the usual `info` line - one
   * line, not two, unlike mounting a second, probe-only plugin beside this
   * one. Defaults to never matching, so an existing consumer sees no change.
   * Pass `isProbePath` for the curated default list, or wrap it to extend
   * with a framework-specific path.
   */
  isProbe?: (path: string) => boolean;
  /** Overrides the fallback id generator used when a request carries no adoptable id. */
  generate?: () => string;
};

function buildSeed(logger: Logger, options: AccessLogOptions): string {
  const parts = [seedOf(logger)];
  if (options.skipPaths?.length) parts.push(JSON.stringify(options.skipPaths));
  if (options.isProbe) parts.push(seedOf(options.isProbe));
  if (options.generate) parts.push(seedOf(options.generate));
  return parts.join(":");
}

/**
 * One line per response: method, path, status, duration - never headers,
 * query strings or bodies, any of which can carry a credential. Tracks on
 * `onRequest` and reads on `onAfterResponse`, both of which run for a route
 * that matches no handler; `derive` would not.
 *
 * Two instances built from the same `logger` but a different `skipPaths` or
 * `isProbe` must not collapse into one - Elysia dedupes plugins by `name` +
 * `seed`, so both fold into the seed alongside the logger. `skipPaths` is
 * keyed by its *value* (`JSON.stringify`), since two calls that list the same
 * paths describe the same plugin even from separately-built arrays;
 * `isProbe` is keyed by function identity via `seedOf`, matching how
 * `errorPlugin` seeds its own `resolve` callback.
 */
export function accessLogPlugin(
  logger: Logger,
  options: AccessLogOptions = {},
) {
  const skipPaths = new Set(options.skipPaths ?? []);
  const seed = buildSeed(logger, options);

  return new Elysia({ name: "anbase-access-log", seed })
    .onRequest(({ request }) => {
      trackRequest(
        request,
        resolveRequestId(request.headers.get(REQUEST_ID_HEADER), options),
      );
    })
    .onAfterResponse({ as: "global" }, ({ request, set, responseValue }) => {
      const path = new URL(request.url).pathname;
      if (skipPaths.has(path)) return;

      const context = contextOf(request);
      const fields = {
        requestId: context?.requestId,
        method: request.method,
        path,
        status: responseStatus(set, responseValue),
        durationMs: context
          ? Math.round(performance.now() - context.startedAt)
          : undefined,
      };

      if (options.isProbe?.(path)) {
        logger.warn({ ...fields, type: "scanner" }, "request served");
        return;
      }
      logger.info(fields, "request served");
    });
}
