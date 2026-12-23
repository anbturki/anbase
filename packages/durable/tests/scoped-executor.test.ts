import { describe, expect, test } from "bun:test";
import type {
  AnyDurableJob,
  DurableExecutor,
  DurableJob,
  ExecutionKind,
} from "../src/durable-executor-port";
import { createRequestScopedExecutor } from "../src/scoped-executor";

type Call = [string, string];

function recordingExecutor(
  kind: ExecutionKind,
  calls: Call[],
): DurableExecutor {
  return {
    kind,
    register(jobs: readonly AnyDurableJob[]) {
      for (const job of jobs) calls.push([kind, `register:${job.name}`]);
    },
    async run<TInput>(job: DurableJob<TInput>) {
      calls.push([kind, `run:${job.name}`]);
    },
    async dispatch(eventName: string) {
      calls.push([kind, `dispatch:${eventName}`]);
      return { started: true };
    },
    async sendEvent({ event }) {
      calls.push([kind, `sendEvent:${event}`]);
    },
  };
}

const job: DurableJob<{ id: string }> = {
  name: "report.build",
  async handler() {},
};

describe("createRequestScopedExecutor", () => {
  test("each call goes to the executor resolve names, else to the fallback", async () => {
    const calls: Call[] = [];
    let inWorker = false;
    const workflows = recordingExecutor("cloudflare_workflows", calls);
    const executor = createRequestScopedExecutor({
      resolve: () => (inWorker ? workflows : undefined),
      fallback: () => recordingExecutor("in_process", calls),
    });

    await executor.run(job, { id: "a" });
    inWorker = true;
    await executor.dispatch("report.build", { id: "b" });
    expect(executor.kind).toBe("cloudflare_workflows");
    inWorker = false;
    executor.register([job]);
    expect(executor.kind).toBe("in_process");

    expect(calls).toEqual([
      ["in_process", "run:report.build"],
      ["cloudflare_workflows", "dispatch:report.build"],
      ["in_process", "register:report.build"],
    ]);
  });

  test("the fallback is built once, and only when first needed", async () => {
    let built = 0;
    const executor = createRequestScopedExecutor({
      resolve: () => undefined,
      fallback: () => {
        built += 1;
        return recordingExecutor("in_process", []);
      },
    });
    expect(built).toBe(0);

    await executor.run(job, { id: "a" });
    await executor.run(job, { id: "b" });

    expect(built).toBe(1);
  });
});
