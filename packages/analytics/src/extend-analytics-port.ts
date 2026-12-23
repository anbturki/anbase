import {
  composeExtensions,
  type ExtendedOperation,
  isUnextended,
  runExtended,
} from "@anbase/extend";
import type { AnalyticsPort, CaptureEvent } from "./analytics-port";
import {
  ANALYTICS_HOOK_POINTS,
  ANALYTICS_OPERATION,
  ANALYTICS_OVERRIDE_POINTS,
  type AnalyticsExtensions,
  type AnalyticsFlushInput,
  type AnalyticsHookContext,
  type AnalyticsHookSignatures,
  type AnalyticsOperation,
  type AnalyticsOverrideSignatures,
} from "./extension-points";

interface AnalyticsOperations {
  readonly capture: ExtendedOperation<
    AnalyticsOperation,
    CaptureEvent,
    void,
    AnalyticsHookContext
  >;
  readonly flush: ExtendedOperation<
    AnalyticsOperation,
    AnalyticsFlushInput,
    void,
    AnalyticsHookContext
  >;
}

function composedOperations(
  extensions: AnalyticsExtensions,
): AnalyticsOperations {
  const composed = composeExtensions<
    AnalyticsHookSignatures,
    AnalyticsOverrideSignatures
  >(extensions, {
    hooks: ANALYTICS_HOOK_POINTS,
    overrides: ANALYTICS_OVERRIDE_POINTS,
  });
  const onError = composed.hooks("onError");
  return {
    capture: {
      op: ANALYTICS_OPERATION.capture,
      before: composed.hooks("beforeCapture"),
      after: composed.hooks("afterCapture"),
      onError,
      overrides: composed.overrides("capture"),
    },
    flush: {
      op: ANALYTICS_OPERATION.flush,
      before: composed.hooks("beforeFlush"),
      after: composed.hooks("afterFlush"),
      onError,
      overrides: composed.overrides("flush"),
    },
  };
}

function captureCall(
  port: AnalyticsPort,
  capture: AnalyticsOperations["capture"],
): (event: CaptureEvent) => Promise<void> {
  const context: AnalyticsHookContext = { kind: port.kind };
  return (event) =>
    runExtended(capture, event, context, async (input) => {
      // capture() is typed void, but an adapter that returns a promise (an
      // async wrapper, a test double) is still waited for.
      await port.capture(input);
    });
}

/**
 * One capture through the hooks, as a promise that rejects with the error
 * `onError` saw. `extendAnalyticsPort`'s `capture` runs it without waiting.
 */
export function extendedCapture(
  port: AnalyticsPort,
  extensions: AnalyticsExtensions,
): (event: CaptureEvent) => Promise<void> {
  return captureCall(port, composedOperations(extensions).capture);
}

// The failure has already reached every onError hook; capture() never
// throws to its caller, so nothing else is left to tell.
function reportedToOnError(): void {}

/**
 * `port` with hooks, overrides and plugins around `capture` and `flush`.
 * `capture` stays synchronous and never throws: its hooks run in the
 * background, and `flush` and `shutdown` wait for every capture still in
 * them first. The other methods pass straight through. With nothing to add,
 * returns `port` itself.
 */
export function extendAnalyticsPort(
  port: AnalyticsPort,
  extensions: AnalyticsExtensions,
): AnalyticsPort {
  const operations = composedOperations(extensions);
  if (isUnextended(operations.capture) && isUnextended(operations.flush)) {
    return port;
  }
  const context: AnalyticsHookContext = { kind: port.kind };
  const runCapture = captureCall(port, operations.capture);
  const pending = new Set<Promise<void>>();

  function capture(event: CaptureEvent): void {
    // Stamped here, not when the hook chain finally calls port.capture: the
    // hooks run in the background (see the function doc), so two captures
    // can reach the adapter out of call order, and identify/captureException
    // bypass the queue entirely. A caller-time timestamp keeps event order
    // correct for anything that sorts on it, even when delivery order isn't.
    const stamped: CaptureEvent = {
      ...event,
      timestamp: event.timestamp ?? new Date(),
    };
    const call = runCapture(stamped)
      .catch(reportedToOnError)
      .finally(() => pending.delete(call));
    pending.add(call);
  }

  async function settled(): Promise<void> {
    await Promise.all(pending);
  }

  return {
    kind: port.kind,
    capture,
    identify: (input) => port.identify(input),
    captureException: (error, distinctId, properties) =>
      port.captureException(error, distinctId, properties),
    enterContext: (data) => port.enterContext(data),
    withContext: (data, fn) => port.withContext(data, fn),
    getContext: () => port.getContext(),
    flush: () =>
      runExtended(operations.flush, undefined, context, async () => {
        await settled();
        await port.flush();
      }),
    shutdown: async () => {
      await settled();
      await port.shutdown();
    },
  };
}
