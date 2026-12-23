import type { FaultBudget } from "./exhaustion";
import type {
  Clock,
  StopSignal,
  SupervisedSubsystem,
  SupervisorLogger,
} from "./ports";

export interface SuperviseSubsystemOptions {
  clock: Clock;
  logger: SupervisorLogger;
  restartDelayMs: (attempt: number) => number;
  faultBudget: FaultBudget;
  signal: StopSignal;
}

type RunOutcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: unknown };

export async function superviseSubsystem(
  subsystem: SupervisedSubsystem,
  options: SuperviseSubsystemOptions,
): Promise<void> {
  let attempt = 0;

  while (!options.signal.stopped) {
    const outcome = await runOnce(subsystem, options.signal);
    if (outcome.ok) return;

    options.logger.error(
      { subsystem: subsystem.name, err: outcome.error },
      "subsystem faulted",
    );
    const faultOutcome = options.faultBudget.recordFailure();

    if (faultOutcome === "fatal") {
      options.logger.error(
        { subsystem: subsystem.name },
        "subsystem exhausted its fault budget; giving up",
      );
      return;
    }

    if (options.signal.stopped) return;
    await options.clock.sleep(options.restartDelayMs(attempt));
    attempt++;
  }
}

async function runOnce(
  subsystem: SupervisedSubsystem,
  signal: StopSignal,
): Promise<RunOutcome> {
  try {
    await subsystem.run(signal);
  } catch (error) {
    return { ok: false, error };
  }
  if (signal.stopped) return { ok: true };
  return {
    ok: false,
    error: new Error(`${subsystem.name} returned without being asked to stop`),
  };
}
