import type { AnalyticsContext, AnalyticsPort } from "@anbase/analytics";
import { Elysia } from "elysia";
import { responseStatus } from "./response-status";
import { seedOf } from "./seed";

export type AnalyticsCaptureInput = {
  method: string;
  path: string;
  status: unknown;
  context: AnalyticsContext | undefined;
};

export type AnalyticsCapturePluginOptions = {
  /** Paths never captured - health checks, readiness probes. */
  skipPaths?: readonly string[];
  /**
   * Decide whether this response is worth capturing. Defaults to requiring
   * a `distinctId` in the request's analytics context - an anonymous,
   * unauthenticated caller isn't worth capturing under a throwaway id.
   */
  shouldCapture?: (input: AnalyticsCaptureInput) => boolean;
  /** Defaults to `"api_request"`. */
  eventName?: string;
  /** Defaults to `{ method, path, status }`. */
  properties?: (input: AnalyticsCaptureInput) => Record<string, unknown>;
};

const DEFAULT_EVENT_NAME = "api_request";

function defaultShouldCapture(input: AnalyticsCaptureInput): boolean {
  return Boolean(input.context?.distinctId);
}

function defaultProperties(
  input: AnalyticsCaptureInput,
): Record<string, unknown> {
  return { method: input.method, path: input.path, status: input.status };
}

/**
 * Two instances built from the same `port` but a different `skipPaths`,
 * `shouldCapture`, `eventName` or `properties` must not collapse into one -
 * see `accessLogPlugin`'s identical seed-fold reasoning. `skipPaths` and
 * `eventName` fold in by value, `shouldCapture`/`properties` by function
 * identity via `seedOf`, matching `errorPlugin`'s `resolve`.
 */
function buildSeed(
  port: AnalyticsPort,
  options: AnalyticsCapturePluginOptions,
): string {
  const parts = [seedOf(port)];
  if (options.skipPaths?.length) parts.push(JSON.stringify(options.skipPaths));
  if (options.eventName) parts.push(options.eventName);
  if (options.shouldCapture) parts.push(seedOf(options.shouldCapture));
  if (options.properties) parts.push(seedOf(options.properties));
  return parts.join(":");
}

export function analyticsCapturePlugin(
  port: AnalyticsPort,
  options: AnalyticsCapturePluginOptions = {},
) {
  const skipPaths = new Set(options.skipPaths ?? []);
  const shouldCapture = options.shouldCapture ?? defaultShouldCapture;
  const eventName = options.eventName ?? DEFAULT_EVENT_NAME;
  const properties = options.properties ?? defaultProperties;
  const seed = buildSeed(port, options);

  return new Elysia({ name: "anbase-analytics-capture", seed }).onAfterResponse(
    { as: "global" },
    ({ request, set, responseValue }) => {
      const path = new URL(request.url).pathname;
      if (skipPaths.has(path)) return;

      const input: AnalyticsCaptureInput = {
        method: request.method,
        path,
        status: responseStatus(set, responseValue),
        context: port.getContext(),
      };
      if (!shouldCapture(input)) return;

      port.capture({
        event: eventName,
        distinctId: input.context?.distinctId,
        properties: properties(input),
      });
    },
  );
}
