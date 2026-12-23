export const STEP_BACKOFFS = ["constant", "linear", "exponential"] as const;

export type StepBackoff = (typeof STEP_BACKOFFS)[number];

export interface StepRetryOptions {
  /** Retries after the first attempt: `2` runs the step at most three times. */
  readonly limit: number;
  /** The wait before the first retry; `backoff` grows it for later ones. */
  readonly delayMs: number;
  readonly backoff?: StepBackoff;
  /** Omitted: uncapped. Caps the computed delay so `exponential`/`linear` backoff cannot grow without limit. */
  readonly maxDelayMs?: number;
}

export interface StepOptions {
  /** Omitted: the executor's own default retry policy applies. */
  readonly retries?: StepRetryOptions;
  /** Per attempt: an attempt still running after this fails and may be retried. */
  readonly timeoutMs?: number;
}

export const DEFAULT_STEP_BACKOFF: StepBackoff = "exponential";

// Cloudflare Workflows allows at most 10,000 retries per step
// (developers.cloudflare.com/workflows/build/sleeping-and-retrying/).
export const MAX_STEP_RETRIES = 10_000;

// setTimeout runs a longer delay after 1 ms instead (nodejs.org/api/timers.html;
// Bun does the same, with a TimeoutOverflowWarning).
export const MAX_TIMER_DELAY_MS = 2 ** 31 - 1;

/** `maxDelayMs`'s "no cap" value: `Math.min` with this is a no-op. */
export const UNCAPPED_DELAY_MS = Number.POSITIVE_INFINITY;

export type ResolvedStepRetry = Required<StepRetryOptions>;

function assertWholeNumber(
  name: string,
  value: number,
  min: number,
  max = Number.MAX_SAFE_INTEGER,
): void {
  if (Number.isInteger(value) && value >= min && value <= max) return;
  throw new RangeError(
    `step options: ${name} must be a whole number from ${min} to ${max}, got ${value}.`,
  );
}

function assertBackoff(backoff: string): void {
  if (STEP_BACKOFFS.some((known) => known === backoff)) return;
  throw new RangeError(
    `step options: retries.backoff must be one of ${STEP_BACKOFFS.join(", ")}, got ${backoff}.`,
  );
}

export function resolveStepRetry(retries: StepRetryOptions): ResolvedStepRetry {
  assertWholeNumber("retries.limit", retries.limit, 0, MAX_STEP_RETRIES);
  assertWholeNumber("retries.delayMs", retries.delayMs, 0);
  if (retries.maxDelayMs !== undefined) {
    assertWholeNumber("retries.maxDelayMs", retries.maxDelayMs, 1);
  }
  const backoff = retries.backoff ?? DEFAULT_STEP_BACKOFF;
  assertBackoff(backoff);
  return {
    limit: retries.limit,
    delayMs: retries.delayMs,
    backoff,
    maxDelayMs: retries.maxDelayMs ?? UNCAPPED_DELAY_MS,
  };
}

export function assertStepOptions(options: StepOptions): void {
  if (options.retries) resolveStepRetry(options.retries);
  if (options.timeoutMs !== undefined) {
    assertWholeNumber("timeoutMs", options.timeoutMs, 1);
  }
}

function mergeRetries(
  defaults: StepRetryOptions | undefined,
  step: StepRetryOptions | undefined,
): StepRetryOptions | undefined {
  if (!defaults) return step;
  if (!step) return defaults;
  return {
    limit: step.limit,
    delayMs: step.delayMs,
    backoff: step.backoff ?? defaults.backoff,
    maxDelayMs: step.maxDelayMs ?? defaults.maxDelayMs,
  };
}

/** An executor's default step options under one step's own: the step's value wins, key by key. */
export function mergeStepOptions(
  defaults: StepOptions,
  step: StepOptions,
): StepOptions {
  return {
    retries: mergeRetries(defaults.retries, step.retries),
    timeoutMs: step.timeoutMs ?? defaults.timeoutMs,
  };
}

/** The backoff delay for retry `retry` (1 for the first retry), capped at the policy's `maxDelayMs`. */
export function backoffDelayMs(
  policy: ResolvedStepRetry,
  retry: number,
): number {
  return Math.min(uncappedDelayMs(policy, retry), policy.maxDelayMs);
}

/** `backoffDelayMs`, further capped at what `setTimeout` honours - for adapters that schedule their own timer. */
export function retryDelayMs(policy: ResolvedStepRetry, retry: number): number {
  return Math.min(backoffDelayMs(policy, retry), MAX_TIMER_DELAY_MS);
}

function uncappedDelayMs(policy: ResolvedStepRetry, retry: number): number {
  // A zero delay stays zero under every backoff shape; carved out so
  // exponential's `2 ** (retry - 1)` overflowing to Infinity at a high
  // retry count cannot turn this into `0 * Infinity` (NaN).
  if (policy.delayMs === 0) return 0;
  switch (policy.backoff) {
    case "constant":
      return policy.delayMs;
    case "linear":
      return policy.delayMs * retry;
    case "exponential":
      return policy.delayMs * 2 ** (retry - 1);
  }
}
