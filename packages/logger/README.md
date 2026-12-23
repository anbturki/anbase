# @anbase/logger

pino setup: JSON to stdout, a redaction list and request-id child loggers.

On Cloudflare Workers (and any bundler using the `browser` condition) pino
resolves to its browser build, which ignores `redact`, `mixin`, `name` and the
destination stream, and serialises errors lossily. `createLogger` passes
pino's `browser` options so that build still redacts with the same paths
(through `@pinojs/redact`, the engine pino's Node build uses), adds `name` and
the mixin fields, serialises an `Error` under `err` (or passed as the first
argument) in the Node build's `type`/`message`/`stack` shape, and writes JSON
lines to `destination` when one is given; without one each line goes to the
console as a redacted object. Node output is unchanged.

`@anbase/logger/levels` exports only the level set (`LOG_LEVELS`, `LogLevel`,
`DEFAULT_LOG_LEVEL`, `isLogLevel`) and imports no package, for code that
names or validates a level without logging (a CLI, a config schema). The root
entry re-exports the same values.

Part of [anbase](../../README.md). Zero business logic: see the boundary check
at `tools/boundary/`.
