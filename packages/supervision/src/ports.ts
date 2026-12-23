export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export interface SupervisorLogger {
  info(fields: Record<string, unknown>, message: string): void;
  warn(fields: Record<string, unknown>, message: string): void;
  error(fields: Record<string, unknown>, message: string): void;
}

export interface StopSignal {
  readonly stopped: boolean;
  onStop(handler: () => void): void;
  stop(): void;
}

export interface SupervisedSubsystem {
  readonly name: string;
  run(signal: StopSignal): Promise<void>;
}
