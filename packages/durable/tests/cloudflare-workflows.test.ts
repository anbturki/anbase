import { describe, expect, test } from "bun:test";
import {
  cloudflareWorkflowsExecutor,
  runDurableJob,
  type WorkflowBindingLike,
  type WorkflowJobParams,
  type WorkflowStepConfigLike,
  type WorkflowStepLike,
  workflowSchedules,
} from "../src/adapters/cloudflare-workflows";
import type { DurableJob } from "../src/durable-executor-port";

const INSTANCE = "instance-1";
const INSTANCE_ID = /^[a-zA-Z0-9_][a-zA-Z0-9-_]*$/;

function fakeWorkflow(): WorkflowBindingLike & {
  created: { id: string; params: WorkflowJobParams }[];
} {
  const created: { id: string; params: WorkflowJobParams }[] = [];
  return {
    created,
    async create(options) {
      if (created.some((instance) => instance.id === options.id)) {
        throw new Error("instance already exists");
      }
      created.push(options);
      return {};
    },
    async get(id) {
      if (!created.some((instance) => instance.id === id)) {
        throw new Error("instance not found");
      }
      return { async sendEvent() {} };
    },
  };
}

function fakeStep(): WorkflowStepLike & { names: string[] } {
  const names: string[] = [];
  return {
    names,
    async do<T>(
      name: string,
      configOrCallback: WorkflowStepConfigLike | (() => Promise<T>),
      callback?: () => Promise<T>,
    ): Promise<T> {
      names.push(name);
      const run =
        typeof configOrCallback === "function" ? configOrCallback : callback;
      if (!run) throw new Error("step.do called without a callback");
      return run();
    },
    async sleep(name) {
      names.push(name);
    },
    async waitForEvent() {
      throw new Error("no event expected");
    },
  };
}

const greet: DurableJob<{ who: string }> = {
  name: "greet",
  handler: async () => {},
};

describe("cloudflareWorkflowsExecutor", () => {
  test("kind is cloudflare_workflows", () => {
    const executor = cloudflareWorkflowsExecutor({ workflow: fakeWorkflow() });
    expect(executor.kind).toBe("cloudflare_workflows");
  });

  test("run creates an instance carrying the event and data", async () => {
    const workflow = fakeWorkflow();
    await cloudflareWorkflowsExecutor({ workflow }).run(greet, { who: "a" });

    expect(workflow.created).toHaveLength(1);
    expect(workflow.created[0]?.params).toEqual({
      event: "greet",
      data: { who: "a" },
    });
    expect(workflow.created[0]?.id).toMatch(INSTANCE_ID);
  });

  test("a repeated dedupeKey starts nothing the second time", async () => {
    const workflow = fakeWorkflow();
    const executor = cloudflareWorkflowsExecutor({ workflow });
    const options = { dedupeKey: "order:42/v1.2" };

    expect(await executor.dispatch("greet", {}, options)).toEqual({
      started: true,
    });
    expect(await executor.dispatch("greet", {}, options)).toEqual({
      started: false,
    });
    expect(workflow.created).toHaveLength(1);
    expect(workflow.created[0]?.id).toMatch(INSTANCE_ID);
  });

  test("a create failure that is not a duplicate is rethrown", async () => {
    const workflow: WorkflowBindingLike = {
      create: async () => {
        throw new Error("rate limited");
      },
      get: async () => {
        throw new Error("instance not found");
      },
    };
    const executor = cloudflareWorkflowsExecutor({ workflow });

    await expect(
      executor.dispatch("greet", {}, { dedupeKey: "k" }),
    ).rejects.toThrow("rate limited");
  });

  test("register rejects what Workflows cannot express", () => {
    const executor = cloudflareWorkflowsExecutor({ workflow: fakeWorkflow() });
    expect(() =>
      executor.register([
        {
          name: "conditional",
          triggers: [{ kind: "event", event: "x", condition: "data.ok" }],
          handler: async () => {},
        },
      ]),
    ).toThrow("event trigger conditions are not supported");
    expect(() =>
      executor.register([
        {
          name: "boot",
          triggers: [{ kind: "cron", cron: "0 * * * *", runOnStart: true }],
          handler: async () => {},
        },
      ]),
    ).toThrow("runOnStart has no Workflows equivalent");
  });
});

describe("runDurableJob", () => {
  test("runs the job the payload names, with namespaced step ids", async () => {
    const step = fakeStep();
    let seen: unknown;
    const job: DurableJob<{ n: number }> = {
      name: "double",
      handler: async (ctx) => {
        seen = await ctx.step.run("compute", () => ctx.input.n * 2);
        await ctx.step.sleep("pause", 10);
      },
    };

    await runDurableJob(
      [job],
      { instanceId: INSTANCE, payload: { event: "double", data: { n: 21 } } },
      step,
    );

    expect(seen).toBe(42);
    expect(step.names).toEqual(["double/compute", "double/pause"]);
  });

  test("a repeated step id returns the first result without a second step", async () => {
    const step = fakeStep();
    let calls = 0;
    const job: DurableJob<undefined> = {
      name: "memo",
      handler: async (ctx) => {
        await ctx.step.run("once", () => ++calls);
        await ctx.step.run("once", () => ++calls);
      },
    };

    await runDurableJob(
      [job],
      { instanceId: INSTANCE, payload: { event: "memo", data: undefined } },
      step,
    );

    expect(calls).toBe(1);
    expect(step.names).toEqual(["memo/once"]);
  });

  test("routes by an event trigger when no job carries the event's name", async () => {
    const ran: string[] = [];
    const job: DurableJob<unknown> = {
      name: "on-signup",
      triggers: [{ kind: "event", event: "user.created" }],
      handler: async (ctx) => {
        ran.push(ctx.jobName);
      },
    };

    await runDurableJob(
      [job],
      { instanceId: INSTANCE, payload: { event: "user.created", data: {} } },
      fakeStep(),
    );

    expect(ran).toEqual(["on-signup"]);
  });

  test("a scheduled instance runs every job on the cron that fired", async () => {
    const ran: string[] = [];
    const cronJob = (name: string, cron: string): DurableJob<undefined> => ({
      name,
      triggers: [{ kind: "cron", cron }],
      handler: async () => {
        ran.push(name);
      },
    });

    await runDurableJob(
      [
        cronJob("hourly-a", "0 * * * *"),
        cronJob("daily", "0 0 * * *"),
        cronJob("hourly-b", "0 * * * *"),
      ],
      {
        instanceId: INSTANCE,
        payload: undefined,
        schedule: { cron: "0 * * * *" },
      },
      fakeStep(),
    );

    expect(ran).toEqual(["hourly-a", "hourly-b"]);
  });

  test("throws on a payload no job handles", async () => {
    await expect(
      runDurableJob(
        [greet],
        { instanceId: INSTANCE, payload: { event: "nope", data: {} } },
        fakeStep(),
      ),
    ).rejects.toThrow('no job handles event "nope"');
    await expect(
      runDurableJob(
        [greet],
        { instanceId: INSTANCE, payload: "raw" },
        fakeStep(),
      ),
    ).rejects.toThrow("not { event, data }");
  });
});

describe("workflowSchedules", () => {
  test("lists each cron once", () => {
    const jobs: DurableJob<undefined>[] = [
      {
        name: "a",
        triggers: [{ kind: "cron", cron: "0 * * * *" }],
        handler: async () => {},
      },
      {
        name: "b",
        triggers: [
          { kind: "cron", cron: "0 * * * *" },
          { kind: "event", event: "x" },
        ],
        handler: async () => {},
      },
      {
        name: "c",
        triggers: [{ kind: "cron", cron: "0 0 * * *" }],
        handler: async () => {},
      },
    ];
    expect(workflowSchedules(jobs)).toEqual(["0 * * * *", "0 0 * * *"]);
  });
});
