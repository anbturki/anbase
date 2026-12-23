import type {
  AnyDurableJob,
  DispatchResult,
  DurableExecutor,
  DurableJob,
  DurableTrigger,
} from "../durable-executor-port";
import { assertStepOptions, type StepOptions } from "../step-options";
import { assertSendEventInput, type SendEventInput } from "../wait-for-event";
import {
  InProcessEventBus,
  type InProcessEventLimits,
} from "./in-process-events";
import { InProcessStep } from "./in-process-step";

export interface InProcessExecutorOptions
  extends Partial<InProcessEventLimits> {
  /** Every step's options, under the step's own: the step's value wins, key by key. */
  defaultStepOptions?: StepOptions;
}

export const IN_PROCESS_DEFAULTS = {
  maxBufferedEvents: 16,
  maxDedupeKeys: 1_000,
} as const satisfies InProcessEventLimits;

function resolveLimits(
  options: InProcessExecutorOptions,
): InProcessEventLimits {
  const limits = {
    maxBufferedEvents:
      options.maxBufferedEvents ?? IN_PROCESS_DEFAULTS.maxBufferedEvents,
    maxDedupeKeys: options.maxDedupeKeys ?? IN_PROCESS_DEFAULTS.maxDedupeKeys,
  };
  for (const [name, value] of Object.entries(limits)) {
    if (Number.isInteger(value) && value >= 1) continue;
    throw new RangeError(
      `inProcessExecutor: ${name} must be a whole number from 1, got ${value}.`,
    );
  }
  return limits;
}

interface RegisteredJob {
  readonly name: string;
  readonly triggers: readonly DurableTrigger[] | undefined;
  invoke(data: unknown): Promise<void>;
}

class InProcessExecutor implements DurableExecutor {
  readonly kind = "in_process" as const;
  private readonly jobs = new Map<string, RegisteredJob>();
  private readonly events: InProcessEventBus;

  constructor(
    private readonly defaultStepOptions: StepOptions,
    limits: InProcessEventLimits,
  ) {
    this.events = new InProcessEventBus(limits);
  }

  register(jobs: readonly AnyDurableJob[]): void {
    for (const job of jobs) this.registerOne(job);
  }

  // `dedupeKey` is accepted and ignored: with no journal there is nothing to
  // collapse a repeat into. A caller that needs dedupe needs its own (e.g. a
  // partial-unique index at the write path), which is why this is not a throw.
  async run<TInput>(job: DurableJob<TInput>, input: TInput): Promise<void> {
    this.registerOne(job);
    await this.execute(job, input);
  }

  async sendEvent(input: SendEventInput): Promise<void> {
    assertSendEventInput(input);
    this.events.send(input.runId, input.event, input.payload, input.dedupeKey);
  }

  // A new run id per invocation; its waiters and early events go once the
  // handler settles, so a finished run holds no memory.
  private async execute<TInput>(
    job: DurableJob<TInput>,
    input: TInput,
  ): Promise<void> {
    const runId = crypto.randomUUID();
    this.events.open(runId);
    try {
      await job.handler({
        input,
        jobName: job.name,
        runId,
        step: new InProcessStep(this.defaultStepOptions, {
          runId,
          events: this.events,
        }),
      });
    } finally {
      this.events.close(runId);
    }
  }

  async dispatch(eventName: string, data: unknown): Promise<DispatchResult> {
    const registered = this.findJobForEvent(eventName);
    if (!registered) {
      throw new Error(
        `inProcessExecutor has no job registered for event "${eventName}" - there is no separate worker process to fall back to, so register() the job first.`,
      );
    }
    await registered.invoke(data);
    return { started: true };
  }

  private registerOne<TInput>(job: DurableJob<TInput>): void {
    const cronTrigger = job.triggers?.find(
      (trigger) => trigger.kind === "cron",
    );
    if (cronTrigger) {
      throw new Error(
        `inProcessExecutor cannot register "${job.name}": it declares a cron trigger, and there is nothing to fire it on a schedule in-process. Use cloudflareWorkflowsExecutor for a job with a cron trigger.`,
      );
    }
    if (this.jobs.has(job.name)) return;
    this.jobs.set(job.name, {
      name: job.name,
      triggers: job.triggers,
      // Dispatching by runtime event name across heterogeneously-typed
      // jobs is inherently dynamic - the event data is supplied at runtime
      // with no static proof it matches.
      invoke: (data) => this.execute(job, data as TInput),
    });
  }

  private findJobForEvent(eventName: string): RegisteredJob | undefined {
    const byName = this.jobs.get(eventName);
    if (byName) return byName;
    for (const registered of this.jobs.values()) {
      const matches = registered.triggers?.some(
        (trigger) => trigger.kind === "event" && trigger.event === eventName,
      );
      if (matches) return registered;
    }
    return undefined;
  }
}

export function inProcessExecutor(
  options: InProcessExecutorOptions = {},
): DurableExecutor {
  const defaults = options.defaultStepOptions ?? {};
  assertStepOptions(defaults);
  return new InProcessExecutor(defaults, resolveLimits(options));
}
