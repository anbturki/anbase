import type { StepOptions } from "./step-options";
import type { SendEventInput, WaitForEventOptions } from "./wait-for-event";

export const EXECUTION_KINDS = ["in_process", "cloudflare_workflows"] as const;

export type ExecutionKind = (typeof EXECUTION_KINDS)[number];

export const DURABLE_TRIGGER_KINDS = ["event", "cron"] as const;

export type DurableTriggerKind = (typeof DURABLE_TRIGGER_KINDS)[number];

export interface EventTrigger {
  readonly kind: "event";
  readonly event: string;
  readonly condition?: string;
}

export interface CronTrigger {
  readonly kind: "cron";
  readonly cron: string;
  readonly runOnStart?: boolean;
}

export type DurableTrigger = EventTrigger | CronTrigger;

export interface DurableStep {
  run<T>(
    id: string,
    fn: () => Promise<T> | T,
    options?: StepOptions,
  ): Promise<T>;
  sleep(id: string, ms: number): Promise<void>;
  /**
   * The payload `sendEvent` delivered to this run under `options.event`, or
   * `null` once `options.timeoutMs` passes; a timeout never throws.
   */
  waitForEvent<T extends object>(
    id: string,
    options: WaitForEventOptions,
  ): Promise<T | null>;
}

export interface DurableJobContext<TInput> {
  readonly input: TInput;
  readonly jobName: string;
  /** This run's id: hand it to whatever calls `sendEvent` back. */
  readonly runId: string;
  readonly step: DurableStep;
}

export interface DurableJob<TInput> {
  readonly name: string;
  // What starts this job: a mix of event and cron triggers. Omitted means the
  // job's own name is its implicit event trigger, matching today's run()
  // behaviour.
  readonly triggers?: readonly DurableTrigger[];
  handler(ctx: DurableJobContext<TInput>): Promise<void>;
}

// TInput is contravariant (handler input only), so `never` is a safe stand-in
// wherever a heterogeneous set of jobs needs one shared element type.
export type AnyDurableJob = DurableJob<never>;

export interface RunJobOptions {
  dedupeKey?: string;
}

export interface DispatchResult {
  // Whether a run actually started, not just whether the dispatch call
  // succeeded - a target with no matching trigger accepts the call and starts
  // nothing.
  readonly started: boolean;
  // The target executor is suspended: the call was accepted but nothing runs
  // or ever will until it's resumed. run() throws on this; dispatch() surfaces
  // it instead so a caller with its own retry/redeliver policy can decide.
  readonly suspended?: boolean;
}

export interface DurableExecutor {
  readonly kind: ExecutionKind;
  // Registers one or more job definitions as long-running workers - typically
  // called once at process boot with every job this process serves, so a
  // cron-triggered job starts firing without ever being run() by anything.
  // Idempotent: a job already registered under the same name is left alone.
  register(jobs: readonly AnyDurableJob[]): void;
  // Runs a job now: registers it if needed, then dispatches an event named
  // after the job carrying `input` as its data. For inProcessExecutor this
  // executes the handler synchronously in the calling process; for
  // cloudflareWorkflowsExecutor it starts a Workflow instance, which runs
  // outside this process.
  run<TInput>(
    job: DurableJob<TInput>,
    input: TInput,
    options?: RunJobOptions,
  ): Promise<void>;
  // Sends an event to trigger a workflow already registered somewhere -
  // possibly a different process, possibly one that registered at boot and
  // has been running ever since - without registering or connecting locally.
  // The event name need not be a job name known to this executor at all.
  dispatch(
    eventName: string,
    data: unknown,
    options?: RunJobOptions,
  ): Promise<DispatchResult>;
  // Wakes the run's `step.waitForEvent` for `event` with `payload`. An event
  // sent before the run reaches the wait is held for it.
  sendEvent(input: SendEventInput): Promise<void>;
}
