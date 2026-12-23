import type { AnyDurableJob, DurableJob } from "../durable-executor-port";
import { assertStepOptions, type StepOptions } from "../step-options";
import type {
  WorkflowEventLike,
  WorkflowJobParams,
} from "./cloudflare-workflows";
import {
  type StepScope,
  type WaitTimeoutMatcher,
  WorkflowStep,
  type WorkflowStepLike,
} from "./cloudflare-workflows-step";

function isJobParams(payload: unknown): payload is WorkflowJobParams {
  return (
    typeof payload === "object" &&
    payload !== null &&
    "event" in payload &&
    typeof payload.event === "string"
  );
}

function jobsForEvent(
  jobs: readonly AnyDurableJob[],
  eventName: string,
): AnyDurableJob[] {
  const byName = jobs.find((job) => job.name === eventName);
  if (byName) return [byName];
  return jobs.filter((job) =>
    job.triggers?.some(
      (trigger) => trigger.kind === "event" && trigger.event === eventName,
    ),
  );
}

function jobsForCron(
  jobs: readonly AnyDurableJob[],
  cron: string,
): AnyDurableJob[] {
  return jobs.filter((job) =>
    job.triggers?.some(
      (trigger) => trigger.kind === "cron" && trigger.cron === cron,
    ),
  );
}

interface StepSettings {
  readonly defaults: StepOptions;
  readonly scope: StepScope | undefined;
  readonly isWaitTimeout: WaitTimeoutMatcher | undefined;
  readonly runId: string;
}

async function invoke(
  job: AnyDurableJob,
  input: unknown,
  step: WorkflowStepLike,
  settings: StepSettings,
): Promise<void> {
  // Same runtime trust boundary as the other adapters: the payload was typed
  // by whoever dispatched it, with no static proof it matches this job.
  await (job as DurableJob<unknown>).handler({
    input,
    jobName: job.name,
    runId: settings.runId,
    step: new WorkflowStep(
      step,
      job.name,
      settings.defaults,
      settings.scope,
      settings.isWaitTimeout,
    ),
  });
}

/** The Workflow runs the steps, so its entrypoint, not the executor, takes the step settings. */
export interface RunDurableJobOptions {
  /** Every step's options, under the step's own: the step's value wins, key by key. */
  defaultStepOptions?: StepOptions;
  /**
   * Wraps every step callback. Pass the scope the run opened (bindings, a
   * per-call database), since a step callback may be called outside the
   * run's own async context.
   */
  aroundStep?: StepScope;
  /**
   * Which error a `waitForEvent` timeout throws, turned into `null`; any
   * other error fails the step. Default: `isWorkflowTimeout`.
   */
  isWaitTimeout?: WaitTimeoutMatcher;
}

/**
 * The body of the consumer's Workflow class:
 *
 * ```ts
 * export class Jobs extends WorkflowEntrypoint<Env> {
 *   run(event: WorkflowEvent<unknown>, step: WorkflowStep) {
 *     return runDurableJob(JOBS, event, step);
 *   }
 * }
 * ```
 *
 * A scheduled instance runs every job whose cron trigger matches the
 * schedule that fired, in order; any other instance runs the job its
 * `{ event, data }` payload names. Step results must be serializable.
 * Every job sees the instance id as its `runId`.
 */
export async function runDurableJob(
  jobs: readonly AnyDurableJob[],
  event: WorkflowEventLike,
  step: WorkflowStepLike,
  options: RunDurableJobOptions = {},
): Promise<void> {
  const defaults = options.defaultStepOptions ?? {};
  assertStepOptions(defaults);
  const settings: StepSettings = {
    defaults,
    scope: options.aroundStep,
    isWaitTimeout: options.isWaitTimeout,
    runId: event.instanceId,
  };
  if (event.schedule) {
    for (const job of jobsForCron(jobs, event.schedule.cron)) {
      await invoke(job, undefined, step, settings);
    }
    return;
  }
  if (!isJobParams(event.payload)) {
    throw new Error(
      "runDurableJob: the instance payload is not { event, data } - create instances through cloudflareWorkflowsExecutor.",
    );
  }
  const matched = jobsForEvent(jobs, event.payload.event);
  if (!matched.length) {
    throw new Error(
      `runDurableJob: no job handles event "${event.payload.event}".`,
    );
  }
  for (const job of matched) {
    await invoke(job, event.payload.data, step, settings);
  }
}

/** The cron expressions to list under the Workflow's `schedules` in wrangler config. */
export function workflowSchedules(jobs: readonly AnyDurableJob[]): string[] {
  const crons = jobs.flatMap((job) =>
    (job.triggers ?? []).flatMap((trigger) =>
      trigger.kind === "cron" ? [trigger.cron] : [],
    ),
  );
  return [...new Set(crons)];
}
