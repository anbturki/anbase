# @anbase/durable

A durable job-execution port: register jobs as long-running workers, run one
now, or dispatch an event to whichever worker is already listening - with
replay-safe steps, an in-process adapter for tests and local development, and a
Cloudflare Workflows adapter for production.

Part of [anbase](../../README.md). Zero business logic: see the boundary
check at `tools/boundary/`.

## The three operations

- `register(jobs)` - registers job definitions, typically once at process
  boot with every job this process serves. In process it makes them
  available to `dispatch`; on Workflows it only validates them, since a
  Workflow is bound in wrangler config.
- `run(job, input, options?)` - runs a job now: registers it if needed, then
  starts it with `input`. The common case - define a job, run it, done.
- `dispatch(eventName, data, options?)` - sends an event to start whatever
  job listens for it, without the caller importing that job. Returns
  `{ started, suspended? }`; on Workflows `started` is `false` when an
  instance with the same `dedupeKey` already exists.

A job's `triggers` field declares what starts it: `{ kind: "cron", cron,
runOnStart? }` for a schedule, `{ kind: "event", event, condition? }` for an
event name other than the job's own (`condition` is for an adapter of your own
whose engine filters events; Workflows refuses it and in process it is
ignored). Omitted `triggers` means the job's own name is its implicit event
trigger, which is what `run()` starts.

## Waiting for an event

`step.waitForEvent<T>(id, { event, timeoutMs })` pauses a job until
`executor.sendEvent({ runId, event, payload })` reaches it, resolving the
payload, or `null` once `timeoutMs` passes (never a throw). Every job context
carries its `runId` to hand to whatever reports back. Each executor
correlates by run id (Workflows by instance, in process in memory). In process, `inProcessExecutor({
maxBufferedEvents, maxDedupeKeys })` bounds what a run holds (defaults in
`IN_PROCESS_DEFAULTS`); past `maxBufferedEvents` early events for one name,
`sendEvent` throws `EventBufferFullError`. See the `anbase-durable` skill for
the per-executor table and what is not verified yet.

## Step options

`step.run(id, fn, { retries: { limit, delayMs, backoff? }, timeoutMs })` sets
a step's retries (`limit` counts retries after the first attempt; `backoff`
is `constant`, `linear` or `exponential`, default `exponential`) and a per
attempt timeout. Omitted, each executor keeps its own policy. Throw
`NonRetryableStepError` from a step to fail it without any retry. Each
adapter maps these onto its engine (Workflows' `step.do` config, a local
retry loop in process); see the `anbase-durable` skill for the table.
`limit` is at most 10,000 (Workflows' cap). `defaultStepOptions` on
`inProcessExecutor` and `runDurableJob` sets every step's
options; a step's own values win key by key.

## Adapters

- `inProcessExecutor()` runs a job's handler in the calling process. `step.run`
  memoizes within one execution (no journal, no cross-restart replay);
  `step.sleep` is a plain `setTimeout`. `register()` throws for a job with a
  `cron` trigger - there is nothing to fire it on a schedule in-process - and
  `dispatch()` throws when no registered job matches the event, since there is
  no separate worker process to fall back to. For tests and local development.
- `cloudflareWorkflowsExecutor({ workflow })` starts each run as a
  [Cloudflare Workflows](https://developers.cloudflare.com/workflows/)
  instance: replay-safe steps, and sleeps and waits that survive a restart.
  `workflow` is the Worker's Workflow binding. `runDurableJob(jobs, event,
  step)` is the body of the one Workflow class that runs every job, and
  `workflowSchedules(jobs)` lists the cron expressions for its `schedules` in
  wrangler config:

  ```ts
  export class Jobs extends WorkflowEntrypoint<Env> {
    run(event: WorkflowEvent<unknown>, step: WorkflowStep) {
      return runDurableJob(JOBS, event, step);
    }
  }

  const executor = cloudflareWorkflowsExecutor({ workflow: env.JOBS });
  await executor.run(reportJob, { reportId: "r_1" }, { dedupeKey: "r_1" });
  ```

`createRequestScopedExecutor({ resolve, fallback })` picks the executor per
call, for a module that both a Bun entry and a Worker entry import.

The Workflows adapter is tested against a fake binding and step, not a live
Workflow: run your own jobs under `wrangler dev` before depending on it.
