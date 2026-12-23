import { describe, expect, test } from "bun:test";
import { inProcessExecutor } from "../src/adapters/in-process";
import type { DurableJob, DurableStep } from "../src/durable-executor-port";
import { NonRetryableStepError, StepTimeoutError } from "../src/step-errors";
import {
  backoffDelayMs,
  MAX_STEP_RETRIES,
  MAX_TIMER_DELAY_MS,
  mergeStepOptions,
  resolveStepRetry,
  retryDelayMs,
  type StepBackoff,
  type StepOptions,
} from "../src/step-options";

async function runStep<T>(
  body: (step: DurableStep) => Promise<T>,
  defaultStepOptions?: StepOptions,
): Promise<T> {
  const results: T[] = [];
  const job: DurableJob<undefined> = {
    name: "job",
    handler: async ({ step }) => {
      results.push(await body(step));
    },
  };
  await inProcessExecutor({ defaultStepOptions }).run(job, undefined);
  const [result] = results;
  if (result === undefined) throw new Error("the job produced no result");
  return result;
}

function failingTimes(failures: number, error = new Error("flaky")) {
  const calls = { count: 0 };
  const fn = () => {
    calls.count++;
    if (calls.count <= failures) throw error;
    return calls.count;
  };
  return { calls, fn };
}

describe("step options on the in-process executor", () => {
  test("without options a step runs once, as before", async () => {
    const { calls, fn } = failingTimes(1);
    await expect(runStep((step) => step.run("a", fn))).rejects.toThrow("flaky");
    expect(calls.count).toBe(1);
  });

  test("retries.limit retries a failing step up to the limit", async () => {
    const { calls, fn } = failingTimes(2);
    const options: StepOptions = { retries: { limit: 2, delayMs: 1 } };
    expect(await runStep((step) => step.run("a", fn, options))).toBe(3);
    expect(calls.count).toBe(3);
  });

  test("the last error is thrown once the retries run out", async () => {
    const { calls, fn } = failingTimes(5);
    const options: StepOptions = { retries: { limit: 1, delayMs: 1 } };
    await expect(runStep((step) => step.run("a", fn, options))).rejects.toThrow(
      "flaky",
    );
    expect(calls.count).toBe(2);
  });

  test("a NonRetryableStepError stops the retries at once", async () => {
    const { calls, fn } = failingTimes(5, new NonRetryableStepError("gone"));
    const options: StepOptions = { retries: { limit: 3, delayMs: 1 } };
    await expect(runStep((step) => step.run("a", fn, options))).rejects.toThrow(
      NonRetryableStepError,
    );
    expect(calls.count).toBe(1);
  });

  test("timeoutMs fails an attempt that runs too long", async () => {
    const slow = () => new Promise((resolve) => setTimeout(resolve, 200));
    const run = runStep((step) => step.run("slow", slow, { timeoutMs: 5 }));
    await expect(run).rejects.toBeInstanceOf(StepTimeoutError);
  });

  test("invalid options are refused before the step runs", async () => {
    const { calls, fn } = failingTimes(0);
    const options: StepOptions = { retries: { limit: -1, delayMs: 1 } };
    await expect(runStep((step) => step.run("a", fn, options))).rejects.toThrow(
      "retries.limit must be a whole number from 0 to 10000, got -1.",
    );
    expect(calls.count).toBe(0);
  });
});

describe("retry delays", () => {
  test("backoff grows the delay per retry", () => {
    const delays = (backoff: StepBackoff) => {
      const policy = resolveStepRetry({ limit: 3, delayMs: 100, backoff });
      return [1, 2, 3].map((retry) => retryDelayMs(policy, retry));
    };
    expect(delays("constant")).toEqual([100, 100, 100]);
    expect(delays("linear")).toEqual([100, 200, 300]);
    expect(delays("exponential")).toEqual([100, 200, 400]);
  });

  test("backoff defaults to exponential", () => {
    expect(resolveStepRetry({ limit: 1, delayMs: 5 }).backoff).toBe(
      "exponential",
    );
  });

  test("a delay past what setTimeout honours is capped at 2^31 - 1 ms", () => {
    const policy = resolveStepRetry({ limit: 60, delayMs: 1000 });
    expect(retryDelayMs(policy, 40)).toBe(MAX_TIMER_DELAY_MS);
    expect(retryDelayMs(policy, 2)).toBe(2000);
  });

  test("maxDelayMs caps the computed backoff delay", () => {
    const policy = resolveStepRetry({
      limit: 5,
      delayMs: 1000,
      backoff: "exponential",
      maxDelayMs: 3000,
    });
    expect([1, 2, 3, 4].map((retry) => backoffDelayMs(policy, retry))).toEqual([
      1000, 2000, 3000, 3000,
    ]);
  });

  test("omitted maxDelayMs leaves the delay uncapped, as before", () => {
    const policy = resolveStepRetry({
      limit: 5,
      delayMs: 1000,
      backoff: "exponential",
    });
    expect(backoffDelayMs(policy, 10)).toBe(512_000);
  });

  test("an invalid maxDelayMs is refused", () => {
    expect(() =>
      resolveStepRetry({ limit: 1, delayMs: 10, maxDelayMs: 0 }),
    ).toThrow("retries.maxDelayMs must be a whole number from 1 to");
  });

  test("a zero delayMs never produces NaN at a retry count exponential can overflow at", () => {
    const policy = resolveStepRetry({
      limit: MAX_STEP_RETRIES,
      delayMs: 0,
      backoff: "exponential",
      maxDelayMs: 1000,
    });
    expect(backoffDelayMs(policy, 2000)).toBe(0);
  });

  test("inProcessExecutor honours maxDelayMs through its own retry wait", async () => {
    const { calls, fn } = failingTimes(2);
    const options: StepOptions = {
      retries: {
        limit: 2,
        delayMs: 20,
        backoff: "exponential",
        maxDelayMs: 25,
      },
    };
    const start = Date.now();
    expect(await runStep((step) => step.run("a", fn, options))).toBe(3);
    const elapsed = Date.now() - start;
    expect(calls.count).toBe(3);
    // Uncapped exponential would wait 20 + 40 = 60ms; capped at 25 it waits
    // 20 + 25 = 45ms. Generous bounds to stay clear of scheduler jitter.
    expect(elapsed).toBeGreaterThanOrEqual(40);
    expect(elapsed).toBeLessThan(55);
  });

  test("retries.limit is capped at Workflows' 10,000 retries per step", () => {
    expect(
      resolveStepRetry({ limit: MAX_STEP_RETRIES, delayMs: 0 }).limit,
    ).toBe(10_000);
    expect(() =>
      resolveStepRetry({ limit: MAX_STEP_RETRIES + 1, delayMs: 0 }),
    ).toThrow(
      "retries.limit must be a whole number from 0 to 10000, got 10001.",
    );
  });
});

describe("executor-wide default step options", () => {
  test("invalid defaults are refused when the executor is made", () => {
    expect(() =>
      inProcessExecutor({
        defaultStepOptions: { retries: { limit: -1, delayMs: 1 } },
      }),
    ).toThrow("retries.limit must be a whole number from 0 to 10000, got -1.");
  });

  test("the step's own value wins, key by key", () => {
    const merged = mergeStepOptions(
      {
        retries: { limit: 5, delayMs: 100, backoff: "linear" },
        timeoutMs: 30_000,
      },
      { retries: { limit: 1, delayMs: 10 } },
    );
    expect(merged).toEqual({
      retries: { limit: 1, delayMs: 10, backoff: "linear" },
      timeoutMs: 30_000,
    });
  });

  test("maxDelayMs falls back to the default's, unless the step sets its own", () => {
    const defaults: StepOptions = {
      retries: { limit: 5, delayMs: 100, maxDelayMs: 5000 },
    };
    expect(
      mergeStepOptions(defaults, { retries: { limit: 1, delayMs: 10 } }).retries
        ?.maxDelayMs,
    ).toBe(5000);
    expect(
      mergeStepOptions(defaults, {
        retries: { limit: 1, delayMs: 10, maxDelayMs: 2000 },
      }).retries?.maxDelayMs,
    ).toBe(2000);
  });

  test("a step's own maxDelayMs applies even when the default sets none", () => {
    const defaults: StepOptions = { retries: { limit: 5, delayMs: 100 } };
    const merged = mergeStepOptions(defaults, {
      retries: { limit: 1, delayMs: 10, maxDelayMs: 2000 },
    });
    expect(merged.retries?.maxDelayMs).toBe(2000);
  });

  test("no defaults leaves a step's options as they are", () => {
    const step: StepOptions = { timeoutMs: 5 };
    expect(mergeStepOptions({}, step)).toEqual({
      retries: undefined,
      timeoutMs: 5,
    });
  });

  test("inProcessExecutor retries a step with no options of its own", async () => {
    const { calls, fn } = failingTimes(2);
    const defaults: StepOptions = { retries: { limit: 2, delayMs: 1 } };
    expect(await runStep((step) => step.run("a", fn), defaults)).toBe(3);
    expect(calls.count).toBe(3);
  });

  test("a step's own retries override the executor's", async () => {
    const { calls, fn } = failingTimes(2);
    const defaults: StepOptions = { retries: { limit: 2, delayMs: 1 } };
    const own: StepOptions = { retries: { limit: 0, delayMs: 1 } };
    await expect(
      runStep((step) => step.run("a", fn, own), defaults),
    ).rejects.toThrow("flaky");
    expect(calls.count).toBe(1);
  });
});
