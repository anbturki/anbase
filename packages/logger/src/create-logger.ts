import {
  type DestinationStream,
  type Logger,
  type MixinFn,
  type LoggerOptions as PinoOptions,
  pino,
} from "pino";
import { browserOptions } from "./browser-options";
import { DEFAULT_LOG_LEVEL, type LogLevel } from "./levels";
import { createRedactor, REDACTED_PATHS, REDACTION_CENSOR } from "./redaction";

export type { Logger, MixinFn };

export type LoggerOptions = {
  name: string;
  level?: LogLevel;
  destination?: DestinationStream;
  /** Added to the shared list, for secrets only the consuming project can name. */
  redact?: readonly string[];
  /**
   * Forwarded to pino unchanged. The seam for ambient context (an
   * AsyncLocalStorage store read once per line) that a threaded logger
   * (`withRequestId`) can't reach without a parameter at every call site.
   * Runs on every log line - keep it synchronous and allocation-cheap.
   * Redaction still applies to whatever it returns, since pino merges the
   * mixin's object in before redacting, not after.
   */
  mixin?: MixinFn;
};

/**
 * No pino `transport` on purpose - not because worker threads don't run
 * under Bun (they do, partially: bun.com/docs/runtime/nodejs-apis). The
 * real reasons: `transport.js` resolves a target like `pino-pretty` via
 * `createRequire` against the caller's file path read off the stack trace,
 * and after `bun build` that caller is the bundle itself, so resolution
 * fails (pinojs/pino-pretty#619); and pino's maintainers don't support Bun
 * as a target runtime regardless (pinojs/pino#1842). Log JSON to stdout and
 * pretty-print with a dev-time pipe instead.
 */
export function createLogger(options: LoggerOptions): Logger {
  const paths = [...REDACTED_PATHS, ...(options.redact ?? [])];
  const settings: PinoOptions = {
    name: options.name,
    level: options.level ?? DEFAULT_LOG_LEVEL,
    redact: { paths, censor: REDACTION_CENSOR },
    mixin: options.mixin,
    browser: browserOptions({
      name: options.name,
      redact: createRedactor(paths),
      mixin: options.mixin,
      destination: options.destination,
      logger: () => logger,
    }),
  };
  const logger: Logger =
    options.destination === undefined
      ? pino(settings)
      : pino(settings, options.destination);
  return logger;
}
