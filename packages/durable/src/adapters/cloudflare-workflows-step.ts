import type { DurableStep } from "../durable-executor-port";
import { NonRetryableStepError } from "../step-errors";
import {
  assertStepOptions,
  backoffDelayMs,
  mergeStepOptions,
  resolveStepRetry,
  type StepBackoff,
  type StepOptions,
} from "../step-options";
import {
  assertWaitForEventOptions,
  type WaitForEventOptions,
} from "../wait-for-event";

/** The slice of Cloudflare's dynamic-delay function the port calls with: `(ctx.attempt) => delayMs`. */
export type WorkflowDelayFunctionLike = (context: {
  readonly ctx: { readonly attempt: number };
}) => number;

/** The slice of Cloudflare's `WorkflowStepConfig` the port maps onto. */
export interface WorkflowStepConfigLike {
  retries?: {
    limit: number;
    delay: number | WorkflowDelayFunctionLike;
    backoff?: StepBackoff;
  };
  timeout?: number;
}

// Structural slice of Cloudflare's WorkflowStep, so this package never
// imports @cloudflare/workers-types.
export interface WorkflowStepLike {
  do<T>(name: string, callback: () => Promise<T>): Promise<T>;
  do<T>(
    name: string,
    config: WorkflowStepConfigLike,
    callback: () => Promise<T>,
  ): Promise<T>;
  sleep(name: string, duration: number): Promise<void>;
  waitForEvent(
    name: string,
    options: { type: string; timeout?: number },
  ): Promise<WorkflowStepEventLike>;
}

/** The slice of Cloudflare's `WorkflowStepEvent` a wait resolves to. */
export interface WorkflowStepEventLike {
  readonly payload: unknown;
}

function isObject(value: unknown): value is object {
  return typeof value === "object" && value !== null;
}

/** Whether an error a Workflows `waitForEvent` threw is its timeout, which the port turns into `null`. */
export type WaitTimeoutMatcher = (error: unknown) => boolean;

const WORKFLOW_TIMEOUT_ERROR = "WorkflowTimeoutError";
const TIMEOUT_MESSAGE = /^(WorkflowTimeoutError: )?Execution timed out after /;

/**
 * Cloudflare documents that a wait throws on timeout but not the error it
 * throws in production. The local runtime throws a `WorkflowTimeoutError`
 * ("Execution timed out after <n>ms"), and an error crossing an RPC
 * boundary carries its name as a message prefix (workers-sdk
 * packages/workflows-shared), so either form is read as the timeout.
 */
export const isWorkflowTimeout: WaitTimeoutMatcher = (error) => {
  if (!(error instanceof Error)) return false;
  return (
    error.name === WORKFLOW_TIMEOUT_ERROR || TIMEOUT_MESSAGE.test(error.message)
  );
};

/** Wraps every step callback, to re-enter a scope the Workflow run opened. */
export type StepScope = <T>(callback: () => Promise<T>) => Promise<T>;

const runDirectly: StepScope = (callback) => callback();

const NON_RETRYABLE_KEY = "__anbaseNonRetryableStep";

type NonRetryableOutcome = { [NON_RETRYABLE_KEY]: { message: string } };

function isNonRetryableOutcome(value: unknown): value is NonRetryableOutcome {
  return (
    typeof value === "object" && value !== null && NON_RETRYABLE_KEY in value
  );
}

// Built key by key: an explicit `undefined` would reach the Workflows engine
// and could replace its default rather than leave it in place.
function toConfig(options: StepOptions): WorkflowStepConfigLike | undefined {
  const config: WorkflowStepConfigLike = {};
  if (options.retries) {
    const policy = resolveStepRetry(options.retries);
    // Workflows multiplies a delay function's return value by `backoff`
    // (packages/workflows-shared/src/lib/retries.ts's calcRetryDuration), so
    // the already-capped value must go in with "constant" or the engine
    // re-applies exponential/linear growth on top of it.
    config.retries = Number.isFinite(policy.maxDelayMs)
      ? {
          limit: policy.limit,
          delay: ({ ctx }) => backoffDelayMs(policy, ctx.attempt),
          backoff: "constant",
        }
      : {
          limit: policy.limit,
          delay: policy.delayMs,
          backoff: policy.backoff,
        };
  }
  if (options.timeoutMs !== undefined) config.timeout = options.timeoutMs;
  return Object.keys(config).length ? config : undefined;
}

/**
 * Workflows runs a repeated `step.do` name as a new step; the port promises
 * the first result for a repeated id, as the in-process adapter does, so ids
 * are memoized per run before they reach Workflows.
 *
 * Workflows skips retries only for its own `NonRetryableError`, which exists
 * only inside a Worker. A `NonRetryableStepError` is therefore recorded as the
 * step's result, so the step is never retried and replays the same way, and
 * is thrown again from `run`: uncaught, it ends the instance `Errored`.
 */
export class WorkflowStep implements DurableStep {
  private readonly recorded = new Map<string, Promise<unknown>>();
  private readonly waits = new Map<string, Promise<object | null>>();

  constructor(
    private readonly step: WorkflowStepLike,
    private readonly prefix: string,
    private readonly defaults: StepOptions = {},
    private readonly scope: StepScope = runDirectly,
    private readonly isWaitTimeout: WaitTimeoutMatcher = isWorkflowTimeout,
  ) {}

  run<T>(
    id: string,
    fn: () => Promise<T> | T,
    stepOptions: StepOptions = {},
  ): Promise<T> {
    const existing = this.recorded.get(id);
    // The port's contract: a repeated id returns its first result, typed by
    // this call's T with no static proof the two calls agree.
    if (existing) return existing as Promise<T>;
    const options = mergeStepOptions(this.defaults, stepOptions);
    assertStepOptions(options);
    const result = this.doStep(`${this.prefix}/${id}`, fn, options).then(
      (outcome) => {
        if (!isNonRetryableOutcome(outcome)) return outcome;
        throw new NonRetryableStepError(outcome[NON_RETRYABLE_KEY].message);
      },
    );
    this.recorded.set(id, result);
    return result;
  }

  sleep(id: string, ms: number): Promise<void> {
    return this.step.sleep(`${this.prefix}/${id}`, ms);
  }

  // The event type is never prefixed: the sender names it, and one Workflow
  // instance's buffer is shared by every job it runs.
  waitForEvent<T extends object>(
    id: string,
    options: WaitForEventOptions,
  ): Promise<T | null> {
    const existing = this.waits.get(id);
    if (!existing) {
      assertWaitForEventOptions(options);
      this.waits.set(id, this.waitOnce(`${this.prefix}/${id}`, options));
    }
    // The caller types the payload; nothing proves it matches what was sent.
    return this.waits.get(id) as Promise<T | null>;
  }

  private async waitOnce(
    name: string,
    options: WaitForEventOptions,
  ): Promise<object | null> {
    let received: WorkflowStepEventLike;
    try {
      received = await this.step.waitForEvent(name, {
        type: options.event,
        timeout: options.timeoutMs,
      });
    } catch (error) {
      if (this.isWaitTimeout(error)) return null;
      throw error;
    }
    if (isObject(received.payload)) return received.payload;
    throw new TypeError(
      `waitForEvent "${options.event}": the event's payload is not an object; send it through sendEvent.`,
    );
  }

  private doStep<T>(
    name: string,
    fn: () => Promise<T> | T,
    options: StepOptions,
  ): Promise<T | NonRetryableOutcome> {
    const outcome = async (): Promise<T | NonRetryableOutcome> => {
      try {
        return await fn();
      } catch (error) {
        if (!(error instanceof NonRetryableStepError)) throw error;
        return { [NON_RETRYABLE_KEY]: { message: error.message } };
      }
    };
    const callback = () => this.scope(outcome);
    const config = toConfig(options);
    if (!config) return this.step.do(name, callback);
    return this.step.do(name, config, callback);
  }
}
