import { describe, expect, test } from "bun:test";
import {
  cloudflareWorkflowsExecutor,
  runDurableJob,
  type WorkflowStepLike,
} from "../src/adapters/cloudflare-workflows";
import {
  isWorkflowTimeout,
  WorkflowStep,
} from "../src/adapters/cloudflare-workflows-step";
import { inProcessExecutor } from "../src/adapters/in-process";
import type { DurableJob } from "../src/durable-executor-port";
import * as durable from "../src/index";
import {
  assertWaitForEventOptions,
  longTimer,
  MAX_WAIT_FOR_EVENT_MS,
} from "../src/wait-for-event";

interface Done {
  readonly ok: boolean;
}

const WAIT = { event: "render-done", timeoutMs: 60_000 } as const;

/** Runs the job without awaiting it, so the test can send to it meanwhile. */
function startWaiting(results: (Done | null)[]) {
  let runId = "";
  let ready: () => void = () => {};
  const started = new Promise<void>((resolve) => {
    ready = resolve;
  });
  const job: DurableJob<undefined> = {
    name: "render",
    handler: async (ctx) => {
      runId = ctx.runId;
      ready();
      results.push(await ctx.step.waitForEvent<Done>("wait", WAIT));
    },
  };
  return { job, started, runId: () => runId };
}

describe("inProcessExecutor waitForEvent", () => {
  test("each run gets its own run id", async () => {
    const seen: string[] = [];
    const job: DurableJob<undefined> = {
      name: "ids",
      handler: async ({ runId }) => {
        seen.push(runId);
      },
    };
    const executor = inProcessExecutor();
    await executor.run(job, undefined);
    await executor.run(job, undefined);
    expect(seen).toHaveLength(2);
    expect(seen[0]).not.toBe(seen[1]);
  });

  test("sendEvent wakes the waiting run with the payload", async () => {
    const executor = inProcessExecutor();
    const results: (Done | null)[] = [];
    const waiting = startWaiting(results);
    const run = executor.run(waiting.job, undefined);
    await waiting.started;
    await executor.sendEvent({
      runId: waiting.runId(),
      event: WAIT.event,
      payload: { ok: true },
    });
    await run;
    expect(results).toEqual([{ ok: true }]);
  });

  test("an event sent before the wait is held for it", async () => {
    const executor = inProcessExecutor();
    const results: (Done | null)[] = [];
    const job: DurableJob<undefined> = {
      name: "early",
      handler: async ({ runId, step }) => {
        await executor.sendEvent({
          runId,
          event: WAIT.event,
          payload: { ok: false },
        });
        results.push(await step.waitForEvent<Done>("wait", WAIT));
      },
    };
    await executor.run(job, undefined);
    expect(results).toEqual([{ ok: false }]);
  });

  test("a timeout resolves null and never throws", async () => {
    const executor = inProcessExecutor();
    const results: (Done | null)[] = [];
    const job: DurableJob<undefined> = {
      name: "late",
      handler: async ({ step }) => {
        results.push(
          await step.waitForEvent<Done>("wait", {
            event: WAIT.event,
            timeoutMs: 1_000,
          }),
        );
      },
    };
    await executor.run(job, undefined);
    expect(results).toEqual([null]);
  });

  test("a repeated id returns the first result without waiting again", async () => {
    const executor = inProcessExecutor();
    const results: (Done | null)[] = [];
    const job: DurableJob<undefined> = {
      name: "repeat",
      handler: async ({ runId, step }) => {
        await executor.sendEvent({
          runId,
          event: WAIT.event,
          payload: { ok: true },
        });
        results.push(await step.waitForEvent<Done>("wait", WAIT));
        results.push(await step.waitForEvent<Done>("wait", WAIT));
      },
    };
    await executor.run(job, undefined);
    expect(results).toEqual([{ ok: true }, { ok: true }]);
  });

  test("a dedupeKey drops the repeat", async () => {
    const executor = inProcessExecutor();
    const results: (Done | null)[] = [];
    const job: DurableJob<undefined> = {
      name: "dedupe",
      handler: async ({ runId, step }) => {
        for (const ok of [true, false]) {
          await executor.sendEvent({
            runId,
            event: WAIT.event,
            payload: { ok },
            dedupeKey: "once",
          });
        }
        results.push(await step.waitForEvent<Done>("first", WAIT));
        results.push(
          await step.waitForEvent<Done>("second", {
            event: WAIT.event,
            timeoutMs: 1_000,
          }),
        );
      },
    };
    await executor.run(job, undefined);
    expect(results).toEqual([{ ok: true }, null]);
  });

  test("an event for one run never wakes another", async () => {
    const executor = inProcessExecutor();
    const results: (Done | null)[] = [];
    const first = startWaiting(results);
    const second = startWaiting(results);
    const runs = [
      executor.run(first.job, undefined),
      executor.run({ ...second.job, name: "render-2" }, undefined),
    ];
    await Promise.all([first.started, second.started]);
    await executor.sendEvent({
      runId: second.runId(),
      event: WAIT.event,
      payload: { ok: true },
    });
    await executor.sendEvent({
      runId: first.runId(),
      event: WAIT.event,
      payload: { ok: false },
    });
    await Promise.all(runs);
    expect(results).toEqual([{ ok: true }, { ok: false }]);
  });

  test("sendEvent to a run that is not running throws", async () => {
    const executor = inProcessExecutor();
    let finished = "";
    await executor.run(
      {
        name: "done",
        handler: async ({ runId }) => {
          finished = runId;
        },
      },
      undefined,
    );
    const send = executor.sendEvent({
      runId: finished,
      event: WAIT.event,
      payload: {},
    });
    await expect(send).rejects.toThrow(/no running job has run id/);
  });

  test("bad options are refused before waiting", async () => {
    expect(() =>
      assertWaitForEventOptions({ event: "render.done", timeoutMs: 1_000 }),
    ).toThrow(/letters, digits, - and _/);
    expect(() =>
      assertWaitForEventOptions({ event: "a".repeat(101), timeoutMs: 1_000 }),
    ).toThrow(/at most 100/);
    expect(() =>
      assertWaitForEventOptions({ event: "ok", timeoutMs: 999 }),
    ).toThrow(/from 1000/);
    expect(() =>
      assertWaitForEventOptions({
        event: "ok",
        timeoutMs: MAX_WAIT_FOR_EVENT_MS + 1,
      }),
    ).toThrow(/whole number/);
    const send = inProcessExecutor().sendEvent({
      runId: "x",
      event: "a b",
      payload: {},
    });
    await expect(send).rejects.toThrow(/letters, digits/);
  });

  test("a repeated id still pending shares the one wait", async () => {
    const executor = inProcessExecutor();
    const results: (Done | null)[] = [];
    const job: DurableJob<undefined> = {
      name: "pending",
      handler: async ({ runId, step }) => {
        const first = step.waitForEvent<Done>("wait", WAIT);
        const second = step.waitForEvent<Done>("wait", WAIT);
        await executor.sendEvent({
          runId,
          event: WAIT.event,
          payload: { ok: true },
        });
        results.push(...(await Promise.all([first, second])));
      },
    };
    await executor.run(job, undefined);
    expect(results).toEqual([{ ok: true }, { ok: true }]);
  });

  test("a full buffer refuses the event before recording its dedupe key", async () => {
    const executor = inProcessExecutor({
      maxBufferedEvents: 1,
      maxDedupeKeys: 1,
    });
    const results: (Done | null)[] = [];
    const errors: unknown[] = [];
    const job: DurableJob<undefined> = {
      name: "capped",
      handler: async ({ runId, step }) => {
        const send = (ok: boolean, dedupeKey?: string) =>
          executor.sendEvent({
            runId,
            event: WAIT.event,
            payload: { ok },
            dedupeKey,
          });
        await send(true);
        await send(false, "k").catch((error: unknown) => errors.push(error));
        results.push(await step.waitForEvent<Done>("first", WAIT));
        await send(false, "k");
        results.push(await step.waitForEvent<Done>("second", WAIT));
        await send(true, "a");
        results.push(await step.waitForEvent<Done>("third", WAIT));
        await send(true, "k");
        results.push(await step.waitForEvent<Done>("fourth", WAIT));
      },
    };
    await executor.run(job, undefined);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toBeInstanceOf(durable.EventBufferFullError);
    expect(results).toEqual([
      { ok: true },
      { ok: false },
      { ok: true },
      { ok: true },
    ]);
    expect(() => inProcessExecutor({ maxBufferedEvents: 0 })).toThrow(
      "maxBufferedEvents must be a whole number from 1",
    );
  });

  test("with no options the limits are IN_PROCESS_DEFAULTS", async () => {
    const executor = inProcessExecutor();
    const { maxBufferedEvents } = durable.IN_PROCESS_DEFAULTS;
    let refused: unknown;
    const job: DurableJob<undefined> = {
      name: "defaults",
      handler: async ({ runId }) => {
        const send = () =>
          executor.sendEvent({ runId, event: WAIT.event, payload: {} });
        for (let sent = 0; sent < maxBufferedEvents; sent++) await send();
        refused = await send().catch((error: unknown) => error);
      },
    };
    await executor.run(job, undefined);
    expect(refused).toBeInstanceOf(durable.EventBufferFullError);
  });

  test("longTimer chains pieces past the timer limit", async () => {
    const fired: number[] = [];
    const started = Date.now();
    longTimer(30, () => fired.push(Date.now() - started), 10);
    await Bun.sleep(60);
    expect(fired).toHaveLength(1);
    expect(fired[0]).toBeGreaterThanOrEqual(29);
    const cancelled: number[] = [];
    const cancel = longTimer(30, () => cancelled.push(1), 10);
    await Bun.sleep(15);
    cancel();
    await Bun.sleep(40);
    expect(cancelled).toEqual([]);
  });
});

type WaitCall = { name: string; options: { type: string; timeout?: number } };

function workflowStep(
  outcome: () => Promise<unknown>,
): WorkflowStepLike & { waits: WaitCall[] } {
  const waits: WaitCall[] = [];
  return {
    waits,
    async do<T>(_name: string, ...rest: unknown[]): Promise<T> {
      const callback = rest.at(-1);
      if (typeof callback !== "function") throw new Error("no callback");
      return callback();
    },
    async sleep() {},
    async waitForEvent(name: string, options: WaitCall["options"]) {
      waits.push({ name, options });
      return { payload: await outcome() };
    },
  };
}

function namedError(name: string, message: string): Error {
  const error = new Error(message);
  error.name = name;
  return error;
}

describe("Workflows waitForEvent", () => {
  test("waits on the event type under the job's step name, and returns the payload", async () => {
    const step = workflowStep(async () => ({ ok: true }));
    const durable = new WorkflowStep(step, "render");
    expect(await durable.waitForEvent<Done>("wait", WAIT)).toEqual({
      ok: true,
    });
    expect(await durable.waitForEvent<Done>("wait", WAIT)).toEqual({
      ok: true,
    });
    expect(step.waits).toEqual([
      {
        name: "render/wait",
        options: { type: "render-done", timeout: 60_000 },
      },
    ]);
  });

  test("the timeout error becomes null, in either form", async () => {
    const thrown = [
      namedError("WorkflowTimeoutError", "Execution timed out after 1000ms"),
      new Error("WorkflowTimeoutError: Execution timed out after 1000ms"),
    ];
    for (const error of thrown) {
      const step = workflowStep(() => Promise.reject(error));
      expect(
        await new WorkflowStep(step, "job").waitForEvent("w", WAIT),
      ).toBeNull();
    }
  });

  test("a payload that is not an object fails the step instead of reading as a timeout", async () => {
    const step = workflowStep(async () => "done");
    const wait = new WorkflowStep(step, "job").waitForEvent("w", WAIT);
    await expect(wait).rejects.toThrow("payload is not an object");
  });

  test("a payload that is not an object fails even under a matcher that takes every error", async () => {
    const step = workflowStep(async () => 42);
    const wait = new WorkflowStep(
      step,
      "job",
      {},
      undefined,
      () => true,
    ).waitForEvent("w", WAIT);
    await expect(wait).rejects.toThrow("payload is not an object");
  });

  test("the package entry exports the timeout matcher to compose", () => {
    const matcher: durable.WaitTimeoutMatcher = (error) =>
      durable.isWorkflowTimeout(error) ||
      (error instanceof Error && error.message === "deadline");
    expect(matcher(new Error("deadline"))).toBe(true);
    expect(
      durable.isWorkflowTimeout(new Error("Execution timed out after 5ms")),
    ).toBe(true);
  });

  test("any other error fails the step", async () => {
    const failure = new Error("instance errored");
    const step = workflowStep(() => Promise.reject(failure));
    const wait = new WorkflowStep(step, "job").waitForEvent("w", WAIT);
    await expect(wait).rejects.toBe(failure);
    expect(isWorkflowTimeout("timed out")).toBe(false);
  });

  test("runDurableJob takes its own timeout matcher, and gives jobs the instance id", async () => {
    const step = workflowStep(() => Promise.reject(new Error("deadline")));
    const seen: unknown[] = [];
    const job: DurableJob<undefined> = {
      name: "job",
      handler: async ({ runId, step: durable }) => {
        seen.push(runId, await durable.waitForEvent("w", WAIT));
      },
    };
    await runDurableJob(
      [job],
      { instanceId: "inst-7", payload: { event: "job", data: undefined } },
      step,
      {
        isWaitTimeout: (error) =>
          error instanceof Error && error.message === "deadline",
      },
    );
    expect(seen).toEqual(["inst-7", null]);
  });

  test("sendEvent reaches the instance named by the run id", async () => {
    const sent: unknown[] = [];
    const executor = cloudflareWorkflowsExecutor({
      workflow: {
        async create() {
          return {};
        },
        async get(id) {
          return {
            async sendEvent(event) {
              sent.push({ id, event });
            },
          };
        },
      },
    });
    await executor.sendEvent({
      runId: "inst-1",
      event: "render-done",
      payload: { ok: true },
    });
    expect(sent).toEqual([
      {
        id: "inst-1",
        event: { type: "render-done", payload: { ok: true } },
      },
    ]);
  });
});
