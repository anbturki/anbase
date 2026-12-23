---
name: anbase-supervision
description: 'Use `@anbase/supervision` for worker/subsystem restart backoff, fault-budget exhaustion, graceful shutdown fan-out, and background polling loops in any Bun/TypeScript service. Load when asked to "supervise a worker", "restart on crash with backoff", "graceful shutdown", "SIGTERM handling for background workers", "fault budget", "circuit breaker for a subsystem", or - critically - whenever you''re about to write `while (!stopped) { await doWork(); await sleep(tick) }` by hand: that exact loop shape is `runPollingLoop`, and hand-rolling it is precisely the duplicated pattern this package exists to replace. Also load when a consuming project needs to test its own code that depends on this package, since `testing.ts` ships a fake clock and fake logger for exactly that.'
---

# @anbase/supervision

Worker/subsystem supervision: restart backoff, fault-budget exhaustion,
graceful shutdown fan-out, and a polling-loop helper.

See the `anbase` skill for how to install it and how to propose changes.

## Mental model

A **`SupervisedSubsystem`** (`src/ports.ts`) is anything with a name and a
`run(signal)` method:

```ts
export interface SupervisedSubsystem {
  readonly name: string;
  run(signal: StopSignal): Promise<void>;
}
```

`run` is expected to keep working until `signal.stopped` becomes `true`, then
return. If it throws, or returns cleanly *without* the signal having asked it
to stop, that counts as a fault.

`createWorkerSupervisor(subsystems, options)` runs several `SupervisedSubsystem`s
concurrently, each with its own independent restart backoff and fault budget -
one subsystem crash-looping does not affect another's budget or backoff timer.

## Port and building blocks (`src/ports.ts`, `src/index.ts`)

- `Clock` - `{ now(): number; sleep(ms): Promise<void> }`. Everything here takes a `Clock` explicitly rather than reading `Date.now`/`setTimeout` internally, so tests can drive time deterministically.
- `SupervisorLogger` - `{ info/warn/error(fields: Record<string, unknown>, message: string): void }` (pino-shaped; `@anbase/logger`'s `Logger` satisfies it structurally).
- `StopSignal` - `{ readonly stopped: boolean; onStop(handler): void; stop(): void }`, from `createStopSignal()` (`src/stop-signal.ts`). `onStop` invokes its handler synchronously/inline if registered after `stop()` already fired - never on a later microtask.
- `FaultBudget` - `{ recordFailure(): FaultOutcome; recordSuccess(): void }`, from `createFaultBudget({ maxFailures, windowMs, clock })` (`src/exhaustion.ts`). `FaultOutcome` is `"degrade" | "fatal"` (`FAULT_OUTCOMES` in `src/exhaustion.ts`). It's a sliding window of failure timestamps: `recordFailure()` prunes anything older than `windowMs`, then returns `"fatal"` once the live count exceeds `maxFailures`. `recordSuccess()` is a deliberate no-op - a lucky success does not erase failure history, only the window's own aging does.
- `exponentialBackoff({ baseMs, maxMs, factor? })` (`src/restart-policy.ts`, `factor` defaults to `2`) returns `(attempt: number) => number`, capped at `maxMs`.
- `superviseSubsystem(subsystem, options)` (`src/subsystem-supervisor.ts`) is the single-subsystem primitive: loop `run()` → on fault, log, `faultBudget.recordFailure()`, sleep `restartDelayMs(attempt)`, retry; stop looping (without rethrowing) once the budget goes `"fatal"` or the signal stops.
- `createWorkerSupervisor(subsystems, options)` (`src/worker-supervisor.ts`) fans `superviseSubsystem` out over a list, giving each subsystem its own `FaultBudget` via `options.faultBudget?: (subsystemName: string) => FaultBudget` (defaults to `maxFailures: 5, windowMs: 60_000` per subsystem) and a shared `restartDelayMs` (defaults to `exponentialBackoff({ baseMs: 100, maxMs: 30_000 })`). Returns `{ start(): void; stop(): Promise<void> }` - `stop()` calls the shared `StopSignal.stop()` and awaits every subsystem's run settling.
- `runPollingLoop(fn, { tickMs, signal, onError?, clock? })` (`src/polling-loop.ts`) - see below.

## `runPollingLoop`: stop hand-rolling this loop

If you're about to write:

```ts
while (!stopped) {
  try {
    await doWork();
  } catch (err) {
    log(err);
  }
  await sleep(tickMs);
}
```

that's exactly `runPollingLoop`. It swallows a rejected `fn()` into `onError`
(never throws out of the loop for a single failed tick) and sleeps `tickMs`
between calls, driven by an injectable `Clock` for testability:

```ts
import { runPollingLoop, createStopSignal } from "@anbase/supervision";

const signal = createStopSignal();

void runPollingLoop(pollOnce, {
  tickMs: 5_000,
  signal,
  onError: (error) => logger.error({ err: error }, "poll failed"),
});

// later, e.g. on SIGTERM:
signal.stop();
```

## Usage: supervising workers

From the package's own `README.md`:

```ts
import {
  createWorkerSupervisor,
  createStopSignal,
  exponentialBackoff,
  type SupervisedSubsystem,
} from "@anbase/supervision";
import { createLogger } from "@anbase/logger";

const queueDrainer: SupervisedSubsystem = {
  name: "queue-drainer",
  async run(signal) {
    while (!signal.stopped) {
      await drainOnce();
    }
  },
};

const supervisor = createWorkerSupervisor([queueDrainer], {
  clock: { now: Date.now, sleep: (ms) => new Promise((r) => setTimeout(r, ms)) },
  logger: createLogger({ name: "worker" }),
  restartDelayMs: exponentialBackoff({ baseMs: 200, maxMs: 10_000 }),
});

supervisor.start();
process.on("SIGTERM", () => void supervisor.stop());
```

## Testing your own code against this package: `testing.ts`

`src/testing.ts` ships a fake clock and fake logger, meant for a **consuming
project's own tests**, not just this package's:

- `createFakeClock()` - `Clock & { advance(ms): Promise<void> }`. `now()` starts at `0`; `sleep(ms)` queues a pending resolution at `currentTime + ms`; `advance(ms)` moves the clock forward and resolves every pending sleep whose `resolveAt` has been reached, yielding a microtask between each so chained `.then`s settle.
- `createFakeSupervisorLogger()` - `SupervisorLogger & { entries: LogEntry[] }`, where `LogEntry = { level: LogEntryLevel; fields; message }` and `LogEntryLevel` is `"info" | "warn" | "error"` (`LOG_ENTRY_LEVELS`).

Driving a supervised loop to completion needs more than one `advance()` call,
because the loop suspends at `clock.sleep(...)` *before* the sleep is even
registered - a single `advance()` right after starting can run too early and
miss it. The package's own `tests/helpers.ts` shows the pattern (adapt this
into a consuming project's own test helpers rather than depending on
`tests/helpers.ts` directly, since it isn't exported from `src/index.ts`):

```ts
async function runUntilSettled(promise: Promise<unknown>, clock: ReturnType<typeof createFakeClock>, stepMs = 25, maxIterations = 500) {
  let settled = false;
  promise.then(() => { settled = true; }, () => { settled = true; });
  for (let i = 0; i < maxIterations && !settled; i++) {
    await Promise.resolve();
    await clock.advance(stepMs);
  }
  await promise;
}
```

From `tests/subsystem-supervisor.test.ts` - a subsystem that fails twice then
stops cleanly, using the fake clock/logger:

```ts
import {
  createFakeClock,
  createFakeSupervisorLogger,
  createFaultBudget,
  createStopSignal,
  type SupervisedSubsystem,
  superviseSubsystem,
} from "@anbase/supervision";

const clock = createFakeClock();
const logger = createFakeSupervisorLogger();
const faultBudget = createFaultBudget({ maxFailures: 10, windowMs: 60_000, clock });
const signal = createStopSignal();
let calls = 0;
const subsystem: SupervisedSubsystem = {
  name: "flaky",
  async run(runSignal) {
    calls++;
    if (calls <= 2) throw new Error(`boom ${calls}`);
    runSignal.stop();
  },
};

await superviseSubsystem(subsystem, { clock, logger, restartDelayMs: () => 50, faultBudget, signal });
// calls === 3, signal.stopped === true, two error-level log entries
```

## Common mistakes

| Mistake | Why it's wrong | Fix |
|---|---|---|
| Hand-writing `while (!stopped) { await work(); await sleep(tick) }` | This is the exact pattern `runPollingLoop` exists to replace | Use `runPollingLoop(fn, { tickMs, signal, onError?, clock? })` |
| A `SupervisedSubsystem.run()` returning normally without checking `signal.stopped` first | `superviseSubsystem` treats a clean return that wasn't asked for as a fault (`"${name} returned without being asked to stop"`) and retries it | Only return from `run()` after `signal.stopped` is true, or after `signal.onStop(...)` resolves |
| Sharing one `FaultBudget` across multiple subsystems | A budget tracks one failure history - sharing it lets one subsystem's crashes exhaust another's budget | Let `createWorkerSupervisor`'s default `faultBudget: (name) => createFaultBudget(...)` give each subsystem its own, or supply your own per-name factory |
| Assuming `recordSuccess()` resets the fault window | It's a deliberate no-op - only the window's own `windowMs` aging (inside `recordFailure`) prunes old failures | Don't rely on a success to "forgive" a subsystem; size `maxFailures`/`windowMs` for the actual flakiness tolerated |
| Driving a fake-clock test with a single `clock.advance()` call | The loop suspends at `sleep()` before it's registered; one advance can run too early and miss it | Loop `Promise.resolve()` + `clock.advance(stepMs)` until the promise settles, as `tests/helpers.ts`'s `runUntilSettled` does |
| Reaching for `superviseSubsystem` directly for a multi-worker service | It supervises exactly one subsystem; you'd be reimplementing the fan-out `createWorkerSupervisor` already does | Use `createWorkerSupervisor([...subsystems], options)` unless you specifically need single-subsystem control |

## Don't hand-roll this

Skip writing your own crash-restart-with-backoff loop, your own "N failures
in M minutes gives up" circuit breaker, your own `Promise.all`-based shutdown
fan-out for multiple workers, and - especially - your own
`while (!stopped) { await doWork(); await sleep(tick) }` polling loop. All
four are exactly what `superviseSubsystem`/`createWorkerSupervisor`,
`createFaultBudget`, and `runPollingLoop` already provide, tested against a
fake clock so a consuming project's own tests can reuse the same determinism.
