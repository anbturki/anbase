import type { DurableStep } from "../durable-executor-port";
import { NonRetryableStepError, runAttempt } from "../step-errors";
import {
  assertStepOptions,
  mergeStepOptions,
  type ResolvedStepRetry,
  resolveStepRetry,
  retryDelayMs,
  type StepOptions,
  UNCAPPED_DELAY_MS,
} from "../step-options";
import {
  assertWaitForEventOptions,
  type WaitForEventOptions,
} from "../wait-for-event";
import type { InProcessEventBus } from "./in-process-events";

/** The run a step belongs to, and the bus its waits and events go through. */
export interface InProcessRun {
  readonly runId: string;
  readonly events: InProcessEventBus;
}

const NO_RETRIES: ResolvedStepRetry = {
  limit: 0,
  delayMs: 0,
  backoff: "constant",
  maxDelayMs: UNCAPPED_DELAY_MS,
};

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function canRetry(
  error: unknown,
  retry: number,
  policy: ResolvedStepRetry,
): boolean {
  if (error instanceof NonRetryableStepError) return false;
  return retry <= policy.limit;
}

/**
 * The memo is per invocation, so a step is recorded only for the pass that ran
 * it. There is no journal: a process restart mid-job loses everything the job
 * had recorded, which is why a job body that must survive a restart persists
 * its own progress rather than relying on `sleep`.
 */
export class InProcessStep implements DurableStep {
  private readonly recorded = new Map<string, unknown>();
  private readonly waits = new Map<string, Promise<object | null>>();

  constructor(
    private readonly defaults: StepOptions,
    private readonly jobRun: InProcessRun,
  ) {}

  async run<T>(
    id: string,
    fn: () => Promise<T> | T,
    options: StepOptions = {},
  ): Promise<T> {
    // The port's contract: a repeated id returns its first result, typed by
    // this call's T with no static proof the two calls agree.
    if (this.recorded.has(id)) return this.recorded.get(id) as T;
    const merged = mergeStepOptions(this.defaults, options);
    assertStepOptions(merged);
    const value = await this.attempt(id, fn, merged);
    this.recorded.set(id, value);
    return value;
  }

  sleep(_id: string, ms: number): Promise<void> {
    return wait(ms);
  }

  // A repeated id returns the first wait, even while it is pending.
  waitForEvent<T extends object>(
    id: string,
    options: WaitForEventOptions,
  ): Promise<T | null> {
    if (!this.waits.has(id)) {
      assertWaitForEventOptions(options);
      const { runId, events } = this.jobRun;
      this.waits.set(id, events.wait(runId, options.event, options.timeoutMs));
    }
    // The caller types the payload; nothing proves it matches what was sent.
    return this.waits.get(id) as Promise<T | null>;
  }

  private async attempt<T>(
    id: string,
    fn: () => Promise<T> | T,
    options: StepOptions,
  ): Promise<T> {
    const policy = options.retries
      ? resolveStepRetry(options.retries)
      : NO_RETRIES;
    let retry = 0;
    for (;;) {
      try {
        return await runAttempt(id, fn, options.timeoutMs);
      } catch (error) {
        retry += 1;
        if (!canRetry(error, retry, policy)) throw error;
        await wait(retryDelayMs(policy, retry));
      }
    }
  }
}
