import { describe, expect, test } from "bun:test";
import {
  type ContractSubject,
  extensionContractCases,
} from "@anbase/extend/testing";
import { inProcessExecutor } from "../src/adapters/in-process";
import type {
  DispatchResult,
  DurableExecutor,
  DurableJob,
} from "../src/durable-executor-port";
import { extendDurableExecutor } from "../src/extend-durable-executor";
import type {
  DurableDispatchInput,
  DurableRunInput,
} from "../src/extension-points";
import type { SendEventInput } from "../src/wait-for-event";

function job(name: string): DurableJob<unknown> {
  return { name, handler: async () => {} };
}

const RUN: DurableRunInput = { job: job("report.build"), input: { id: "1" } };
const RUN_REPLACEMENT: DurableRunInput = {
  job: job("report.rebuild"),
  input: { id: "2" },
};
const DISPATCH: DurableDispatchInput = { eventName: "user.signed-up", data: 1 };
const DISPATCH_REPLACEMENT: DurableDispatchInput = {
  eventName: "user.invited",
  data: 2,
};

function unused(): Promise<never> {
  return Promise.reject(new Error("not under test"));
}

function fakeExecutor(overrides: Partial<DurableExecutor>): DurableExecutor {
  return {
    kind: "in_process",
    register() {},
    run: unused,
    dispatch: unused,
    sendEvent: unused,
    ...overrides,
  };
}

const run: ContractSubject<DurableRunInput, void> = {
  op: "run",
  points: { before: "beforeRun", after: "afterRun", override: "run" },
  input: RUN,
  replacement: RUN_REPLACEMENT,
  result: undefined,
  extend(operation, parts) {
    const plugin = parts.plugin;
    // The port takes positional arguments, so the fake hands the operation
    // back the subject's own input object for the job it was given.
    const executor = fakeExecutor({
      run: async (called) =>
        operation(called.name === RUN.job.name ? RUN : RUN_REPLACEMENT),
    });
    const extended = extendDurableExecutor(executor, {
      hooks: {
        beforeRun: parts.before,
        afterRun: parts.after,
        onError: parts.onError,
      },
      overrides: { run: parts.override },
      plugins: plugin
        ? [
            {
              id: plugin.id,
              hooks: { beforeRun: plugin.before },
              overrides: { run: plugin.override },
            },
          ]
        : [],
    });
    return (call) => extended.run(call.job, call.input, call.options);
  },
};

const dispatch: ContractSubject<DurableDispatchInput, DispatchResult> = {
  op: "dispatch",
  points: {
    before: "beforeDispatch",
    after: "afterDispatch",
    override: "dispatch",
  },
  input: DISPATCH,
  replacement: DISPATCH_REPLACEMENT,
  result: { started: true },
  extend(operation, parts) {
    const plugin = parts.plugin;
    const executor = fakeExecutor({
      dispatch: (eventName) =>
        operation(
          eventName === DISPATCH.eventName ? DISPATCH : DISPATCH_REPLACEMENT,
        ),
    });
    const extended = extendDurableExecutor(executor, {
      hooks: {
        beforeDispatch: parts.before,
        afterDispatch: parts.after,
        onError: parts.onError,
      },
      overrides: { dispatch: parts.override },
      plugins: plugin
        ? [
            {
              id: plugin.id,
              hooks: { beforeDispatch: plugin.before },
              overrides: { dispatch: plugin.override },
            },
          ]
        : [],
    });
    return (call) => extended.dispatch(call.eventName, call.data, call.options);
  },
};

const sendEvent: ContractSubject<SendEventInput, void> = {
  op: "sendEvent",
  points: {
    before: "beforeSendEvent",
    after: "afterSendEvent",
    override: "sendEvent",
  },
  input: { runId: "run-1", event: "approved", payload: { ok: true } },
  replacement: { runId: "run-2", event: "approved", payload: { ok: true } },
  result: undefined,
  extend(operation, parts) {
    const plugin = parts.plugin;
    const extended = extendDurableExecutor(
      fakeExecutor({ sendEvent: operation }),
      {
        hooks: {
          beforeSendEvent: parts.before,
          afterSendEvent: parts.after,
          onError: parts.onError,
        },
        overrides: { sendEvent: parts.override },
        plugins: plugin
          ? [
              {
                id: plugin.id,
                hooks: { beforeSendEvent: plugin.before },
                overrides: { sendEvent: plugin.override },
              },
            ]
          : [],
      },
    );
    return extended.sendEvent;
  },
};

describe("@anbase/durable extension contract: run (beforeRun, afterRun, onError, run)", () => {
  for (const contractCase of extensionContractCases(run)) {
    test(contractCase.name, contractCase.run);
  }
});

describe("@anbase/durable extension contract: dispatch (beforeDispatch, afterDispatch, onError, dispatch)", () => {
  for (const contractCase of extensionContractCases(dispatch)) {
    test(contractCase.name, contractCase.run);
  }
});

describe("@anbase/durable extension contract: sendEvent (beforeSendEvent, afterSendEvent, onError, sendEvent)", () => {
  for (const contractCase of extensionContractCases(sendEvent)) {
    test(contractCase.name, contractCase.run);
  }
});

describe("extendDurableExecutor over the in-process executor", () => {
  test("returns the executor itself when nothing is added", () => {
    const executor = inProcessExecutor();
    expect(extendDurableExecutor(executor, {})).toBe(executor);
  });

  test("hooks see the executor kind and the job, and the job still runs", async () => {
    const seen: string[] = [];
    const ran: unknown[] = [];
    const durable = extendDurableExecutor(inProcessExecutor(), {
      hooks: {
        beforeRun: (call, context) => {
          seen.push(`${context.kind}:${call.job.name}`);
        },
        afterRun: (_result, event) => {
          seen.push(`done:${event.input.job.name}`);
        },
      },
    });
    const report: DurableJob<{ id: string }> = {
      name: "report.build",
      async handler(ctx) {
        ran.push(ctx.input);
      },
    };
    await durable.run(report, { id: "1" });
    expect(seen).toEqual(["in_process:report.build", "done:report.build"]);
    expect(ran).toEqual([{ id: "1" }]);
    expect(durable.kind).toBe("in_process");
  });
});
