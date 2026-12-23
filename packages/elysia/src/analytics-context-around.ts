import type { AnalyticsPort } from "@anbase/analytics";
import type { AnalyticsContextPluginOptions } from "./analytics-context-plugin";
import type { WorkerAround } from "./worker-scope";

export type AnalyticsContextAroundOptions = AnalyticsContextPluginOptions;

/**
 * The Cloudflare Workers counterpart of `analyticsContextPlugin`: wraps the
 * whole request in `port.withContext`, because Workers does not implement
 * the `AsyncLocalStorage.enterWith()` the plugin's `enterContext` relies on.
 * Pass it as (or compose it into) `createCloudflareWorkerApp`'s `around`.
 */
export function analyticsContextAround(
  port: AnalyticsPort,
  options: AnalyticsContextAroundOptions,
): WorkerAround {
  return (next, request) =>
    port.withContext(options.resolveContext(request), next);
}
