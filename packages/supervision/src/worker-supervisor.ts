import { createFaultBudget, type FaultBudget } from "./exhaustion";
import type { Clock, SupervisedSubsystem, SupervisorLogger } from "./ports";
import { exponentialBackoff } from "./restart-policy";
import { createStopSignal } from "./stop-signal";
import { superviseSubsystem } from "./subsystem-supervisor";

export interface WorkerSupervisorOptions {
  clock: Clock;
  logger: SupervisorLogger;
  restartDelayMs?: (attempt: number) => number;
  faultBudget?: (subsystemName: string) => FaultBudget;
}

export interface WorkerSupervisor {
  start(): void;
  stop(): Promise<void>;
}

export function createWorkerSupervisor(
  subsystems: SupervisedSubsystem[],
  options: WorkerSupervisorOptions,
): WorkerSupervisor {
  const restartDelayMs =
    options.restartDelayMs ??
    exponentialBackoff({ baseMs: 100, maxMs: 30_000 });
  const faultBudgetFor =
    options.faultBudget ??
    (() =>
      createFaultBudget({
        maxFailures: 5,
        windowMs: 60_000,
        clock: options.clock,
      }));
  const signal = createStopSignal();
  let runs: Promise<void>[] = [];

  return {
    start() {
      runs = subsystems.map((subsystem) =>
        superviseSubsystem(subsystem, {
          clock: options.clock,
          logger: options.logger,
          restartDelayMs,
          faultBudget: faultBudgetFor(subsystem.name),
          signal,
        }),
      );
    },
    async stop() {
      signal.stop();
      await Promise.all(runs);
    },
  };
}
