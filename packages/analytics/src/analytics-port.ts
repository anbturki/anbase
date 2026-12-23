export const ANALYTICS_PROVIDERS = ["posthog"] as const;
export type AnalyticsProvider = (typeof ANALYTICS_PROVIDERS)[number];

export type CaptureEvent = {
  event: string;
  distinctId?: string;
  properties?: Record<string, unknown>;
  groups?: Record<string, string | number>;
  timestamp?: Date;
  uuid?: string;
};

export type IdentifyInput = {
  distinctId: string;
  properties?: Record<string, unknown>;
};

/**
 * Request-scoped identity: distinctId/sessionId entered once per request so
 * capture()/captureException() calls made anywhere during that request don't
 * each have to re-derive it. Independent of any vendor's own context type -
 * see the adapter for the translation - so a caller never has to know a
 * provider's shape to read or write it.
 */
export type AnalyticsContext = {
  distinctId?: string;
  sessionId?: string;
  properties?: Record<string, unknown>;
};

export interface AnalyticsPort {
  readonly kind: AnalyticsProvider | "noop";
  capture(event: CaptureEvent): void;
  identify(input: IdentifyInput): void;
  captureException(
    error: unknown,
    distinctId?: string,
    properties?: Record<string, unknown>,
  ): void;
  /**
   * Sets the context for the rest of the current async execution through
   * `AsyncLocalStorage.enterWith()`. Bun and Node only: Cloudflare Workers
   * does not implement `enterWith()`, so use `withContext` there.
   */
  enterContext(data: AnalyticsContext): void;
  /**
   * Runs `fn` with `data` as the context, scoped by `AsyncLocalStorage.run()`
   * and inheriting any fields an enclosing `withContext` set. Works on every
   * runtime, Cloudflare Workers included.
   */
  withContext<T>(data: AnalyticsContext, fn: () => T): T;
  getContext(): AnalyticsContext | undefined;
  /**
   * Sends every queued event, waiting for captures already in progress, and
   * keeps the client usable. Rejects when delivery fails. For a request
   * whose runtime may stop once the response is sent (a Cloudflare Worker, a
   * serverless function); `shutdown` is for process exit.
   */
  flush(): Promise<void>;
  shutdown(): Promise<void>;
}
