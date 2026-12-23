---
name: anbase-durable
description: Use `@anbase/durable` to run a named background job through a replay-safe step API (`step.run`, `step.sleep`), register a cron-scheduled worker, or dispatch an event to a workflow already registered elsewhere - instead of hand-rolling a job queue, a cron handler, raw Cloudflare Workflows `step.do` calls, or ad hoc setTimeout-based retry logic. Load when asked to "run a durable job", "background job with steps", "recurring/cron job", "trigger a workflow from a different process", "survive a restart mid-job", "wait for an event", "wait until a container or webhook reports back", "pause a job until something happens", "idempotent step", "dedupe a job send", or when wiring Cloudflare Workflows (a Worker backend, "durable jobs on Workers") into a project. Also load before writing a bespoke in-memory job runner for tests - the in-process adapter already exists and is zero-dependency.
---

# @anbase/durable

A durable job-execution port: register jobs as long-running workers, run one
now, or dispatch an event to whichever worker is already listening - with
replay-safe steps, an in-process adapter for tests and local development, and
a Cloudflare Workflows adapter for production.

See the `anbase` skill for how to install it and how to propose changes.

## Port and adapters

- Port: `DurableExecutor` (`src/durable-executor-port.ts`) - `kind` (an `ExecutionKind`: `"in_process" | "cloudflare_workflows"`) plus four operations: `register(jobs)`, `run<TInput>(job, input, options?): Promise<void>`, `dispatch(eventName, data, options?): Promise<DispatchResult>`, and `sendEvent({ runId, event, payload, dedupeKey? }): Promise<void>`, which wakes a run waiting in `step.waitForEvent` (see "Waiting for an event").
- `DurableJob<TInput>` - `{ name: string; triggers?: readonly DurableTrigger[]; handler(ctx: DurableJobContext<TInput>): Promise<void> }`. `AnyDurableJob` (`DurableJob<never>`) is the type `register()` takes - a heterogeneous array of jobs erases each one's own `TInput`.
- `DurableTrigger` - `{ kind: "cron"; cron: string; runOnStart?: boolean } | { kind: "event"; event: string; condition?: string }` (`DURABLE_TRIGGER_KINDS` is the backing `as const` array). Omitted `triggers` means the job's own name is its implicit event trigger, which is what `run()` dispatches. Neither adapter evaluates `condition`: Workflows refuses to register a job that has one, and in process it is ignored.
- `DurableJobContext<TInput>` - `{ input, jobName, runId, step }`. `runId` is this run's id (the Workflow instance id, or a random UUID in process): hand it to whatever calls `sendEvent` back.
- `DurableStep` - the replay-safe step surface a job handler gets: `run<T>(id: string, fn: () => Promise<T> | T, options?: StepOptions): Promise<T>`, `sleep(id: string, ms: number): Promise<void>` and `waitForEvent<T extends object>(id: string, { event, timeoutMs }): Promise<T | null>`. `options` sets the step's retries and timeout, and a `NonRetryableStepError` fails it for good (see "Step retries, timeouts and permanent failures").
- `RunJobOptions` - `{ dedupeKey?: string }`, passed to both `run()` and `dispatch()`.
- `DispatchResult` - `{ started: boolean; suspended?: boolean }` - whether a run actually started, not just whether the call succeeded. `suspended` is for an adapter of your own whose engine can pause a target; neither built-in adapter sets it.
- Adapters (one file each under `src/adapters/`, per the hexagonal-by-default rule):
  - `inProcessExecutor(options?: InProcessExecutorOptions)` in `src/adapters/in-process.ts` - runs the handler in the calling process. `options` is `{ defaultStepOptions?, maxBufferedEvents?, maxDedupeKeys? }`; the two limits bound what a run holds for `waitForEvent` (see "Waiting for an event"), defaults in `IN_PROCESS_DEFAULTS`.
  - `cloudflareWorkflowsExecutor({ workflow })` in `src/adapters/cloudflare-workflows.ts` - durable jobs on Cloudflare Workers, where the in-process one cannot be relied on (no long-lived process). `workflow` is the consumer's Workflow binding (`WorkflowBindingLike`: `create`, and `get` returning a `WorkflowInstanceLike` with `sendEvent`); this package never imports `@cloudflare/workers-types`. Two more exports make up the consumer side:
    - `runDurableJob(jobs, event, step, options?: RunDurableJobOptions)` - the whole body of the consumer's one Workflow class. It routes a scheduled instance by `event.schedule.cron` (every job with that cron, in order) and any other instance by its `{ event, data }` payload (a job named after the event, else every job with a matching event trigger). `options` is `{ defaultStepOptions?, aroundStep?, isWaitTimeout? }` (`isWaitTimeout`: see "Waiting for an event"): `aroundStep: StepScope` (`<T>(callback: () => Promise<T>) => Promise<T>`) wraps every step callback. Pass the scope the run opened: a step callback runs outside the run's `AsyncLocalStorage` context (checked under `wrangler dev` 4.143.1: a value the run set was gone inside both `step.do` forms without it, and present with it), so a per-call database or binding read inside a step needs it re-entered.
    - `workflowSchedules(jobs)` - the cron expressions to list under the Workflow's `schedules` in wrangler config. Workflows are bound in config, not subscribed at runtime, so `register()` here only validates: it rejects an event trigger `condition` and `runOnStart`, which have no Workflows equivalent.
    ```ts
    export class Jobs extends WorkflowEntrypoint<Env> {
      run(event: WorkflowEvent<unknown>, step: WorkflowStep) {
        return runDurableJob(JOBS, event, step);
      }
    }
    const executor = cloudflareWorkflowsExecutor({ workflow: env.JOBS });
    ```
    Differences from the in-process adapter: `dedupeKey` becomes the instance id (SHA-256 of event and key, since ids only allow `[a-zA-Z0-9_-]`, max 100), and a repeat returns `started: false`, detected by asking the binding for that id after `create` refuses it. Step ids are namespaced `${job}/${id}` and memoized per run, so a repeated id returns the first result as in-process does (Workflows itself would run a repeated name as a new step). Step results must be serializable (max 1 MiB), and creation is rate limited (100/s per workflow).

- `createRequestScopedExecutor({ resolve, fallback })` in `src/scoped-executor.ts` - a `DurableExecutor` that picks the real one per call: `resolve()` returns the executor for this call (a `cloudflareWorkflowsExecutor` over the Worker's binding inside a Worker call) or `undefined`, and every call it answers `undefined` for goes to `fallback()`, built lazily once (an `inProcessExecutor` under Bun or in tests). `kind`, `register`, `run`, `dispatch` and `sendEvent` all go to the executor chosen for that call. Use it where one module is imported by both a Bun entry and a Worker entry, since a Workflow binding exists only inside a Worker call:

    ```ts
    import { cloudflareWorkflowsExecutor, createRequestScopedExecutor, inProcessExecutor } from "@anbase/durable";
    import { currentWorkerContext, workerEnv } from "@anbase/elysia";

    export const durable = createRequestScopedExecutor({
      resolve: () => {
        if (currentWorkerContext() === undefined) return undefined;
        return cloudflareWorkflowsExecutor({ workflow: workerEnv<Env>().JOBS });
      },
      fallback: () => inProcessExecutor(),
    });

    await durable.run(reportJob, { id }); // a Workflow instance on Workers, inline on Bun
    ```

    The CLI's `backend-workers.workflows` answer generates exactly this (see `anbase-cli`, "Durable jobs on Cloudflare Workflows"). Prefer `run(job, input)` over `dispatch(event)` with it: the in-process fallback only knows jobs `register`ed or `run` in that process, and refuses to register a cron job.

All of the above are re-exported from `src/index.ts`.

## Extension points

Change what starting a job does without forking the package or writing an
executor. Reach for the lowest rung that works (the contract every package
follows is in the `anbase-extend` skill):

| Need | Rung | Use |
|---|---|---|
| Another engine | adapter | any object implementing `DurableExecutor` |
| Refuse or rewrite a start, log or count job starts and events | hook | `beforeRun`, `afterRun`, `beforeDispatch`, `afterDispatch`, `beforeSendEvent`, `afterSendEvent`, `onError` |
| Replace or wrap a start (send one job elsewhere, add a dedupe key) | override | `run`, `dispatch`, `sendEvent`, each gets `next` |
| Wrap every step inside a Workflow run | `aroundStep` on `runDurableJob` | see "Port and adapters" |
| Ship a reusable bundle of the above | plugin | `plugins: [...]` |
| Anything else | eject | the `anbase-eject` skill |

`extendDurableExecutor(executor, extensions)` adds them around any
`DurableExecutor`, `createRequestScopedExecutor`'s included. With no
`extensions`, or ones that add nothing, it returns `executor` itself.
`register` and `kind` pass straight through.

```ts
import { extendDurableExecutor, inProcessExecutor } from "@anbase/durable";

const durable = extendDurableExecutor(inProcessExecutor(), {
  hooks: {
    beforeRun: (call, context) => logger.info({ job: call.job.name, kind: context.kind }, "job starting"),
    onError: (error, event) => logger.error({ op: event.op, phase: event.phase, err: error }, "job start failed"),
  },
  overrides: {
    run: (call, next) => next({ ...call, options: { dedupeKey: call.options?.dedupeKey ?? requestId() } }),
  },
});
```

| Point | Kind | Signature | Default | Effect |
|---|---|---|---|---|
| `beforeRun` | hook | `(call: DurableRunInput, context) => DurableRunInput \| void` | none | runs before `run(job, input, options)`; `call` is `{ job, input, options }`. Return a replacement, nothing to keep it, or throw a coded error to refuse |
| `afterRun` | hook | `(result: void, event: context & { input: DurableRunInput }) => void` | none | runs after `run` returned (in process: after the job finished); observes only |
| `beforeDispatch` | hook | `(call: DurableDispatchInput, context) => DurableDispatchInput \| void` | none | runs before `dispatch(eventName, data, options)`; `call` is `{ eventName, data, options }` |
| `afterDispatch` | hook | `(result: DispatchResult, event: context & { input }) => void` | none | runs after `dispatch` returned; `result.started` says whether a run started |
| `beforeSendEvent` | hook | `(input: SendEventInput, context) => SendEventInput \| void` | none | runs before `sendEvent` |
| `afterSendEvent` | hook | `(result: void, event: context & { input: SendEventInput }) => void` | none | runs after `sendEvent` returned |
| `onError` | hook | `(error, event: context & { op: "run" \| "dispatch" \| "sendEvent", phase: "before" \| "operation", input }) => void` | none | sees every failed call, a refusing before hook included; the original error is rethrown after it |
| `run` | override | `(call, next) => void` | the executor's `run` | replaces the start; `next(call)` runs the executor (or the override before this one) |
| `dispatch` | override | `(call, next) => DispatchResult` | the executor's `dispatch` | replaces the dispatch the same way |
| `sendEvent` | override | `(input, next) => void` | the executor's `sendEvent` | replaces the send the same way |

The hook context is `{ kind }`, the executor's `ExecutionKind`, read when
each call starts (a request-scoped executor answers per call). Plugins
(`DurablePlugin`: `id`, optional `requires`, `hooks`, `overrides`) run in
list order before the caller's own hooks; the caller's own override is
outermost. Errors carry a stable `code`: `HOOK_FAILED` (with
`operationCompleted: true` from an after hook: the job was started, so do
not start it again), and `PLUGIN_DUPLICATE`, `PLUGIN_REQUIRES`,
`INVALID_PLUGIN_ID`, `UNKNOWN_EXTENSION_POINT` when the executor is built.
Exported for listing them: `DURABLE_HOOK_POINTS`, `DURABLE_OVERRIDE_POINTS`,
`DURABLE_OPERATIONS` and `DURABLE_EXTENSION_POINTS`.

Adopting it: `bun update @anbase/durable`; `@anbase/extend` comes with it as
a peer dependency. Nothing changes until something passes extensions. In a
generated backend, wrap the `durable` export of `src/lib/durable.ts`.

Gotchas:

- Hooks run where `run` is called, not inside the job: on Workflows,
  `afterRun` fires once the run is accepted, not when it finishes.
  For per-step behaviour use `runDurableJob`'s `aroundStep`.
- A `beforeRun` that swaps `call.input` for another shape is not type
  checked against the job: keep the job's input type.
- `aroundStep` and `isWaitTimeout` (options of `runDurableJob`) predate this
  contract and stay as they are.

## Step retries, timeouts and permanent failures

Pass `StepOptions` as the third argument of `step.run` to set how a step retries, and throw `NonRetryableStepError` from inside a step when retrying cannot help (bad input, a record that no longer exists). Without it, a permanent failure is retried as often as the executor's policy allows (5 times on Cloudflare Workflows by default), and returning early instead of throwing hides the failure from the executor's run status.

```ts
import { NonRetryableStepError, type DurableJob } from "@anbase/durable";

const syncInvoice: DurableJob<{ invoiceId: string }> = {
  name: "sync-invoice",
  handler: async ({ input, step }) => {
    const invoice = await step.run(
      "load",
      async () => {
        const found = await findInvoice(input.invoiceId);
        if (!found) throw new NonRetryableStepError(`invoice ${input.invoiceId} does not exist`);
        return found;
      },
      { retries: { limit: 3, delayMs: 2_000, backoff: "exponential" }, timeoutMs: 30_000 },
    );
    await step.run("push", () => pushToLedger(invoice), { retries: { limit: 10, delayMs: 5_000 } });
  },
};
```

| Option | Type | Default | Effect |
|---|---|---|---|
| `retries` | `{ limit, delayMs, backoff?, maxDelayMs? }` | omitted: the executor's own policy (in-process: no retry; Workflows: 5 retries, 10 s, exponential) | overrides the policy for this step |
| `retries.limit` | whole number, 0 to 10,000 (`MAX_STEP_RETRIES`, Cloudflare Workflows' limit per step) | - | retries after the first attempt: `2` runs the step at most three times |
| `retries.delayMs` | whole number of ms, 0 or more | - | the wait before the first retry |
| `retries.backoff` | `STEP_BACKOFFS`: `constant`, `linear`, `exponential` | `exponential` (`DEFAULT_STEP_BACKOFF`) | how the wait grows: retry `n` waits `delayMs`, `delayMs * n`, or `delayMs * 2^(n-1)` |
| `retries.maxDelayMs` | whole number of ms, 1 or more | omitted: uncapped | caps the computed wait, so `linear`/`exponential` cannot grow without limit |
| `timeoutMs` | whole number of ms, 1 or more | omitted: no limit (Workflows: its own 10 minutes) | per attempt: an attempt still running after it fails with `StepTimeoutError` (`stepId`, `timeoutMs`) and may be retried |

How each executor applies them:

| | `retries` | `timeoutMs` | `NonRetryableStepError` |
|---|---|---|---|
| `inProcessExecutor` | a local retry loop, waiting with `setTimeout` | the attempt races a timer | stops the loop; `step.run` rejects with it |
| `cloudflareWorkflowsExecutor` | `step.do(name, { retries: { limit, delay: delayMs, backoff } }, fn)` - with `maxDelayMs` set, `delay` is a function computing the capped wait instead, with `backoff: "constant"` forced: Workflows' own engine multiplies whatever a delay function returns by `backoff` (`calcRetryDuration`), so the already-capped value must go in as `constant` or the engine re-applies growth on top of it | `step.do`'s `timeout` | recorded as the step's result, so Workflows does not retry it, then thrown from `step.run`; uncaught, the instance ends `Errored` |

- Invalid options throw a `RangeError` before the step runs: `step options: retries.limit must be a whole number from 0 to 10000, got -1.`
- In process, a computed wait is capped at 2^31 - 1 ms (about 24.8 days): `setTimeout` runs a longer delay after 1 ms instead (Node's timers docs; Bun does the same with a `TimeoutOverflowWarning`).
- A timed-out attempt's own work is not cancelled (a promise cannot be stopped); make the step safe to run again.
- Set `retries.maxDelayMs` to cap `linear`/`exponential` growth yourself: omitted, neither executor caps it.
- On Workflows, a `NonRetryableStepError` step shows as completed in the dashboard (its output holds the message), and the instance errors when `step.run` rejects. With both executors, `try`/`catch` around `step.run` catches it and the job goes on.
- A repeated step id returns the first result whatever options the repeat passes.

### Defaults for every step

Give the executor `defaultStepOptions` to set a policy for every step, and pass per-step options only where a step differs. Per-step values win key by key: a step's `retries` replaces the default's `limit` and `delayMs` and keeps its `backoff` unless the step sets one; a step's `timeoutMs` replaces the default's. A step cannot clear a default: it can only set another value (a large `timeoutMs`, `retries.limit: 0`), since a key it leaves out takes the default. Invalid defaults throw the same `RangeError` when the executor is made (`inProcessExecutor`) or when `runDurableJob` starts, before any job runs. Omitted, every executor behaves as without it.

| Executor | Where the defaults go |
|---|---|
| `inProcessExecutor` | `inProcessExecutor({ defaultStepOptions })` |
| Cloudflare Workflows | `runDurableJob(JOBS, event, step, { defaultStepOptions })` in the Workflow class: the Workflow runs the steps, `cloudflareWorkflowsExecutor` only starts instances |

```ts
const executor = inProcessExecutor({
  defaultStepOptions: { retries: { limit: 3, delayMs: 1_000 }, timeoutMs: 60_000 },
});
// in a handler: this step uses limit 0 and keeps timeoutMs 60_000
await step.run("charge", () => charge(input), { retries: { limit: 0, delayMs: 0 } });
```

## Waiting for an event

Use `step.waitForEvent` when a job hands work to something outside it (a container, a webhook, a person approving) and must continue once that reports back. The job passes its `runId` along; the reporter calls `sendEvent` with it. Without this, a job polls with `step.run` + `step.sleep`, which burns steps (Workflows caps them per instance) and needs a store the reporter writes to.

```ts
import type { DurableJob } from "@anbase/durable";

interface Approval { readonly approved: boolean }

export const publishJob: DurableJob<{ postId: string }> = {
  name: "publish-post",
  async handler({ input, runId, step }) {
    await step.run("ask", () => requestApproval(input.postId, runId));
    const answer = await step.waitForEvent<Approval>("approval", {
      event: "post-approved",
      timeoutMs: 3 * 24 * 60 * 60 * 1000,
    });
    if (answer === null) return; // nobody answered in three days
    if (answer.approved) await step.run("publish", () => publish(input.postId));
  },
};

// Wherever the answer arrives (a route, a webhook, a container's outbound handler):
await durable.sendEvent({ runId, event: "post-approved", payload: { approved: true } });
```

| Option | Type | Default | Effect |
|---|---|---|---|
| `event` | letters, digits, `-` and `_`, starting with a letter, digit or `_`, at most 100 characters (`EVENT_NAME_PATTERN`, `MAX_EVENT_NAME_LENGTH`) | required | the event name the wait matches; Cloudflare's rule, applied by every executor |
| `timeoutMs` | whole ms from 1,000 to 31,536,000,000 (`MIN_WAIT_FOR_EVENT_MS`, `MAX_WAIT_FOR_EVENT_MS`: 1 s to 365 days) | required | after it the wait resolves `null`; it never throws on a timeout |
| `sendEvent` `runId` | the waiting run's `runId` | required | the run to wake |
| `sendEvent` `payload` | an object | required | what the wait resolves to |
| `sendEvent` `dedupeKey` | string | none | drops a repeat with the same key sent to the same run (the key is scoped to `runId`, so two runs never collide): in process for the life of the run; Workflows has no dedupe and ignores it |

In process, each run holds at most `maxBufferedEvents` (default 16, `IN_PROCESS_DEFAULTS`) events per event name sent before their wait (past it, `sendEvent` throws `EventBufferFullError` with `runId`, `event` and `limit`, and records no dedupe key, so a retry is not dropped as a repeat) and remembers at most `maxDedupeKeys` (default 1,000) dedupe keys (the oldest is forgotten past it); a value below 1 throws when the executor is made.

Invalid values throw a `RangeError` before anything waits or sends (`waitForEvent: timeoutMs must be a whole number from 1000 to 31536000000, got 500.`). A repeated `id` in one run returns the first result without waiting again, as `step.run` does.

How each executor does it:

| | Cloudflare Workflows | In process |
|---|---|---|
| `runId` | `event.instanceId` | `crypto.randomUUID()` per run |
| The wait | `step.waitForEvent("<job>/<id>", { type: event, timeout })`; the event type is not prefixed | a waiter in the executor's memory, raced with a timer (chained past 2^31 - 1 ms) |
| `sendEvent` | `(await workflow.get(runId)).sendEvent({ type: event, payload })` | wakes the waiter, or holds the event for the run |
| Timeout | the thrown timeout is caught and turned into `null`; any other error fails the step | the timer resolves `null` |
| Event sent before the wait | held by Workflows for the instance | held until the run ends |
| Survives a restart | yes: the instance waits without counting against concurrency | no: waiters and held events live in memory |
| A run that is not running | `sendEvent` throws (the instance ended or errored) | `sendEvent` throws `no running job has run id <id>` |

`runDurableJob(..., { isWaitTimeout })` takes a `WaitTimeoutMatcher` (`(error: unknown) => boolean`) for the Workflows timeout; both it and `isWorkflowTimeout` are exported from the package, so a matcher can add to the default: `isWaitTimeout: (error) => isWorkflowTimeout(error) || isMyTimeout(error)`. An event whose payload is not an object fails the step whatever the matcher says. The default, `isWorkflowTimeout`, matches an error named `WorkflowTimeoutError` or a message starting `Execution timed out after` (with or without the `WorkflowTimeoutError: ` prefix an RPC boundary adds), which is what the local Workflows runtime throws. Pass your own if production throws something else; until then a wait that times out in production with an unmatched error fails the step instead of resolving `null`.

### Not verified

These are open and documented, not guessed:

- The error Cloudflare throws in production when a wait times out (the local runtime's is `WorkflowTimeoutError`); see `isWaitTimeout` above.
- Whether Workflows keeps a second event of the same type (a reporter that retries) after a wait consumed the first, and for how long. Treat the first event as final.

### Gotchas

- In process, `inProcessExecutor().run(job)` awaits the whole handler, so a caller that awaits `run` and then calls `sendEvent` waits for the timeout: send from somewhere concurrent (another request, a container, a test that does not await `run` first).
- A Workflows cron instance runs every matching job in one instance, and the event buffer is per instance: two jobs there waiting on one event name share it. Give each wait its own event name.
- Under `wrangler dev`, keep wait timeout tests in process: short Workflow timers in vitest-pool-workers can freeze the test isolate (workers-sdk#16056), and catching a timeout can log a false "Worker code had hung" in production (workerd#6925).

### Adopting it

- A custom `DurableExecutor` (a test double, your own adapter) must add `sendEvent`.
- Code constructing a `WorkflowEventLike` (tests) must pass `instanceId`; a `WorkflowStepLike` fake must add `waitForEvent`; a `WorkflowBindingLike` fake's `get` must return `{ sendEvent }`. Cloudflare's own `WorkflowEvent`, `WorkflowStep` and `Workflow` binding already have all three.
- Nothing changes for jobs that do not wait.

## Checkpoint and resume for long jobs

A job running on a machine that can be stopped (a container evicted with SIGTERM, a deploy) should not start over. There is no runner for this in the package, because what a checkpoint is depends on the work; the pattern is:

1. The job writes progress to storage it owns (an R2 or S3 object under the run's key, a database row) after each unit of work, small enough to lose.
2. On start it reads that checkpoint and skips what is done.
3. It reports once, at the end, with `sendEvent`; the waiting step treats the first report as final.
4. The waiting job retries the start (`step.run` around the start, which an executor retries) only for a container that ended without reporting, and gives up at `timeoutMs`.

With the `backend-workers` container answers (see `anbase-cli`, "Cloudflare Containers for jobs"), steps 3 and 4 are generated: `run<Class>Job` starts the container and waits for its report.

## register(), run(), and dispatch() are three different operations

- **`register(jobs)`** - registers job definitions as long-running workers. Call it once at process boot with every job this process serves (one array, handed over once, not per job). Idempotent per job name. On Workflows it only validates: a Workflow is bound in wrangler config, so a cron job's schedule comes from `workflowSchedules(jobs)` listed there, and `runDurableJob` receives the jobs. In process it rejects a job with a `cron` trigger.
- **`run(job, input, options?)`** - the single-process convenience: registers the job if needed, then dispatches an event named after the job.
- **`dispatch(eventName, data, options?)`** - sends an event to start whatever job listens for it. On Workflows it creates an instance, and the Workflow class picks the job, so the calling code need not know the job at all. In process there is no separate worker: it throws when no registered job matches.

## The adapters are not interchangeable

- **`inProcessExecutor()`** - zero dependencies. `step.run` memoizes **within one execution only** via an in-memory `Map` (no journal, no cross-restart replay); `step.sleep` is a plain `setTimeout`. The right default for tests and local development. A job body that must survive a process restart cannot rely on `sleep` here - it needs to persist its own progress, or run on Cloudflare Workflows.
- **`cloudflareWorkflowsExecutor({ workflow })`** - tested here against a fake binding and fake `step` (`tests/cloudflare-workflows.test.ts`), shaped from `@cloudflare/workers-types` and Cloudflare's Workflows docs. The test suite does not run it on a live Workflow, so try your own jobs under `wrangler dev` before depending on it. One behaviour it deliberately does not rely on: the docs say `createBatch` skips an id already in use while the type definitions say it throws, so the adapter uses `create` and checks `get(id)` instead.

## Usage

In process:

```ts
import { inProcessExecutor } from "@anbase/durable";
import type { DurableJob } from "@anbase/durable";

const job: DurableJob<undefined> = {
  name: "memoize",
  handler: async (ctx) => {
    const first = await ctx.step.run("compute", () => {
      return 7;
    });
    const second = await ctx.step.run("compute", () => {
      // not called again - "compute" is already memoized for this run
      return 7;
    });
  },
};

await inProcessExecutor().run(job, undefined);
```

On Cloudflare Workflows, one Workflow class runs every job, and the Worker
starts them through its binding:

```ts
import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import { cloudflareWorkflowsExecutor, runDurableJob } from "@anbase/durable";
import type { DurableJob } from "@anbase/durable";

const sendWelcomeEmail: DurableJob<{ userId: string }> = {
  name: "send-welcome-email",
  handler: async (ctx) => {
    await ctx.step.run("send", () => sendEmail(ctx.input.userId));
    await ctx.step.sleep("wait-a-day", 24 * 60 * 60 * 1000);
    await ctx.step.run("follow-up", () => sendFollowUp(ctx.input.userId));
  },
};

const JOBS = [sendWelcomeEmail];

export class Jobs extends WorkflowEntrypoint<Env> {
  run(event: WorkflowEvent<unknown>, step: WorkflowStep) {
    return runDurableJob(JOBS, event, step);
  }
}

// In a request handler, where `env` holds the Workflow binding:
const executor = cloudflareWorkflowsExecutor({ workflow: env.JOBS });
await executor.run(sendWelcomeEmail, { userId: "u_1" }, { dedupeKey: "u_1" });
```

A cron-scheduled job - no `run()` call ever needed. The Workflow's
`schedules` in wrangler config start it, and `runDurableJob` routes the
scheduled instance to every job with that cron:

```ts
import { workflowSchedules } from "@anbase/durable";
import type { DurableJob } from "@anbase/durable";

const ratesSync: DurableJob<undefined> = {
  name: "rates-sync",
  triggers: [{ kind: "cron", cron: "0 3 * * 1" }, { kind: "event", event: "rates.sync" }],
  handler: async (ctx) => {
    await ctx.step.run("fetch-and-store", () => syncRates());
  },
};

const JOBS = [sendWelcomeEmail, ratesSync];

workflowSchedules(JOBS); // ["0 3 * * 1"]: list these under the Workflow's `schedules`
```

Dispatching an event without importing the job that handles it (a request
handler that persists a row, then starts whatever listens for the event):

```ts
import { cloudflareWorkflowsExecutor } from "@anbase/durable";

const executor = cloudflareWorkflowsExecutor({ workflow: env.JOBS });

const result = await executor.dispatch(
  "support.request.created",
  { requestId: request.id },
  { dedupeKey: request.id },
);

if (!result.started) {
  // An instance for this event and dedupeKey already exists: nothing new ran.
}
```

`started: true` means the instance was created. When no job in the Workflow
class handles the event, that instance fails with `runDurableJob: no job
handles event "<name>".`

## Common mistakes

| Mistake | Why it's wrong | Fix |
|---|---|---|
| Passing `dedupeKey` to `inProcessExecutor().run()` and expecting deduping | The in-process adapter has no journal, so there is nothing to collapse a repeat into - the option is accepted and silently ignored | Dedupe at your own write path (e.g. a partial-unique index) when using the in-process adapter, or use `cloudflareWorkflowsExecutor`, which turns `dedupeKey` into the instance id |
| Assuming `inProcessExecutor`'s `step.sleep` survives a restart | It's a plain `setTimeout` - a process restart mid-sleep loses it entirely | Use `cloudflareWorkflowsExecutor` for any job that must survive a restart, or design the job to persist its own progress |
| Registering a second job under a name already used | `inProcessExecutor` keeps the first job registered under a name for `dispatch`, and `runDurableJob` runs the first job in the array with that name | Keep one `DurableJob` object per job name |
| Calling `run()` on a job that declares a `cron` trigger | On Workflows `run()` works, but it starts an extra instance on top of the schedule - probably not what you meant for a purely cron-driven job; in process it throws | List `workflowSchedules(jobs)` in wrangler config and never call `run()` for it |
| Giving a `cron`-triggered job to `inProcessExecutor` | There is nothing to fire it on a schedule in a single process with no scheduler - `register()`/`run()` throw immediately, on purpose, rather than silently never firing | Use `cloudflareWorkflowsExecutor` for any job with a `cron` trigger, with its schedule from `workflowSchedules(jobs)` |
| Returning early from a step on a permanent failure, or throwing a plain `Error` for one | Returning hides the failure from the executor's run status; a plain error is retried (5 times by default on Workflows) | Throw `NonRetryableStepError` from the step |
| Calling `sendEvent` from the code that awaited `inProcessExecutor().run()` | `run` resolves only when the handler ends, so the wait times out first | Send from a concurrent caller (another request, the worker that does the work), without awaiting `run` first |
| Reusing one event name for two waits in a run | Workflows shares one event buffer per instance, so either wait can take the event | One event name per wait |
| Treating `dispatch()`'s `{ started: false }` as an error | On Workflows it means an instance with that `dedupeKey` already exists - a normal, expected outcome, not a thrown exception | Check `result.started` and carry on, or apply your own fallback |

## Don't hand-roll this

Skip writing your own "run this job, remember what already ran, don't repeat a completed step" logic, and skip raw `workflow.create` calls and a bespoke Workflow class per job - the port covers all three ways a job starts (now with `run()`, on a schedule with a `cron` trigger, and from an event with `dispatch()`) and runs the same job in process in tests.
