---
name: anbase-logger
description: Use when setting up structured logging in a new Bun/TypeScript/Elysia service, when you're about to write console.log/console.error in application code, when redacting secrets (authorization headers, cookies, tokens, API keys) from logs, when wiring a per-request correlation id (x-request-id) into a child logger, when shipping pino logs to an OTLP log receiver (PostHog, or any OTLP/HTTP JSON endpoint) without pino's transport() mechanism, or when asking "what logger do we use" - @anbase/logger wraps pino with JSON-to-stdout output, a shared redaction list, request-id child loggers, and a dependency-free OTLP log destination, and must be used instead of console.*, a bespoke pino setup, or the @opentelemetry/* SDK for shipping logs.
---

# @anbase/logger

pino setup: JSON to stdout, a redaction list, request-id child loggers, and a dependency-free OTLP log destination. No pino `transport` - transports run in a worker thread whose module resolution does not survive `bun build`, so this package logs raw JSON and expects pretty-printing to happen via a dev-time pipe (`bun run dev | bunx pino-pretty`).

See the `anbase` skill for how to install it and how to propose changes.

## Exports

- `createLogger(options: LoggerOptions): Logger` - `Logger` is pino's own type, re-exported.
- `LoggerOptions = { name: string; level?: LogLevel; destination?: DestinationStream; redact?: readonly string[]; mixin?: MixinFn }` - `MixinFn` is pino's own type, re-exported, forwarded to pino unchanged. The seam for *ambient* context (an `AsyncLocalStorage` store read once per line) - see the `mixin` section below for when to reach for it instead of `withRequestId`.
- `LOG_LEVELS` / `LogLevel` - `"fatal" | "error" | "warn" | "info" | "debug" | "trace" | "silent"`, `DEFAULT_LOG_LEVEL` is `"info"`. Also exported, alone, from `@anbase/logger/levels` (below).
- `isLogLevel(value: string): value is LogLevel`
- `REDACTED_PATHS` / `REDACTION_CENSOR` - the shared pino redaction path list and the `"[redacted]"` censor string.
- `REQUEST_ID_HEADER` - `"x-request-id"`.
- `resolveRequestId(supplied: string | null, options?: ResolveRequestIdOptions): string` - validates a client-supplied id against `/^[A-Za-z0-9._-]{8,128}$/` and only adopts it if it matches; otherwise generates an id via `options.generate` if given, else `crypto.randomUUID()`. A client-supplied id is never trusted as-is (this constraint exists specifically to block header-injection payloads riding in on the header). `ResolveRequestIdOptions = { generate?: () => string }` exists for a consumer whose request-id format is a published wire contract (e.g. a prefixed ULID in every error envelope) - the default shape stays unchanged when `generate` is omitted.
- `isAdoptableRequestId(value: string | null): value is string`
- `withRequestId(logger: Logger, requestId: string): Logger` - returns `logger.child({ requestId })`.
- `createLogRing(options?: LogRingOptions): LogRing` - a pino destination that forwards every line (to stdout by default) and keeps the newest ones in memory, parsed, for a tool that reads back what the process just logged; see "Reading recent lines back" below. `LOG_RING_DEFAULTS` is `{ capacity: 500, maxLineLength: 16_384 }`; `LogRecord`, `LogRingQuery`, `LogRingOptions` are its types.
- `createOtlpLogDestination(config: OtlpLogDestinationConfig): DestinationStream & { flush(): Promise<void> }` - a pino destination shipping logs over OTLP/HTTP JSON. Vendor-agnostic - `config.endpoint` is any OTLP/HTTP JSON logs receiver, not PostHog-specific; see the OTLP section below.

### `@anbase/logger/levels`: the level set without pino

| Entry | Exports | Loads pino |
|---|---|---|
| `@anbase/logger` | everything above | yes |
| `@anbase/logger/levels` | `LOG_LEVELS`, `LogLevel`, `DEFAULT_LOG_LEVEL`, `isLogLevel` | no - imports no package at all |
| `@anbase/logger/defaults` | `LOG_RING_DEFAULTS` | no - imports no package at all |

The subpath is available from `@anbase/logger@0.6.0`. A project locked to an earlier version picks it up with `bun update @anbase/logger`; a plain `bun install` keeps the locked version.

Use the subpath when code only needs to name or validate a level and never logs: a CLI, a config or env schema, a build script. Importing the root entry for those loads pino and its dependencies on every run. Both entries share one copy of each value, so `LOG_LEVELS` from either is the same array.

```ts
import { DEFAULT_LOG_LEVEL, isLogLevel, LOG_LEVELS, type LogLevel } from "@anbase/logger/levels";

export function parseLogLevel(input: string | undefined): LogLevel {
  if (input === undefined) return DEFAULT_LOG_LEVEL;
  if (!isLogLevel(input)) {
    throw new Error(`log level must be one of ${LOG_LEVELS.join(", ")}, not ${input}`);
  }
  return input;
}
```

`LOG_LEVELS` is an `as const` tuple, so `z.enum(LOG_LEVELS)` accepts it directly for an env or config schema.

The subpath resolves through `exports` with TypeScript's `bundler`, `node16` and `nodenext` resolution. Under the legacy `node10` resolution (`"moduleResolution": "node"`) TypeScript ignores `exports` and reports `TS2307` for it; switch to `bundler` or import from the root entry.

## Usage

Construct once at the composition root and inject - never a global import, never `console.*` in application code:

```ts
import { createLogger, resolveRequestId, withRequestId, REQUEST_ID_HEADER } from "@anbase/logger";

const logger = createLogger({ name: "billing-service", level: "info" });

// per request
const requestId = resolveRequestId(req.headers.get(REQUEST_ID_HEADER));
const requestLogger = withRequestId(logger, requestId);
requestLogger.info({ route: "/invoices/:id" }, "served");
res.headers.set(REQUEST_ID_HEADER, requestId);
```

Redaction is automatic for the shared list; add project-specific secret field names with `redact`:

```ts
const logger = createLogger({
  name: "billing-service",
  redact: ["DEPLOY_KEY"], // added to the shared list, not a replacement for it
});

logger.info({ authorization: "Bearer abc", DEPLOY_KEY: "abc" }, "served");
// -> { authorization: "[redacted]", DEPLOY_KEY: "[redacted]", ... }
```

`REDACTED_PATHS` already covers (from `src/redaction.ts`): `authorization`, `cookie`, `password`, `secret`, `token`, `headers.authorization`, `headers.cookie`, `headers['set-cookie']`, `req.headers.authorization`, `req.headers.cookie`, `res.headers['set-cookie']`, and the nested wildcards `*.password`, `*.secret`, `*.token`, `*.apiKey`, `*.api_key`, `*.accessToken`, `*.refreshToken`, `*.privateKey`.

For tests, pass a `destination` implementing `{ write(chunk: string): void }` instead of writing to stdout (from `tests/logger.test.ts`):

```ts
const lines: string[] = [];
const logger = createLogger({
  name: "t",
  destination: { write: (chunk: string) => lines.push(chunk) },
});
logger.info({ authorization: "Bearer abc", route: "/health" }, "served");
const entry = JSON.parse(lines[0] ?? "{}");
// entry.authorization === "[redacted]", entry.route === "/health"
```

## Ambient context with `mixin`, when threading a logger isn't practical

`withRequestId(logger, requestId)` - a child logger threaded down through the
call graph - is the default and stays correct wherever a service already
passes a logger as a parameter. It doesn't cover *ambient* context: an
`AsyncLocalStorage` store populated once per request, read by every log call
several layers down with no logger parameter anywhere in between. That shape
exists precisely so a helper five layers deep logs with `requestId`/`userId`
attached without every intermediate function signature growing a logger
argument - a real, common shape for a service with hundreds of log sites,
where threading a logger through by hand is a much larger refactor than
adopting a mixin.

```ts
import { AsyncLocalStorage } from "node:async_hooks";
import { createLogger, type MixinFn } from "@anbase/logger";

type RequestStore = { requestId: string; userId?: string };
const requestContext = new AsyncLocalStorage<RequestStore>();

const buildMixin: MixinFn = () => requestContext.getStore() ?? {};

const logger = createLogger({ name: "billing-service", mixin: buildMixin });

// in an Elysia onRequest hook, or equivalent:
requestContext.run({ requestId }, () => next());

// five layers down, no logger parameter anywhere in the call chain:
logger.info("charge attempted"); // -> { requestId: "...", msg: "charge attempted", ... }
```

`mixin` runs on every active log call - keep it synchronous and
allocation-cheap, per pino's own contract. **Redaction still applies to
whatever it returns**: pino merges the mixin's object into the log line
*before* redacting, not after (`lib/proto.js`'s `write()` - `mixin()` runs,
then the merged object goes through the redactor) - so a mixin that lifts an
unredacted token onto every line is exactly the kind of leak the redaction
list exists to catch, and it does. A call-site field of the same name as a
mixin field wins (pino's default merge strategy favors the explicit call
over the ambient one).

Both patterns are legitimate and `createLogger` supports either; this is not
an opinion about which a service should use, only that the package no
longer makes one of them impossible - see `packages/logger/tests/logger.test.ts`
for the redaction-after-merge property proven directly, not just asserted.

## Shipping logs over OTLP, without the `@opentelemetry/*` SDK

`createOtlpLogDestination` hand-builds the OTLP/HTTP JSON request itself -
verified directly against `opentelemetry-proto`'s `logs.proto`/`common.proto`
(`resourceLogs[].scopeLogs[].logRecords[]`, `attributes` as a `KeyValue[]`,
`timeUnixNano` as a JSON **string** per protobuf's own int64-as-string JSON
mapping) - rather than depending on `@opentelemetry/sdk-node`/
`@opentelemetry/exporter-logs-otlp-http`. Two independent reasons, both
verified before choosing this: those packages are pre-1.0 with no Bun in
their `engines`, and a cited upstream issue
(open-telemetry/opentelemetry-js#4991) shows the exporter has shipped
versions transitively pulling in `@grpc/grpc-js`, which breaks non-Node
bundling - the same class of problem this package's own "no pino
`transport()`" rule exists to avoid. OTLP/HTTP JSON is a first-class,
spec-legal encoding, not a fallback needing the SDK's convenience layer.

**It is *only* the OTLP sink - it does not write to stdout itself.** Compose
it with `pino.multistream()` for the usual ship-everywhere behavior:

```ts
import { createLogger, createOtlpLogDestination } from "@anbase/logger";
import { multistream } from "pino";

const logger = createLogger({
  name: "billing-service",
  destination: multistream([
    { stream: process.stdout },
    {
      stream: createOtlpLogDestination({
        endpoint: "https://us.i.posthog.com/i/v1/logs",
        headers: { Authorization: `Bearer ${process.env.POSTHOG_API_KEY}` },
        resourceAttributes: { "service.name": "billing-service" },
      }),
    },
  ]),
});
```

Call `await destination.flush()` during your own graceful-shutdown sequence -
it doesn't drain automatically, and a process that exits without calling it
loses whatever's still buffered (default: up to 20 lines, or 10 seconds of
lines, whichever comes first). See the `anbase-analytics` skill for the
PostHog-specific endpoint/header pairing - that vendor knowledge lives
there, not in this package.

## Reading recent lines back: `createLogRing`

A dev tool (the dev MCP endpoint's `recent_logs`, see the `anbase-dev-mcp`
skill) needs the lines a process just wrote, structured. `createLogRing`
returns a destination that writes every line on unchanged and keeps the
newest `capacity` of them, already redacted (pino redacts before it writes):

```ts
import { createLogger, createLogRing } from "@anbase/logger";

const ring = createLogRing({ capacity: 200 });
const logger = createLogger({ name: "api", destination: ring.destination });

logger.error({ requestId: "r1" }, "payment failed");
ring.entries({ minLevel: "error", limit: 20 }); // [{ level: 50, name: "api", requestId: "r1", msg: "payment failed", ... }]
ring.entries({ requestId: "r1" });               // every held line of that request
ring.written;                                     // lines written since it was made, held or not
```

| Option | Type | Default | Effect |
|---|---|---|---|
| `capacity` | positive whole number | `500` | lines held; the oldest go first |
| `maxLineLength` | positive whole number | `16_384` | a longer line is held as `level`, `time`, `name`, `msg` and `requestId` with `truncated: true` (it is still forwarded whole) |
| `forward` | `DestinationStream` | stdout (fd 1, through pino's `destination`) | where every line also goes; pass a `multistream` to keep shipping elsewhere |

`entries({ minLevel?, limit?, requestId? })` returns the held lines newest
last; `minLevel` is a level name (not `silent`), `limit` a positive whole
number. A write that is not a pino JSON line is held as `{ level: 30, text }`.

- **Keep it out of production.** Every held line stays in memory until
  pushed out: create the ring only where the tool that reads it runs (the
  dev MCP endpoint creates it only while its gate variable is set).
- **On Workers pass `forward`**: the default stdout destination is a Node/Bun
  file descriptor.

## On Cloudflare Workers

wrangler bundles a Worker with the `browser` condition, so pino resolves to its browser build, which ignores `redact`, `mixin`, `name`, the destination stream and the `err` serializer. `createLogger` also passes pino's `browser` options, so on Workers:

- It still redacts, with `REDACTED_PATHS` plus your `redact` entries, through `@pinojs/redact` - the same engine and path syntax pino's Node build uses. Child bindings and mixin fields are covered too.
- It adds the `name` and mixin fields.
- With a `destination`, each line is written to it as one JSON line.
- Without one, each line goes to the console as one redacted object (`{ level, time, name, ...fields, msg }`), through the console method pino's browser build uses for that level (`fatal` and `error` to `console.error`).
- Errors serialise as the Node build's `pino.stdSerializers.err` does, on both paths: `logger.error({ err })` and `logger.error(err)` both give `err: { type, message, stack, ...enumerable props }`, a `cause` chain folds into `message` (`"outer: inner"`) and `stack` (`caused by: ...`), an `AggregateError` adds `aggregateErrors`, and `msg` defaults to the error's message. Redaction runs on the serialised error, so `err.token` is still censored.
- Node output is unchanged.

As on Node, only the `err` key is serialised: an `Error` under any other key (`{ error }`) is written as `{}` by both builds, so log it under `err`.

## Common mistakes

| Mistake | Fix |
|---|---|
| Setting a pino `transport` under Bun | Don't - it breaks under `bun build`. Log raw JSON and pretty-print via a piped dev script instead |
| Passing `redact` expecting it to replace `REDACTED_PATHS` | It's additive - `redact` entries are appended to the shared list, the shared list is never optional |
| Trusting a client-supplied `x-request-id` directly | Always run it through `resolveRequestId`/`isAdoptableRequestId` first - an unconstrained id is a header-injection vector |
| Logging a whole request/context/config object "for debugging" | Name the fields you log; the redaction list is a backstop, not the defense - dumping a raw context is how `?api_key=...` reaches an aggregator |
| Calling `console.log`/`console.error` in service code | Use an injected `Logger` from `createLogger` everywhere except human-facing CLI scripts (smoke tests, seeds, banners) |
| Reaching for a bare `pino()` call just to get `mixin` for ambient request context | `createLogger({ mixin })` forwards it unchanged - a hand-rolled `pino()` call also has to reconstruct the level policy, redaction list and destination wiring this package exists to own |
| Assuming a mixin's fields skip redaction because they never touch a call site | pino merges the mixin's object in before redacting, not after - a mixin is exactly where a careless field name leaks a token, and the redaction list catches it the same as any other field |
| Reaching for `@opentelemetry/sdk-node` to ship logs to PostHog/an OTLP receiver | `createOtlpLogDestination` hand-builds the same wire format without the SDK's pre-1.0 status or its exporter's `@grpc/grpc-js` transitive dependency, which has broken non-Node bundling in shipped versions |
| Passing `createOtlpLogDestination(...)` directly as `createLogger`'s `destination` and expecting stdout output too | It's OTLP-only by design - compose with `pino.multistream([{ stream: process.stdout }, { stream: otlpDestination }])` |
| Importing `LOG_LEVELS`/`isLogLevel` from `@anbase/logger` in a CLI or config module that never logs | Import them from `@anbase/logger/levels`, which does not load pino |
| A bare `pino()` in a Worker | Its browser build drops `redact`, so secrets print as-is - use `createLogger`, which redacts there too |
| Never calling `await destination.flush()` before the process exits | The destination batches (default: 20 lines or 10 seconds) - an unflushed batch at shutdown is lost, not merely delayed |

## Don't hand-roll this

Don't write a bespoke `console.log` wrapper, a custom pino config, your own redaction path list, or a hand-rolled/SDK-based OTLP log shipper - use `@anbase/logger`.
