import type { Clock, SupervisorLogger } from "./ports";

export const LOG_ENTRY_LEVELS = ["info", "warn", "error"] as const;
export type LogEntryLevel = (typeof LOG_ENTRY_LEVELS)[number];

export interface LogEntry {
  readonly level: LogEntryLevel;
  readonly fields: Record<string, unknown>;
  readonly message: string;
}

export function createFakeClock(): Clock & {
  advance(ms: number): Promise<void>;
} {
  let currentTime = 0;
  const pending: Array<{ resolveAt: number; resolve: () => void }> = [];

  return {
    now() {
      return currentTime;
    },
    sleep(ms: number) {
      return new Promise<void>((resolve) => {
        pending.push({ resolveAt: currentTime + ms, resolve });
      });
    },
    async advance(ms: number) {
      currentTime += ms;
      pending.sort((a, b) => a.resolveAt - b.resolveAt);
      for (;;) {
        const next = pending[0];
        if (!next || next.resolveAt > currentTime) break;
        pending.shift();
        next.resolve();
        await Promise.resolve();
      }
    },
  };
}

export function createFakeSupervisorLogger(): SupervisorLogger & {
  entries: LogEntry[];
} {
  const entries: LogEntry[] = [];
  return {
    entries,
    info(fields, message) {
      entries.push({ level: "info", fields, message });
    },
    warn(fields, message) {
      entries.push({ level: "warn", fields, message });
    },
    error(fields, message) {
      entries.push({ level: "error", fields, message });
    },
  };
}
