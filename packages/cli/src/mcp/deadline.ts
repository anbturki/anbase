const MS_PER_SECOND = 1000;

/** How a call that did not finish ended. */
export const CALL_STOPS = ["cancelled", "timedOut"] as const;
export type CallStop = (typeof CALL_STOPS)[number];
export const CALL_STOP = {
  cancelled: "cancelled",
  timedOut: "timedOut",
} as const satisfies Record<CallStop, CallStop>;

export type Deadlined<T> =
  | { done: true; value: T }
  | { done: false; stop: CallStop };

/**
 * Runs `work` with a signal that aborts when the client cancels or
 * `maxSeconds` pass. The caller gets an answer at that moment even if `work`
 * is still finishing (its commands are killed through the signal); `work`
 * keeps whatever it holds, the call lock included, until it settles.
 *
 * One AbortController, not `AbortSignal.timeout`/`any`: under a DOM shim
 * (happy-dom in tests) those return a class `Bun.spawn` refuses.
 */
export async function withDeadline<T>(
  clientSignal: AbortSignal,
  maxSeconds: number,
  work: (signal: AbortSignal) => Promise<T>,
): Promise<Deadlined<T>> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, maxSeconds * MS_PER_SECOND);
  clientSignal.addEventListener("abort", abort, { once: true });
  if (clientSignal.aborted) abort();
  const stopped = new Promise<Deadlined<T>>((resolve) => {
    const settle = () => {
      const stop = clientSignal.aborted
        ? CALL_STOP.cancelled
        : CALL_STOP.timedOut;
      resolve({ done: false, stop });
    };
    if (controller.signal.aborted) settle();
    controller.signal.addEventListener("abort", settle, { once: true });
  });
  const finished = work(controller.signal).then(
    (value): Deadlined<T> => ({ done: true, value }),
  );
  try {
    return await Promise.race([finished, stopped]);
  } finally {
    clearTimeout(timer);
    clientSignal.removeEventListener("abort", abort);
  }
}
