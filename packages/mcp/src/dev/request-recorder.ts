import { DEV_TOOLS_DEFAULTS } from "./defaults";
import type {
  DevRecordedError,
  DevRequestSource,
  DevRequestTrace,
} from "./ports";
import { positiveInteger } from "./positive-integer";

export interface RequestRecorderOptions {
  /** Requests kept; the oldest go first. Default: `DEV_TOOLS_DEFAULTS.requestCapacity`. */
  capacity?: number;
  /** Characters of a stack kept. Default: `DEV_TOOLS_DEFAULTS.maxStackLength`. */
  maxStackLength?: number;
}

export interface RequestRecorder extends DevRequestSource {
  record(trace: DevRequestTrace): void;
  /** What a thrown value becomes in a trace: name, message, a string `code` when it has one, and the stack cut to size. */
  describeError(error: unknown, event: string): DevRecordedError;
}

function stringCode(error: object): string | undefined {
  const code = "code" in error ? error.code : undefined;
  return typeof code === "string" ? code : undefined;
}

/** A fixed-size, in-memory log of recent requests, framework-free; an adapter feeds it. */
export function createRequestRecorder(
  options: RequestRecorderOptions = {},
): RequestRecorder {
  const capacity = positiveInteger(
    options.capacity ?? DEV_TOOLS_DEFAULTS.requestCapacity,
    "capacity",
  );
  const maxStackLength = positiveInteger(
    options.maxStackLength ?? DEV_TOOLS_DEFAULTS.maxStackLength,
    "maxStackLength",
  );
  const held: DevRequestTrace[] = [];
  const newest = (traces: readonly DevRequestTrace[], limit: number) =>
    traces.slice(-positiveInteger(limit, "limit"));

  return {
    record(trace) {
      held.push(trace);
      if (held.length > capacity) held.shift();
    },
    traces: (limit) => newest(held, limit),
    errors: (limit) =>
      newest(
        held.filter((trace) => trace.error !== undefined),
        limit,
      ),
    describeError(error, event) {
      if (!(error instanceof Error)) {
        return { name: typeof error, message: String(error), event };
      }
      return {
        name: error.name,
        message: error.message,
        code: stringCode(error),
        stack: error.stack?.slice(0, maxStackLength),
        event,
      };
    },
  };
}
