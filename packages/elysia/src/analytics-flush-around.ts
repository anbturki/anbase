import type { AnalyticsPort } from "@anbase/analytics";
import { currentWorkerContext, type WorkerAround } from "./worker-scope";

export type AnalyticsFlushAroundOptions = {
  /**
   * Receives a failed flush (the provider unreachable, say). Defaults to
   * dropping it, as posthog-node does with its own `waitUntil` flush: the
   * response is already sent, and the events are lost either way.
   */
  onFlushError?: (error: unknown) => void;
  /**
   * Keeps the runtime alive until the flush settles. Defaults to the Worker
   * request's `ctx.waitUntil`, or nothing (the flush runs in the background)
   * outside one. Pass Vercel's `waitUntil` or Next.js's `after` elsewhere.
   */
  waitUntil?: (promise: Promise<void>) => void;
  /** Resolves once the request's capture hooks have started. */
  afterResponse?: () => Promise<void>;
};

function ignoreFlushError(): void {}

function workerWaitUntil(promise: Promise<void>): void {
  currentWorkerContext()?.waitUntil(promise);
}

// Elysia schedules onAfterResponse hooks with setImmediate (or a microtask)
// before app.handle resolves, so one timer turn later they have captured.
function afterPendingImmediates(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function reportSafely(
  onFlushError: (error: unknown) => void,
): (error: unknown) => void {
  return (error) => {
    try {
      onFlushError(error);
    } catch {}
  };
}

/**
 * Keeps a Cloudflare Worker alive until the request's analytics events are
 * sent: after the app answers (or throws), it flushes `port` inside
 * `waitUntil`. The promise handed to `waitUntil` always fulfils.
 */
export function analyticsFlushAround(
  port: AnalyticsPort,
  options: AnalyticsFlushAroundOptions = {},
): WorkerAround {
  const onFlushError = reportSafely(options.onFlushError ?? ignoreFlushError);
  const waitUntil = options.waitUntil ?? workerWaitUntil;
  const afterResponse = options.afterResponse ?? afterPendingImmediates;
  return async (next) => {
    try {
      return await next();
    } finally {
      const flushed = Promise.resolve()
        .then(afterResponse)
        .then(() => port.flush())
        .catch(onFlushError);
      waitUntil(flushed);
    }
  };
}
