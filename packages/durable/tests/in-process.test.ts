import { describe, expect, test } from "bun:test";
import { inProcessExecutor } from "../src/adapters/in-process";
import type { DurableJob } from "../src/durable-executor-port";

describe("inProcessExecutor", () => {
  test("kind is in_process", () => {
    expect(inProcessExecutor().kind).toBe("in_process");
  });

  test("invokes the job handler with the given input and job name", async () => {
    let seenInput: number | undefined;
    let seenJobName: string | undefined;
    const job: DurableJob<number> = {
      name: "add-one",
      handler: async (ctx) => {
        seenInput = ctx.input;
        seenJobName = ctx.jobName;
      },
    };

    await inProcessExecutor().run(job, 41);

    expect(seenInput).toBe(41);
    expect(seenJobName).toBe("add-one");
  });

  test("step.run memoizes within one execution", async () => {
    let calls = 0;
    const results: number[] = [];
    const job: DurableJob<undefined> = {
      name: "memoize",
      handler: async (ctx) => {
        const first = await ctx.step.run("compute", () => {
          calls += 1;
          return 7;
        });
        const second = await ctx.step.run("compute", () => {
          calls += 1;
          return 7;
        });
        results.push(first, second);
      },
    };

    await inProcessExecutor().run(job, undefined);

    expect(calls).toBe(1);
    expect(results).toEqual([7, 7]);
  });

  test("step.sleep resolves only after the given delay", async () => {
    const events: string[] = [];
    const job: DurableJob<undefined> = {
      name: "delay",
      handler: async (ctx) => {
        const sleeping = ctx.step.sleep("wait", 20).then(() => {
          events.push("slept");
        });
        events.push("started");
        await sleeping;
      },
    };

    await inProcessExecutor().run(job, undefined);

    expect(events).toEqual(["started", "slept"]);
  });

  test("dispatch runs a job registered under its own name", async () => {
    let seenInput: string | undefined;
    const executor = inProcessExecutor();
    const job: DurableJob<string> = {
      name: "send-welcome-email",
      handler: async (ctx) => {
        seenInput = ctx.input;
      },
    };

    executor.register([job]);
    const result = await executor.dispatch(
      "send-welcome-email",
      "a@example.com",
    );

    expect(result).toEqual({ started: true });
    expect(seenInput).toBe("a@example.com");
  });

  test("dispatch finds a job by an explicit event trigger, not just its name", async () => {
    let calls = 0;
    const executor = inProcessExecutor();
    const job: DurableJob<undefined> = {
      name: "support-request-deliver",
      triggers: [{ kind: "event", event: "support.request.created" }],
      handler: async () => {
        calls += 1;
      },
    };

    executor.register([job]);
    await executor.dispatch("support.request.created", undefined);

    expect(calls).toBe(1);
  });

  test("dispatch throws when no job is registered for the event", async () => {
    const executor = inProcessExecutor();

    await expect(
      executor.dispatch("nothing.listens", undefined),
    ).rejects.toThrow(/no job registered for event "nothing.listens"/);
  });

  test("register throws for a job with a cron trigger", () => {
    const executor = inProcessExecutor();
    const job: DurableJob<undefined> = {
      name: "nightly-sweep",
      triggers: [{ kind: "cron", cron: "0 3 * * *" }],
      handler: async () => {},
    };

    expect(() => executor.register([job])).toThrow(
      /cannot register "nightly-sweep".*cron trigger/,
    );
  });

  test("register is idempotent - a second call with the same job name is a no-op", async () => {
    let calls = 0;
    const executor = inProcessExecutor();
    const job: DurableJob<undefined> = {
      name: "idempotent-job",
      handler: async () => {
        calls += 1;
      },
    };

    executor.register([job]);
    executor.register([job]);
    await executor.dispatch("idempotent-job", undefined);

    expect(calls).toBe(1);
  });

  test("run still works without an explicit register call first", async () => {
    let seenInput: number | undefined;
    const job: DurableJob<number> = {
      name: "legacy-run",
      handler: async (ctx) => {
        seenInput = ctx.input;
      },
    };

    await inProcessExecutor().run(job, 9);

    expect(seenInput).toBe(9);
  });
});
