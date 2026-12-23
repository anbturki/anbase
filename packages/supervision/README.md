# @anbase/supervision

Worker/subsystem supervision: restart backoff, fault-budget exhaustion,
graceful shutdown fan-out, and a polling-loop helper.

Part of [anbase](../../README.md). Zero business logic: see the boundary
check at `tools/boundary/`.

## Usage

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

`runPollingLoop` replaces a hand-rolled `while (!stopped) { try { ... } catch
{ ... } await sleep(tick) }`:

```ts
import { runPollingLoop, createStopSignal } from "@anbase/supervision";

const signal = createStopSignal();

void runPollingLoop(pollOnce, {
  tickMs: 5_000,
  signal,
  onError: (error) => logger.error({ err: error }, "poll failed"),
});
```
