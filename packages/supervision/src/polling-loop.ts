import type { Clock, StopSignal } from "./ports";

const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/**
 * Races the tick sleep against `signal.onStop()` so a `stop()` fired mid-sleep
 * resolves immediately instead of waiting out the rest of `tickMs` - the
 * difference between shutdown latency staying under a SIGTERM grace period or
 * not.
 */
function interruptibleSleep(
  ms: number,
  signal: StopSignal,
  clock: Clock,
): Promise<void> {
  if (signal.stopped) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    void clock.sleep(ms).then(finish);
    signal.onStop(finish);
  });
}

export async function runPollingLoop(
  fn: () => Promise<void>,
  options: {
    tickMs: number;
    signal: StopSignal;
    onError?: (error: unknown) => void;
    clock?: Clock;
  },
): Promise<void> {
  const clock = options.clock ?? realClock;
  while (!options.signal.stopped) {
    try {
      await fn();
    } catch (error) {
      options.onError?.(error);
    }
    await interruptibleSleep(options.tickMs, options.signal, clock);
  }
}
