import type {
  AnyDurableJob,
  DispatchResult,
  DurableExecutor,
  DurableJob,
  RunJobOptions,
} from "../durable-executor-port";
import { assertSendEventInput, type SendEventInput } from "../wait-for-event";

export {
  type RunDurableJobOptions,
  runDurableJob,
  workflowSchedules,
} from "./cloudflare-workflows-entrypoint";
export {
  isWorkflowTimeout,
  type StepScope,
  type WaitTimeoutMatcher,
  type WorkflowStepConfigLike,
  type WorkflowStepEventLike,
  type WorkflowStepLike,
} from "./cloudflare-workflows-step";

/** What every instance of the consumer's Workflow receives as `event.payload`. */
export interface WorkflowJobParams {
  readonly event: string;
  readonly data: unknown;
}

// Structural slices of Cloudflare's Workflow binding and WorkflowEntrypoint
// arguments, so this package never imports @cloudflare/workers-types.
export interface WorkflowBindingLike {
  create(options: { id: string; params: WorkflowJobParams }): Promise<unknown>;
  get(id: string): Promise<WorkflowInstanceLike>;
}

/** The slice of Cloudflare's `WorkflowInstance` sendEvent calls. */
export interface WorkflowInstanceLike {
  sendEvent(event: { type: string; payload: unknown }): Promise<void>;
}

export interface WorkflowEventLike {
  readonly payload: unknown;
  readonly instanceId: string;
  readonly schedule?: { readonly cron: string };
}

export interface CloudflareWorkflowsExecutorOptions {
  workflow: WorkflowBindingLike;
}

function assertRegistrable(job: AnyDurableJob): void {
  for (const trigger of job.triggers ?? []) {
    if (trigger.kind === "event" && trigger.condition !== undefined) {
      throw new Error(
        `cloudflareWorkflowsExecutor cannot register "${job.name}": event trigger conditions are not supported on Workflows.`,
      );
    }
    if (trigger.kind === "cron" && trigger.runOnStart) {
      throw new Error(
        `cloudflareWorkflowsExecutor cannot register "${job.name}": runOnStart has no Workflows equivalent.`,
      );
    }
  }
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

// A dedupe key can hold characters an instance id rejects
// (^[a-zA-Z0-9_][a-zA-Z0-9-_]*$, 100 max), so it is hashed.
async function instanceId(
  eventName: string,
  options: RunJobOptions | undefined,
): Promise<string> {
  if (options?.dedupeKey === undefined) return crypto.randomUUID();
  return sha256Hex(`${eventName}:${options.dedupeKey}`);
}

class CloudflareWorkflowsExecutor implements DurableExecutor {
  readonly kind = "cloudflare_workflows" as const;

  constructor(private readonly workflow: WorkflowBindingLike) {}

  // Workflows are bound in wrangler config, not subscribed at runtime, so
  // registering only validates; cron schedules come from workflowSchedules().
  register(jobs: readonly AnyDurableJob[]): void {
    for (const job of jobs) assertRegistrable(job);
  }

  async run<TInput>(
    job: DurableJob<TInput>,
    input: TInput,
    options?: RunJobOptions,
  ): Promise<void> {
    this.register([job]);
    await this.dispatch(job.name, input, options);
  }

  async dispatch(
    eventName: string,
    data: unknown,
    options?: RunJobOptions,
  ): Promise<DispatchResult> {
    const id = await instanceId(eventName, options);
    try {
      await this.workflow.create({ id, params: { event: eventName, data } });
      return { started: true };
    } catch (error) {
      // create throws on an id already in use; whether that is what happened
      // is only knowable by asking for the instance.
      if (options?.dedupeKey !== undefined && (await this.exists(id))) {
        return { started: false };
      }
      throw error;
    }
  }

  // Workflows throws for an instance that is not running or has errored,
  // and holds an event sent before the wait for it is reached.
  async sendEvent(input: SendEventInput): Promise<void> {
    assertSendEventInput(input);
    const instance = await this.workflow.get(input.runId);
    await instance.sendEvent({ type: input.event, payload: input.payload });
  }

  private async exists(id: string): Promise<boolean> {
    try {
      await this.workflow.get(id);
      return true;
    } catch {
      return false;
    }
  }
}

export function cloudflareWorkflowsExecutor(
  options: CloudflareWorkflowsExecutorOptions,
): DurableExecutor {
  return new CloudflareWorkflowsExecutor(options.workflow);
}
