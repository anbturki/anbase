import { type DestinationStream, levels } from "pino";

export type OtlpLogDestinationConfig = {
  /** e.g. `https://us.i.posthog.com/i/v1/logs` - any OTLP/HTTP JSON logs endpoint, not vendor-specific. */
  endpoint: string;
  headers?: Record<string, string>;
  /** OTLP resource attributes, e.g. `{ "service.name": "my-service", "deployment.environment": "production" }`. */
  resourceAttributes?: Record<string, string>;
  scopeName?: string;
  /** Flush once this many lines are buffered. */
  maxBatchSize?: number;
  /** Flush on this interval regardless of batch size. */
  flushIntervalMs?: number;
};

const DEFAULT_MAX_BATCH_SIZE = 20;
const DEFAULT_FLUSH_INTERVAL_MS = 10_000;
const DEFAULT_SCOPE_NAME = "@anbase/logger";

// pino's numeric levels -> OTLP's SeverityNumber enum
// (opentelemetry-proto/opentelemetry/proto/logs/v1/logs.proto).
const OTLP_SEVERITY_BY_PINO_LEVEL: Record<number, number> = {
  10: 1, // TRACE
  20: 5, // DEBUG
  30: 9, // INFO
  40: 13, // WARN
  50: 17, // ERROR
  60: 21, // FATAL
};
const OTLP_SEVERITY_UNSPECIFIED = 0;

type AnyValueJson =
  | { stringValue: string }
  | { boolValue: boolean }
  | { intValue: string }
  | { doubleValue: number }
  | { arrayValue: { values: AnyValueJson[] } }
  | { kvlistValue: { values: KeyValueJson[] } }
  | Record<string, never>;

type KeyValueJson = { key: string; value: AnyValueJson };

type LogRecordJson = {
  timeUnixNano: string;
  severityNumber: number;
  severityText: string;
  body: AnyValueJson;
  attributes: KeyValueJson[];
};

type PinoLine = {
  level: number;
  msg?: string;
  time?: number;
  [key: string]: unknown;
};

// Values here always come from JSON.parse'ing a pino line, so only JSON's
// own value kinds occur - never undefined, a function, or a symbol.
function toAnyValue(value: unknown): AnyValueJson {
  if (value === null) return {};
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { boolValue: value };
  if (typeof value === "number") {
    // int64 (and other 64-bit integer types) are JSON strings under
    // protobuf's own JSON mapping - a JS number can't hold the full range.
    return Number.isInteger(value)
      ? { intValue: String(value) }
      : { doubleValue: value };
  }
  if (Array.isArray(value)) {
    return { arrayValue: { values: value.map(toAnyValue) } };
  }
  return {
    kvlistValue: { values: toKeyValues(value as Record<string, unknown>) },
  };
}

function toKeyValues(fields: Record<string, unknown>): KeyValueJson[] {
  return Object.entries(fields).map(([key, value]) => ({
    key,
    value: toAnyValue(value),
  }));
}

function toStringKeyValues(fields: Record<string, string>): KeyValueJson[] {
  return Object.entries(fields).map(([key, value]) => ({
    key,
    value: { stringValue: value },
  }));
}

function toLogRecord(line: PinoLine): LogRecordJson {
  const { level, msg, time, ...fields } = line;
  const timeMs = time ?? Date.now();
  return {
    timeUnixNano: String(BigInt(Math.round(timeMs)) * 1_000_000n),
    severityNumber:
      OTLP_SEVERITY_BY_PINO_LEVEL[level] ?? OTLP_SEVERITY_UNSPECIFIED,
    severityText: levels.labels[level] ?? String(level),
    body: { stringValue: msg ?? "" },
    attributes: toKeyValues(fields),
  };
}

function buildOtlpBody(
  records: readonly LogRecordJson[],
  resourceAttributes: Record<string, string> | undefined,
  scopeName: string,
) {
  return {
    resourceLogs: [
      {
        resource: {
          attributes: toStringKeyValues(resourceAttributes ?? {}),
        },
        scopeLogs: [
          {
            scope: { name: scopeName },
            logRecords: records,
          },
        ],
      },
    ],
  };
}

/**
 * A pino destination shipping logs over OTLP/HTTP JSON - a plain `fetch()`
 * POST of the wire format itself (verified against opentelemetry-proto's
 * logs.proto/common.proto directly), not the `@opentelemetry/*` SDK: that
 * SDK is pre-1.0, has shipped versions transitively pulling in
 * `@grpc/grpc-js` (breaks non-Node bundling), and OTLP/HTTP JSON is a
 * first-class spec-legal encoding, not a fallback needing the SDK's
 * convenience layer. Mirrors this package's own `no pino transport()` stance
 * for the same underlying reason: a heavy dependency that doesn't reliably
 * survive a Bun build.
 *
 * Vendor-agnostic on purpose - point `endpoint` at PostHog's
 * `/i/v1/logs` or any other OTLP/HTTP JSON logs receiver; nothing here knows
 * about a specific provider. This is *only* the OTLP sink - compose it with
 * `pino.multistream()` alongside `process.stdout` for the usual
 * ship-everywhere behavior; it does not write to stdout itself.
 */
export function createOtlpLogDestination(
  config: OtlpLogDestinationConfig,
): DestinationStream & { flush(): Promise<void> } {
  const maxBatchSize = config.maxBatchSize ?? DEFAULT_MAX_BATCH_SIZE;
  const flushIntervalMs = config.flushIntervalMs ?? DEFAULT_FLUSH_INTERVAL_MS;
  const scopeName = config.scopeName ?? DEFAULT_SCOPE_NAME;

  let buffer: LogRecordJson[] = [];
  let timer: ReturnType<typeof setInterval> | undefined;

  async function send(): Promise<void> {
    if (buffer.length === 0) return;
    const batch = buffer;
    buffer = [];
    try {
      await fetch(config.endpoint, {
        method: "POST",
        headers: { "content-type": "application/json", ...config.headers },
        body: JSON.stringify(
          buildOtlpBody(batch, config.resourceAttributes, scopeName),
        ),
      });
    } catch {
      // Best-effort: stdout already has these lines via pino's normal
      // behavior (composed separately, see the doc comment above) - a
      // failed export here loses nothing else.
    }
  }

  function ensureFlushTimer(): void {
    if (timer) return;
    timer = setInterval(() => void send(), flushIntervalMs);
    // Never keeps the process alive on its own.
    (timer as unknown as { unref?: () => void }).unref?.();
  }

  return {
    write(msg: string) {
      let parsed: PinoLine;
      try {
        parsed = JSON.parse(msg) as PinoLine;
      } catch {
        return;
      }
      ensureFlushTimer();
      buffer.push(toLogRecord(parsed));
      if (buffer.length >= maxBatchSize) {
        void send();
      }
    },
    async flush() {
      if (timer) {
        clearInterval(timer);
        timer = undefined;
      }
      await send();
    },
  };
}
