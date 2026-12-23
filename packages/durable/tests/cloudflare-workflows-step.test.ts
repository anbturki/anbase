import { describe, expect, test } from "bun:test";
import { AsyncLocalStorage } from "node:async_hooks";
import { runDurableJob } from "../src/adapters/cloudflare-workflows-entrypoint";
import {
  WorkflowStep,
  type WorkflowStepConfigLike,
  type WorkflowStepLike,
} from "../src/adapters/cloudflare-workflows-step";
import type { DurableJob } from "../src/durable-executor-port";
import { NonRetryableStepError } from "../src/step-errors";

const INSTANCE = "instance-1";

type Call = { name: string; config: WorkflowStepConfigLike | undefined };

/** Records each step's config and result. */
function fakeStep(): WorkflowStepLike & {
  calls: Call[];
  results: Map<string, unknown>;
} {
  const calls: Call[] = [];
  const results = new Map<string, unknown>();
  return {
    calls,
    results,
    async do<T>(
      name: string,
      configOrCallback: WorkflowStepConfigLike | (() => Promise<T>),
      callback?: () => Promise<T>,
    ): Promise<T> {
      const config =
        typeof configOrCallback === "function" ? undefined : configOrCallback;
      const run =
        typeof configOrCallback === "function" ? configOrCallback : callback;
      if (!run) throw new Error("step.do called without a callback");
      calls.push({ name, config });
      const value = await run();
      results.set(name, value);
      return value;
    },
    async sleep() {},
    async waitForEvent() {
      throw new Error("no event expected");
    },
  };
}

describe("WorkflowStep options", () => {
  test("without options it calls step.do with no config, as before", async () => {
    const step = fakeStep();
    expect(await new WorkflowStep(step, "job").run("a", () => 1)).toBe(1);
    expect(step.calls).toEqual([{ name: "job/a", config: undefined }]);
  });

  test("an empty options object still passes no config", async () => {
    const step = fakeStep();
    await new WorkflowStep(step, "job").run("a", () => 1, {});
    expect(step.calls[0]?.config).toBeUndefined();
  });

  test("retries and timeoutMs map to the Workflows step config", async () => {
    const step = fakeStep();
    await new WorkflowStep(step, "job").run("a", () => 1, {
      retries: { limit: 3, delayMs: 2000, backoff: "linear" },
      timeoutMs: 60_000,
    });
    expect(step.calls[0]?.config).toEqual({
      retries: { limit: 3, delay: 2000, backoff: "linear" },
      timeout: 60_000,
    });
  });

  test("a config with only a timeout carries no retries key", async () => {
    const step = fakeStep();
    await new WorkflowStep(step, "job").run("a", () => 1, { timeoutMs: 5 });
    expect(step.calls[0]?.config).toEqual({ timeout: 5 });
  });

  test("maxDelayMs replaces the static delay with a capped function, and forces backoff to constant", async () => {
    const step = fakeStep();
    await new WorkflowStep(step, "job").run("a", () => 1, {
      retries: {
        limit: 5,
        delayMs: 1000,
        backoff: "exponential",
        maxDelayMs: 3000,
      },
    });
    const config = step.calls[0]?.config;
    expect(config?.retries?.limit).toBe(5);
    // "constant" is load-bearing, not cosmetic: Workflows' own engine
    // multiplies whatever the delay function returns by `backoff`
    // (calcRetryDuration), so anything else re-applies growth on top of
    // the value this function already capped.
    expect(config?.retries?.backoff).toBe("constant");
    const delay = config?.retries?.delay;
    if (typeof delay !== "function") throw new Error("expected a function");
    expect(delay({ ctx: { attempt: 1 } })).toBe(1000);
    expect(delay({ ctx: { attempt: 2 } })).toBe(2000);
    expect(delay({ ctx: { attempt: 3 } })).toBe(3000);
    expect(delay({ ctx: { attempt: 4 } })).toBe(3000);
  });

  test("the delay function's own cap honours linear backoff too", async () => {
    const step = fakeStep();
    await new WorkflowStep(step, "job").run("a", () => 1, {
      retries: { limit: 5, delayMs: 1000, backoff: "linear", maxDelayMs: 2500 },
    });
    const delay = step.calls[0]?.config?.retries?.delay;
    if (typeof delay !== "function") throw new Error("expected a function");
    expect(delay({ ctx: { attempt: 1 } })).toBe(1000);
    expect(delay({ ctx: { attempt: 2 } })).toBe(2000);
    expect(delay({ ctx: { attempt: 3 } })).toBe(2500);
  });

  test("a maxDelayMs below delayMs caps even the first retry", async () => {
    const step = fakeStep();
    await new WorkflowStep(step, "job").run("a", () => 1, {
      retries: { limit: 3, delayMs: 1000, maxDelayMs: 200 },
    });
    const delay = step.calls[0]?.config?.retries?.delay;
    if (typeof delay !== "function") throw new Error("expected a function");
    expect(delay({ ctx: { attempt: 1 } })).toBe(200);
  });

  test("without maxDelayMs the delay stays a plain number, as before", async () => {
    const step = fakeStep();
    await new WorkflowStep(step, "job").run("a", () => 1, {
      retries: { limit: 5, delayMs: 1000, backoff: "exponential" },
    });
    expect(step.calls[0]?.config?.retries?.delay).toBe(1000);
  });

  test("a NonRetryableStepError completes the step and is thrown from run", async () => {
    const step = fakeStep();
    const run = new WorkflowStep(step, "job").run("a", () => {
      throw new NonRetryableStepError("record is gone");
    });
    await expect(run).rejects.toBeInstanceOf(NonRetryableStepError);
    await expect(run).rejects.toThrow("record is gone");
    expect(step.calls).toHaveLength(1);
  });

  test("the recorded step result is plain data, so Workflows can store and replay it", async () => {
    const step = fakeStep();
    await new WorkflowStep(step, "job")
      .run("a", () => {
        throw new NonRetryableStepError("record is gone");
      })
      .catch(() => {});
    const recorded = step.results.get("job/a");
    expect(JSON.parse(JSON.stringify(recorded))).toEqual(recorded);
    expect(recorded).not.toBeInstanceOf(Error);
  });

  test("any other error rejects step.do, so Workflows retries it", async () => {
    const failure = new Error("flaky");
    const step = fakeStep();
    const run = new WorkflowStep(step, "job").run("a", () => {
      throw failure;
    });
    await expect(run).rejects.toBe(failure);
  });

  test("runDurableJob passes its default step options to every step", async () => {
    const step = fakeStep();
    const job: DurableJob<undefined> = {
      name: "job",
      handler: async ({ step: durable }) => {
        await durable.run("a", () => 1);
      },
    };
    await runDurableJob(
      [job],
      { instanceId: INSTANCE, payload: { event: "job", data: undefined } },
      step,
      { defaultStepOptions: { retries: { limit: 2, delayMs: 50 } } },
    );
    expect(step.calls[0]?.config).toEqual({
      retries: { limit: 2, delay: 50, backoff: "exponential" },
    });
  });

  test("runDurableJob runs every step callback inside aroundStep, config or not", async () => {
    const step = fakeStep();
    const bindings = new AsyncLocalStorage<string>();
    const seen: (string | undefined)[] = [];
    const job: DurableJob<undefined> = {
      name: "job",
      handler: async ({ step: durable }) => {
        await durable.run("plain", () => seen.push(bindings.getStore()));
        await durable.run("configured", () => seen.push(bindings.getStore()), {
          timeoutMs: 5,
        });
      },
    };
    await runDurableJob(
      [job],
      { instanceId: INSTANCE, payload: { event: "job", data: undefined } },
      step,
      { aroundStep: (callback) => bindings.run("bound", callback) },
    );
    expect(seen).toEqual(["bound", "bound"]);
    expect(step.calls).toEqual([
      { name: "job/plain", config: undefined },
      { name: "job/configured", config: { timeout: 5 } },
    ]);
  });

  test("runDurableJob refuses invalid default step options before any job runs", async () => {
    const step = fakeStep();
    const ran: string[] = [];
    const job: DurableJob<undefined> = {
      name: "job",
      handler: async ({ step: durable }) => {
        ran.push("handler");
        await durable.run("a", () => 1);
      },
    };
    await expect(
      runDurableJob(
        [job],
        { instanceId: INSTANCE, payload: { event: "job", data: undefined } },
        step,
        { defaultStepOptions: { timeoutMs: -5 } },
      ),
    ).rejects.toThrow("timeoutMs must be a whole number from 1");
    expect(ran).toEqual([]);
  });
});
