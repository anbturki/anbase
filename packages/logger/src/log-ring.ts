import {
  type DestinationStream,
  levels,
  destination as pinoDestination,
} from "pino";
import { LOG_RING_DEFAULTS } from "./defaults";
import type { LogLevel } from "./levels";

export { LOG_RING_DEFAULTS };

/** One line a logger wrote, as pino serialised it (redaction already applied). */
export type LogRecord = Readonly<Record<string, unknown>> & {
  readonly level: number;
};

export interface LogRingQuery {
  /** Lowest level returned, by name. Default: every level. */
  minLevel?: Exclude<LogLevel, "silent">;
  /** Most recent lines returned, newest last. Default: every line held. */
  limit?: number;
  /** Only lines carrying this `requestId` field. */
  requestId?: string;
}

export interface LogRingOptions {
  /** Lines held; the oldest go first. Default: `LOG_RING_DEFAULTS.capacity`. */
  capacity?: number;
  /** A line longer than this many characters is held as its level, time and message only. Default: `LOG_RING_DEFAULTS.maxLineLength`. */
  maxLineLength?: number;
  /** Where every line also goes, unchanged. Default: stdout (fd 1 through pino's `destination`), so logging looks as before. */
  forward?: DestinationStream;
}

export interface LogRing {
  /** Pass as `createLogger`'s `destination`. */
  readonly destination: DestinationStream;
  entries(query?: LogRingQuery): readonly LogRecord[];
  /** Lines written since the ring was made, held or not. */
  readonly written: number;
}

// A line that is not a pino record (a stray write) is held as text at info.
const UNPARSED_LEVEL_NAME: LogLevel = "info";
const NO_FLOOR = 0;
const STDOUT_FD = 1;

function levelValue(name: LogLevel): number {
  return levels.values[name] ?? NO_FLOOR;
}
const KEPT_ON_TRUNCATION = ["level", "time", "name", "msg", "requestId"];

function positiveInteger(value: number, name: string): number {
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError(
      `${name} must be a positive whole number, not ${value}.`,
    );
  }
  return value;
}

function isRecord(value: unknown): value is LogRecord {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  return "level" in value && typeof value.level === "number";
}

function truncated(record: LogRecord): LogRecord {
  const kept: Record<string, unknown> = { truncated: true };
  for (const key of KEPT_ON_TRUNCATION) {
    if (key in record) kept[key] = record[key];
  }
  return { ...kept, level: record.level };
}

function parseLine(line: string, maxLineLength: number): LogRecord {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    parsed = undefined;
  }
  if (!isRecord(parsed)) {
    return {
      level: levelValue(UNPARSED_LEVEL_NAME),
      text: line.slice(0, maxLineLength),
    };
  }
  return line.length > maxLineLength ? truncated(parsed) : parsed;
}

function matches(
  record: LogRecord,
  query: LogRingQuery,
  floor: number,
): boolean {
  if (record.level < floor) return false;
  return query.requestId === undefined || record.requestId === query.requestId;
}

/**
 * A pino destination that forwards every line and keeps the most recent
 * ones in memory, for a tool that reads what the process just logged.
 */
export function createLogRing(options: LogRingOptions = {}): LogRing {
  const capacity = positiveInteger(
    options.capacity ?? LOG_RING_DEFAULTS.capacity,
    "capacity",
  );
  const maxLineLength = positiveInteger(
    options.maxLineLength ?? LOG_RING_DEFAULTS.maxLineLength,
    "maxLineLength",
  );
  const forward = options.forward ?? pinoDestination(STDOUT_FD);
  const held: LogRecord[] = [];
  let written = 0;

  const destination: DestinationStream = {
    write(line: string) {
      forward.write(line);
      written += 1;
      held.push(parseLine(line, maxLineLength));
      if (held.length > capacity) held.shift();
    },
  };

  return {
    destination,
    get written() {
      return written;
    },
    entries(query = {}) {
      const floor =
        query.minLevel === undefined ? NO_FLOOR : levelValue(query.minLevel);
      const selected = held.filter((record) => matches(record, query, floor));
      if (query.limit === undefined) return selected;
      return selected.slice(-positiveInteger(query.limit, "limit"));
    },
  };
}
