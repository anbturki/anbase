import type { createFakeClock } from "../src/index";

/**
 * Drives a fake-clock-backed async loop to completion without real timers.
 * A supervised loop suspends at `clock.sleep(...)` before the sleep call is
 * even registered, so a single `advance()` right after starting the loop can
 * run too early and miss it. Alternating a microtask yield with a modest,
 * repeated `advance()` converges regardless of how many hops the pending
 * promise chain needs - a step small relative to a fault budget's `windowMs`
 * keeps failure timestamps from being pruned by the drive itself.
 */
export async function runUntilSettled(
  promise: Promise<unknown>,
  clock: ReturnType<typeof createFakeClock>,
  stepMs = 25,
  maxIterations = 500,
): Promise<void> {
  let settled = false;
  promise.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    },
  );
  for (let i = 0; i < maxIterations && !settled; i++) {
    await Promise.resolve();
    await clock.advance(stepMs);
  }
  await promise;
}
