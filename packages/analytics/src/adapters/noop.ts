import type { AnalyticsPort } from "../analytics-port";

/**
 * The default when unconfigured. Turns "analytics never fails a request"
 * from a sentence in a scaffold into something the type system enforces -
 * a caller has an AnalyticsPort either way, never a client that might be
 * null.
 */
export function noopAnalytics(): AnalyticsPort {
  return {
    kind: "noop",
    capture() {},
    identify() {},
    captureException() {},
    enterContext() {},
    withContext(_data, fn) {
      return fn();
    },
    getContext() {
      return undefined;
    },
    async flush() {},
    async shutdown() {},
  };
}
