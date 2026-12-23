import type {
  DestinationStream,
  Level,
  LogEvent,
  Logger,
  LoggerOptions,
  MixinFn,
} from "pino";
import type { Redactor } from "./redaction";
import { isErrorLike, serializeError } from "./serialize-error";

type BrowserOptions = NonNullable<LoggerOptions["browser"]>;
type Line = Record<string, unknown>;
type Sink = (level: Level, line: Line) => void;

export type BrowserOptionsInput = {
  name: string;
  redact: Redactor;
  mixin: MixinFn | undefined;
  destination: DestinationStream | undefined;
  logger: () => Logger;
};

/** pino's default `errorKey` and `messageKey` (pino.js `defaultOptions`). */
const ERROR_KEY = "err";
const MESSAGE_KEY = "msg";

/** The console method pino's browser build logs each level with (browser.js `logFallbackMap`). */
const CONSOLE_METHODS = {
  fatal: "error",
  error: "error",
  warn: "warn",
  info: "info",
  debug: "debug",
  trace: "trace",
} as const satisfies Record<Level, keyof Console>;

const consoleSink: Sink = (level, line) =>
  console[CONSOLE_METHODS[level]](line);

function destinationSink(destination: DestinationStream): Sink {
  return (_level, line) => destination.write(`${JSON.stringify(line)}\n`);
}

function mergingObject(first: unknown): Line {
  if (first instanceof Error) return { [ERROR_KEY]: first };
  if (typeof first === "object" && first !== null) return { ...first };
  return {};
}

function defaultMessage(merging: Line): string | undefined {
  const err = merging[ERROR_KEY];
  return isErrorLike(err) ? err.message : undefined;
}

/**
 * What pino's browser build (the one wrangler bundles for a Worker) needs to
 * match the Node build: it ignores `redact`, `mixin`, `name`, a destination
 * stream and the `err` serializer, and pino's Node build ignores `browser`.
 * Lines are built in `transmit.send`, the one hook that receives the call's
 * arguments before pino merges an Error's (non-enumerable) fields away.
 */
export function browserOptions(input: BrowserOptionsInput): BrowserOptions {
  const sink =
    input.destination === undefined
      ? consoleSink
      : destinationSink(input.destination);
  let formatted: unknown;

  const toLine = (event: LogEvent, message: unknown): Line => {
    const merging = mergingObject(event.messages[0]);
    const level = event.level.value;
    const mixed = input.mixin?.(merging, level, input.logger()) ?? {};
    const line: Line = {
      level,
      time: event.ts,
      name: input.name,
      ...Object.assign({}, ...event.bindings),
      ...mixed,
      ...merging,
    };
    const err = line[ERROR_KEY];
    if (isErrorLike(err)) line[ERROR_KEY] = serializeError(err);
    const msg = message ?? defaultMessage(merging);
    if (msg !== undefined) line[MESSAGE_KEY] = msg;
    return line;
  };

  return {
    // Off, so pino neither applies its lossy Error serializer nor writes
    // serializer output into the caller's objects (browser.js applySerializers).
    serialize: false,
    // pino calls `write` with the formatted message just before `send`, in
    // the same synchronous call (browser.js createWrap).
    write: (object) => {
      formatted = MESSAGE_KEY in object ? object[MESSAGE_KEY] : undefined;
    },
    transmit: {
      send: (level, event) => {
        const message = formatted;
        formatted = undefined;
        sink(level, input.redact(toLine(event, message)));
      },
    },
  };
}
