import type { Clock } from "./ports";

export const FAULT_OUTCOMES = ["degrade", "fatal"] as const;
export type FaultOutcome = (typeof FAULT_OUTCOMES)[number];

export interface FaultBudget {
  recordFailure(): FaultOutcome;
  recordSuccess(): void;
}

/**
 * `recordSuccess` is a deliberate no-op: it neither clears the window nor
 * prunes it. A budget that wiped its failure history on one lucky success
 * would let a subsystem that fails nine times out of ten in a tight loop
 * never trip - each success would erase the failures right before it. Aging
 * failures out of the window is `recordFailure`'s job, on its own schedule;
 * a success just means this particular attempt did not add to the count.
 */
export function createFaultBudget(options: {
  maxFailures: number;
  windowMs: number;
  clock: Clock;
}): FaultBudget {
  const failureTimestamps: number[] = [];

  return {
    recordFailure(): FaultOutcome {
      const now = options.clock.now();
      const cutoff = now - options.windowMs;
      let firstLiveIndex = 0;
      while (
        firstLiveIndex < failureTimestamps.length &&
        (failureTimestamps[firstLiveIndex] as number) < cutoff
      ) {
        firstLiveIndex++;
      }
      failureTimestamps.splice(0, firstLiveIndex);
      failureTimestamps.push(now);
      return failureTimestamps.length > options.maxFailures
        ? "fatal"
        : "degrade";
    },
    recordSuccess(): void {},
  };
}
