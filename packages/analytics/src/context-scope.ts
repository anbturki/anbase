import { AsyncLocalStorage } from "node:async_hooks";
import type { AnalyticsContext } from "./analytics-port";

/**
 * A callback-scoped analytics context built on `AsyncLocalStorage.run()`,
 * which every runtime this package serves implements, unlike `enterWith()`
 * (Cloudflare Workers omits it).
 */
export type ContextScope = {
  run<T>(data: AnalyticsContext, fn: () => T): T;
  current(): AnalyticsContext | undefined;
};

/** A nested scope inherits what it does not set, as posthog-node's own does. */
function merge(
  outer: AnalyticsContext | undefined,
  inner: AnalyticsContext,
): AnalyticsContext {
  return {
    distinctId: inner.distinctId ?? outer?.distinctId,
    sessionId: inner.sessionId ?? outer?.sessionId,
    properties: { ...outer?.properties, ...inner.properties },
  };
}

export function createContextScope(): ContextScope {
  const storage = new AsyncLocalStorage<AnalyticsContext>();
  return {
    run(data, fn) {
      return storage.run(merge(storage.getStore(), data), fn);
    },
    current() {
      return storage.getStore();
    },
  };
}
