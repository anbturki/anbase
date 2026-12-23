import {
  type CancelTimer,
  EventBufferFullError,
  longTimer,
} from "../wait-for-event";

interface Waiter {
  readonly resolve: (payload: object | null) => void;
  readonly cancel: CancelTimer;
}

interface RunEvents {
  readonly waiters: Map<string, Waiter>;
  readonly buffered: Map<string, object[]>;
  readonly dedupeKeys: Set<string>;
}

/** How much one run holds in memory: events sent before their wait, and dedupe keys seen. */
export interface InProcessEventLimits {
  /** Events held per event name before a wait takes them; later ones are dropped. */
  readonly maxBufferedEvents: number;
  /** Dedupe keys remembered per run; the oldest is forgotten past it. */
  readonly maxDedupeKeys: number;
}

/**
 * Waiters and early events for every run an in-process executor started,
 * keyed by run then event. Memory only: a restart loses both.
 */
export class InProcessEventBus {
  private readonly runs = new Map<string, RunEvents>();

  constructor(private readonly limits: InProcessEventLimits) {}

  open(runId: string): void {
    this.runs.set(runId, {
      waiters: new Map(),
      buffered: new Map(),
      dedupeKeys: new Set(),
    });
  }

  /** Drops the run's waiters and buffer once its handler settles. */
  close(runId: string): void {
    const run = this.runs.get(runId);
    if (!run) return;
    for (const waiter of run.waiters.values()) waiter.cancel();
    this.runs.delete(runId);
  }

  wait(
    runId: string,
    event: string,
    timeoutMs: number,
  ): Promise<object | null> {
    const run = this.runOrThrow(runId);
    const early = run.buffered.get(event)?.shift();
    if (early) return Promise.resolve(early);
    if (run.waiters.has(event)) {
      throw new Error(
        `inProcessExecutor: run ${runId} is already waiting for "${event}".`,
      );
    }
    return new Promise((resolve) => {
      const cancel = longTimer(timeoutMs, () => {
        run.waiters.delete(event);
        resolve(null);
      });
      run.waiters.set(event, { resolve, cancel });
    });
  }

  // A full buffer refuses the event before its dedupe key is recorded, so a
  // retry with the same key is not dropped as a repeat.
  send(runId: string, event: string, payload: object, dedupeKey?: string) {
    const run = this.runOrThrow(runId);
    if (dedupeKey !== undefined && run.dedupeKeys.has(dedupeKey)) return;
    const waiter = run.waiters.get(event);
    const queue = run.buffered.get(event) ?? [];
    const full = queue.length >= this.limits.maxBufferedEvents;
    if (!waiter && full) {
      throw new EventBufferFullError(
        runId,
        event,
        this.limits.maxBufferedEvents,
      );
    }
    if (dedupeKey !== undefined) this.remember(run, dedupeKey);
    if (waiter) {
      run.waiters.delete(event);
      waiter.cancel();
      waiter.resolve(payload);
      return;
    }
    queue.push(payload);
    run.buffered.set(event, queue);
  }

  private remember(run: RunEvents, dedupeKey: string): void {
    if (run.dedupeKeys.size >= this.limits.maxDedupeKeys) {
      const [oldest] = run.dedupeKeys;
      if (oldest !== undefined) run.dedupeKeys.delete(oldest);
    }
    run.dedupeKeys.add(dedupeKey);
  }

  // Workflows' sendEvent throws for an instance that is not running too.
  private runOrThrow(runId: string): RunEvents {
    const run = this.runs.get(runId);
    if (run) return run;
    throw new Error(
      `inProcessExecutor: no running job has run id ${runId}; it finished, or was started by another process.`,
    );
  }
}
