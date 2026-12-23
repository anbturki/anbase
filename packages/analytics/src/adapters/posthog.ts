import { PostHog } from "posthog-node";
import type {
  AnalyticsContext,
  AnalyticsPort,
  CaptureEvent,
  IdentifyInput,
} from "../analytics-port";
import { createContextScope } from "../context-scope";

export const POSTHOG_ANALYTICS_DEFAULTS = {
  host: "https://us.i.posthog.com",
} as const;

/** The event property posthog-node itself fills from a context's sessionId. */
const SESSION_ID_PROPERTY = "$session_id";

export type EnvironmentProperty = {
  /** Property name a captured event/identify carries the stamp under - not
   * every consumer calls its environment field "environment". */
  name: string;
  value: string;
};

export type PosthogAnalyticsConfig = {
  apiKey: string;
  host?: string;
  flushAt?: number;
  flushInterval?: number;
  requestTimeout?: number;
  fetchRetryCount?: number;
  fetchRetryDelay?: number;
  /**
   * Off unless set. Enabling this alongside this package's Elysia
   * `analyticsCapturePlugin`/an app's own `captureException` calls risks
   * double-reporting the same exception through two independent paths.
   */
  enableExceptionAutocapture?: boolean;
  environmentProperty: EnvironmentProperty;
};

/**
 * The subset of posthog-node's `PostHog` this adapter actually calls,
 * typed against this package's own port types rather than posthog-node's -
 * a real `PostHog` instance satisfies this structurally, and a test can
 * satisfy it with a plain object, without either depending on the other's
 * exact vendor shape.
 */
export type PosthogClientLike = {
  capture(event: CaptureEvent): void;
  identify(input: IdentifyInput): void;
  captureException(
    error: unknown,
    distinctId?: string,
    properties?: Record<string, unknown>,
  ): void;
  enterContext(data: AnalyticsContext): void;
  getContext(): AnalyticsContext | undefined;
  flush(): Promise<void>;
  _shutdown(): Promise<void>;
};

export function posthogAnalytics(
  config: PosthogAnalyticsConfig,
): AnalyticsPort {
  const client = new PostHog(config.apiKey, {
    host: config.host ?? POSTHOG_ANALYTICS_DEFAULTS.host,
    flushAt: config.flushAt,
    flushInterval: config.flushInterval,
    requestTimeout: config.requestTimeout,
    fetchRetryCount: config.fetchRetryCount,
    fetchRetryDelay: config.fetchRetryDelay,
    enableExceptionAutocapture: config.enableExceptionAutocapture,
  });
  return posthogAnalyticsWithClient(client, config.environmentProperty);
}

/**
 * Takes an already-built client rather than a config, so a test can inject a
 * fake implementing `PosthogClientLike` instead of a live PostHog connection -
 * mirrors `redisCacheWithTransport` in `@anbase/cache`.
 */
export function posthogAnalyticsWithClient(
  client: PosthogClientLike,
  environmentProperty: EnvironmentProperty,
): AnalyticsPort {
  const scope = createContextScope();

  function withEnvironment(
    properties?: Record<string, unknown>,
  ): Record<string, unknown> {
    return {
      ...properties,
      [environmentProperty.name]: environmentProperty.value,
    };
  }

  /**
   * posthog-node's edge build (what the `workerd` export condition resolves
   * to) keeps no context at all, so `withContext` data is applied to each
   * call here rather than left for the client to read back.
   */
  function withScope(
    properties?: Record<string, unknown>,
  ): Record<string, unknown> | undefined {
    const context = scope.current();
    if (context === undefined) return properties;
    return {
      ...context.properties,
      [SESSION_ID_PROPERTY]: context.sessionId,
      ...properties,
    };
  }

  function scopedDistinctId(distinctId?: string): string | undefined {
    return distinctId ?? scope.current()?.distinctId;
  }

  return {
    kind: "posthog",
    capture(event) {
      client.capture({
        ...event,
        distinctId: scopedDistinctId(event.distinctId),
        properties: withEnvironment(withScope(event.properties)),
      });
    },
    identify(input) {
      client.identify({
        ...input,
        properties: withEnvironment(input.properties),
      });
    },
    captureException(error, distinctId, properties) {
      client.captureException(
        error,
        scopedDistinctId(distinctId),
        withEnvironment(withScope(properties)),
      );
    },
    enterContext(data) {
      client.enterContext(data);
    },
    withContext(data, fn) {
      return scope.run(data, fn);
    },
    getContext() {
      return scope.current() ?? client.getContext();
    },
    async flush() {
      await client.flush();
    },
    async shutdown() {
      await client._shutdown();
    },
  };
}
