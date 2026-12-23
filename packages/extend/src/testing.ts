import { EXTENSION_ERROR_CODE, isExtensionFailure } from "./errors";
import {
  type AfterHook,
  type BeforeHook,
  type ErrorHook,
  FAILURE_PHASE,
  type FailurePhase,
  type Override,
} from "./hook-types";

/** One plugin's parts; the subject maps them onto the package's own points. */
export interface ContractPluginParts<Input, Result> {
  readonly id: string;
  readonly before?: BeforeHook<Input, object>;
  readonly override?: Override<Input, Result>;
}

export interface ContractParts<Input, Result> {
  readonly before?: BeforeHook<Input, object>;
  readonly after?: AfterHook<Input, Result, object>;
  readonly onError?: ErrorHook<string, object>;
  readonly override?: Override<Input, Result>;
  readonly plugin?: ContractPluginParts<Input, Result>;
}

export interface ContractPoints {
  readonly before: string;
  readonly after?: string;
  /** The override point that wraps the operation itself, when the package has one. */
  readonly override?: string;
}

export interface ContractSubject<Input, Result> {
  readonly op: string;
  readonly points: ContractPoints;
  readonly input: Input;
  /** A different input a before hook returns. */
  readonly replacement: Input;
  readonly result: Result;
  /** The package's extended operation over `operation`, with `parts` on its own points. */
  extend(
    operation: (input: Input) => Promise<Result>,
    parts: ContractParts<Input, Result>,
  ): (input: Input) => Promise<Result>;
}

export interface ContractCase {
  readonly name: string;
  run(): Promise<void>;
}

class ContractFailure extends Error {
  constructor(subject: string, message: string) {
    super(`${subject}: ${message}`);
    this.name = "ContractFailure";
  }
}

interface Recorder<Input, Result> {
  readonly received: Input[];
  readonly operation: (input: Input) => Promise<Result>;
}

function recorder<Input, Result>(
  outcome: () => Result,
): Recorder<Input, Result> {
  const received: Input[] = [];
  return {
    received,
    operation: async (input) => {
      received.push(input);
      return outcome();
    },
  };
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return undefined;
}

function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 1));
}

/**
 * The behaviour every extended operation must have, as runnable cases. Each case
 * throws when the subject breaks the contract: `for (const c of cases) test(c.name, c.run)`.
 */
export function extensionContractCases<Input, Result>(
  subject: ContractSubject<Input, Result>,
): readonly ContractCase[] {
  const { points } = subject;
  const fail = (message: string) => new ContractFailure(subject.op, message);
  const succeeding = () => recorder<Input, Result>(() => subject.result);

  const cases: ContractCase[] = [
    {
      name: `${subject.op}: with no extensions the operation runs unchanged`,
      async run() {
        const fake = succeeding();
        const result = await subject.extend(fake.operation, {})(subject.input);
        if (result !== subject.result) throw fail("the result changed");
        if (fake.received[0] !== subject.input) throw fail("the input changed");
      },
    },
    {
      name: `${points.before} replaces the input the operation receives`,
      async run() {
        const fake = succeeding();
        const call = subject.extend(fake.operation, {
          before: () => subject.replacement,
        });
        await call(subject.input);
        if (fake.received[0] !== subject.replacement) {
          throw fail(
            `${points.before}'s replacement did not reach the operation`,
          );
        }
      },
    },
    {
      name: `${points.before} refuses by throwing, and onError sees the before phase`,
      async run() {
        const fake = succeeding();
        const refusal = new Error("refused");
        const phases: FailurePhase[] = [];
        const call = subject.extend(fake.operation, {
          before: () => {
            throw refusal;
          },
          onError: (_error, event) => {
            phases.push(event.phase);
          },
        });
        const error = await rejection(call(subject.input));
        if (error !== refusal)
          throw fail("the refusal did not reach the caller");
        if (fake.received.length)
          throw fail("the operation ran after a refusal");
        if (phases[0] !== FAILURE_PHASE.before) {
          throw fail("onError did not see the before phase");
        }
      },
    },
    {
      name: `a failing ${subject.op} runs onError in the operation phase and rethrows the same error`,
      async run() {
        const failure = new Error("operation failed");
        const fake = recorder<Input, Result>(() => {
          throw failure;
        });
        const phases: FailurePhase[] = [];
        const call = subject.extend(fake.operation, {
          onError: (_error, event) => {
            phases.push(event.phase);
          },
        });
        const error = await rejection(call(subject.input));
        if (error !== failure) throw fail("the operation's error was replaced");
        if (phases[0] !== FAILURE_PHASE.operation) {
          throw fail("onError did not see the operation phase");
        }
      },
    },
    {
      name: `a throwing onError fails with HOOK_FAILED carrying the original error (${subject.op})`,
      async run() {
        const failure = new Error("operation failed");
        const fake = recorder<Input, Result>(() => {
          throw failure;
        });
        const call = subject.extend(fake.operation, {
          onError: () => {
            throw new Error("hook failed");
          },
        });
        const error = await rejection(call(subject.input));
        const wrapsOriginal =
          isExtensionFailure(error) &&
          error.code === EXTENSION_ERROR_CODE.HOOK_FAILED &&
          error.original === failure;
        if (!wrapsOriginal) throw fail("onError's failure lost the original");
      },
    },
    {
      name: `plugin hooks run before the caller's own, each awaited in turn (${points.before})`,
      async run() {
        const order: string[] = [];
        const call = subject.extend(succeeding().operation, {
          plugin: {
            id: "contract-plugin",
            before: async () => {
              await tick();
              order.push("plugin");
            },
          },
          before: () => {
            order.push("caller");
          },
        });
        await call(subject.input);
        if (order.join(",") !== "plugin,caller") {
          throw fail(`hooks ran as ${order.join(",")}`);
        }
      },
    },
  ];

  const after = points.after;
  if (after !== undefined) {
    cases.push(
      {
        name: `${after} sees the result and the final input`,
        async run() {
          const seen: { result?: Result; input?: Input } = {};
          const call = subject.extend(succeeding().operation, {
            before: () => subject.replacement,
            after: (result, event) => {
              seen.result = result;
              seen.input = event.input;
            },
          });
          await call(subject.input);
          if (seen.result !== subject.result)
            throw fail(`${after} missed the result`);
          if (seen.input !== subject.replacement) {
            throw fail(`${after} did not see the final input`);
          }
        },
      },
      {
        name: `a throwing ${after} fails with HOOK_FAILED and operationCompleted`,
        async run() {
          const fake = succeeding();
          const call = subject.extend(fake.operation, {
            after: () => {
              throw new Error("hook failed");
            },
          });
          const error = await rejection(call(subject.input));
          const completed =
            isExtensionFailure(error) &&
            error.code === EXTENSION_ERROR_CODE.HOOK_FAILED &&
            error.operationCompleted &&
            error.point === after;
          if (!completed)
            throw fail(`${after}'s failure is not marked completed`);
          if (fake.received.length !== 1)
            throw fail("the operation did not run once");
        },
      },
    );
  }

  const override = points.override;
  if (override !== undefined) {
    cases.push({
      name: `the ${override} override gets next, and the caller's wraps the plugin's`,
      async run() {
        const order: string[] = [];
        const fake = succeeding();
        const call = subject.extend(fake.operation, {
          plugin: {
            id: "contract-plugin",
            override: async (input, next) => {
              order.push("plugin");
              return next(input);
            },
          },
          override: async (input, next) => {
            order.push("caller");
            return next(input);
          },
        });
        const result = await call(subject.input);
        if (order.join(",") !== "caller,plugin") {
          throw fail(`overrides ran as ${order.join(",")}`);
        }
        if (result !== subject.result || fake.received.length !== 1) {
          throw fail("next did not run the operation");
        }
      },
    });
  }

  return cases;
}
