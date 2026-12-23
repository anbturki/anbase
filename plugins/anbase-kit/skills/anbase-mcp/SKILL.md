---
name: anbase-mcp
description: Use `@anbase/mcp` when building an MCP (Model Context Protocol) tool server on top of the official MCP TypeScript SDK (`@modelcontextprotocol/server` 2.x), serving MCP 2026-07-28 and 2025-era clients - schema-validated tool registration with explicit annotations and output schemas, an authorize-then-run guard, coded errors with a next action, a stdio server whose protocol stream survives other code writing to stdout, and a Streamable HTTP endpoint (`createMcpEndpoint`) that authenticates every request and gives each principal its own tool list, served as a Workers-ready fetch handler or an Elysia plugin, plus the `mcp` CLI module that mounts it on a generated backend. Load when asked to "serve MCP over HTTP", "Streamable HTTP MCP endpoint", "MCP on Cloudflare Workers", "per-user / per-tenant MCP tools", "bearer token MCP server", "limit MCP result size", "anbase add mcp", or to "register an MCP tool", "add authorization to an MCP tool", "define an MCP tool with zod", "mask MCP tool errors", "readOnlyHint / destructiveHint", "structuredContent", "outputSchema", "serve MCP over stdio", "MCP 2026-07-28", "protocol version", "migrate from @modelcontextprotocol/sdk", "CallToolResult", "registerTool", or when writing any `server.registerTool(...)` call by hand instead of going through `defineTool` or `registerStructuredTool`. This package does NOT contain any permission model itself - it takes an injected `authorize` callback per tool, so the consuming project supplies its own authorization logic.
---

# @anbase/mcp

Scaffolding for MCP tool servers: tool registration with every annotation
hint set, `outputSchema` plus `structuredContent`, an
authorize-then-run-then-mask-errors guard, coded failures that tell the model
what to do next, and a stdio server that speaks MCP 2026-07-28 (and, by
default, the 2025-era protocol). Built on `@modelcontextprotocol/server` 2.x.
Zero business logic - see the `anbase` skill for install/proposal process.

## When to use it

- Any MCP server a project writes: register tools through `defineTool` (a
  function returning data) or `registerStructuredTool` (a function returning
  its own result, failures included), never `server.registerTool` by hand.
- A local stdio server: `createMcpServer` and `serveStdio` from
  `@anbase/mcp/server`.
- A remote MCP endpoint over Streamable HTTP, where a request's credentials
  decide who it acts for and which tools it sees: `createMcpEndpoint` from
  `@anbase/mcp/http`, served with `mcpFetchHandler` (Cloudflare Workers, Bun,
  Deno) or `mcpElysiaPlugin` from `@anbase/mcp/elysia`. In an anbase
  project, `anbase add mcp` generates and mounts it (see "The mcp CLI
  module").

## What it exports

`@anbase/mcp` (no runtime import of the SDK, only its types):

| Export | What it is |
|---|---|
| `defineTool(server, logger, spec, authorize, run)` | Registers one tool; `run` returns data. With an object `output` schema, advertises it as `outputSchema` and returns `structuredContent` |
| `ToolSpec<Input, Output>` | `{ name, title, description, input, output?, behaviour?, structured? }`; `structured` (default true for an object `output`) advertises `outputSchema` and returns `structuredContent`, `false` keeps text-only results |
| `registerStructuredTool(server, spec, run, options)` | Registers a tool whose `run(args, extra)` builds its own `CallToolResult`; `extra.signal` (`ToolCallExtra`) aborts when the client cancels or the connection closes (the SDK's `ctx.mcpReq.signal`); anything `run` throws reaches the caller only as `options.unexpected()` |
| `StructuredToolSpec`, `StructuredToolOptions` | `{ name, title, description, input, output (object schema), behaviour }`; `{ onUnexpected(error, tool), unexpected?: () => CallToolResult }` |
| `ToolBehaviour`, `toolAnnotations(behaviour)` | `{ effect, idempotent?, openWorld? }` to the four MCP hints, all set explicitly |
| `TOOL_EFFECTS`, `TOOL_EFFECT` | `read`, `write` (adds or updates), `destructive` (may overwrite or delete) |
| `ok(payload)`, `structuredOk(payload)` | A result as JSON text; the same plus `structuredContent` |
| `fail(message, code?)` | An error result as JSON text `{ error, code }` |
| `toolError(error, data?)`, `ToolErrorInit`, `ToolNextStep` | An error result with `structuredContent` `{ ok: false, error: { code, message, hint?, next? }, data? }`; `next` entries name a `tool` and its `arguments`, or a `command`, and `when` |
| `UNEXPECTED_FAILURE`, `INTERNAL_FAILURE_CODE` | `{ code: "INTERNAL", message: "The operation could not be completed." }`: what every masked failure returns, from `runGuarded` and `registerStructuredTool` alike |
| `runGuarded(authorize, produce, logger, present?)` | The authorize, run, mask sequence `defineTool` wraps; `present` turns the value into the result (default `ok`) |
| `guardedCall(authorize, produce, logger, present?)` | `runGuarded` plus how the call ended: `{ result, outcome, code? }`, `outcome` one of `GUARDED_OUTCOMES` (`ok`, `refused` for a client-safe `AppError`, `failed` for anything masked) |
| `CallToolResult` | The SDK's result type, re-exported |

`@anbase/mcp/server` (imports the SDK at runtime):

| Export | What it is |
|---|---|
| `createMcpServer({ name, version, instructions? })` | An SDK `McpServer`; `instructions` reach the client at connect time |
| `serveStdio(factory, options)` | Serves one client until its input ends, on MCP 2026-07-28 and (unless `legacy` is `reject`) the 2025-era protocol; options below |
| `LEGACY_OPENINGS`, `LEGACY_OPENING`, `LegacyOpening` | `serve`, `reject`: what a client opening with the 2025-era `initialize` handshake gets |
| `MCP_SERVE_DEFAULTS` | `{ legacy: "serve" }` |
| `resourceNotFound(uri, message?)`, `ResourceNotFoundError` | A `resources/read` miss as MCP 2026-07-28 gives it: JSON-RPC `-32602` with `data` exactly `{ uri }`, which 2.x clients rebuild as `ResourceNotFoundError`; throw it from a read callback |
| `McpServer`, `Transport` | The SDK's types, re-exported |
| `McpServerFactory<Principal>` | a function from the principal to an `McpServer` (or a promise of one): every transport builds the server through one |
| `serve(transport, factory, options)` | Serves over the transport named by data (`MCP_TRANSPORT.stdio` today, options as for `serveStdio`) |
| `MCP_TRANSPORTS`, `MCP_TRANSPORT`, `TransportOptions` | `["stdio"]` today; each transport's options |

`serveStdio` / `serve(MCP_TRANSPORT.stdio, ...)` options:

| Option | Type | Default | Effect |
|---|---|---|---|
| `principal` | your type | required | passed to the factory |
| `stdin` | `Readable` | `process.stdin` | where requests are read |
| `stdout` | `Writable` | fd 1 through the `process.stdout.write` in place when serving started | where protocol messages go |
| `transport` | `Transport` | a stdio transport over `stdin`/`stdout` | replaces the pipe: a socket, or one half of an in-memory pair in tests; serving ends when it closes |
| `legacy` | `LegacyOpening` | `serve` | `reject` answers a 2025-era opening with the SDK's unsupported-protocol-version error, so only 2026-07-28 clients connect |
| `onError` | `(error: Error) => void` | none | errors outside any request (an unreadable frame, a refused 2025-era opening, a failed write); without it they are dropped |
| `maxSubscriptions` | `number` | the SDK's, 1024 | how many `subscriptions/listen` streams one connection may hold; one more is refused with `-32603` |

## Protocol version

`serveStdio` serves through the SDK's own `serveStdio` entry, which reads the
client's opening and pins one server from your factory to the connection:

| Client opens with | Served on | Factory called |
|---|---|---|
| a 2026-07-28 request (`server/discover`, or any request carrying the per-request `_meta` envelope) | 2026-07-28 | once |
| the 2025-era `initialize` handshake (Claude Code and most clients today) | the version it asked for (`2025-11-25` and earlier); refused with `legacy: "reject"` | once; again if a discarded 2026-07-28 probe came first |

A hand-built `McpServer` connected with `server.connect(transport)` speaks
the 2025-era protocol only, whatever SDK version is installed: always serve
through `serveStdio` (or `serve`). Under 2026-07-28 a list-changed
notification reaches only a client that opened a `subscriptions/listen`
stream; the SDK routes it there, so a tool registered after connect is still
announced.

## Annotations

The spec defaults `destructiveHint` and `openWorldHint` to true when a tool
leaves them out, so a client treats an unannotated read tool as destructive.
`behaviour` sets all four:

| `effect` | `readOnlyHint` | `destructiveHint` | `idempotentHint` default | `openWorldHint` default |
|---|---|---|---|---|
| `read` | true | false | true | false |
| `write` | false | false | false | false |
| `destructive` | false | true | false | false |

`idempotent` and `openWorld` override the defaults (`openWorld: true` for a
tool that reaches a registry, a git remote or an API).

## Usage

```ts
import { defineTool, TOOL_EFFECT } from "@anbase/mcp";
import { createMcpServer, serveStdio } from "@anbase/mcp/server";
import { createLogger } from "@anbase/logger";
import { z } from "zod";

// stdout carries the protocol: log to stderr.
const logger = createLogger({ name: "my-mcp", destination: process.stderr });

function build() {
  const server = createMcpServer({
    name: "my-mcp",
    version: "1.0.0",
    instructions: "Start with ping.",
  });
  defineTool(
    server,
    logger,
    {
      name: "ping",
      title: "Ping",
      description: "Answers pong",
      input: z.object({}),
      output: z.object({ reply: z.string() }),
      behaviour: { effect: TOOL_EFFECT.read },
    },
    () => {}, // authorize: throw to refuse
    () => ({ reply: "pong" }),
  );
  return server;
}

await serveStdio(build, { principal: "local" });
```

A tool whose results carry their own shape, failures included:

```ts
import { registerStructuredTool, structuredOk, toolError, TOOL_EFFECT } from "@anbase/mcp";

registerStructuredTool(
  server,
  {
    name: "run",
    title: "Run",
    description: "Runs",
    input: z.object({ mode: z.enum(["ok", "refuse"]) }),
    output: z.object({ ok: z.boolean() }).passthrough(),
    behaviour: { effect: TOOL_EFFECT.write },
  },
  async ({ mode }) => {
    if (mode === "refuse") {
      return toolError({
        code: "NOT_READY",
        message: "Not ready",
        next: [{ tool: "run", arguments: { mode: "ok" }, when: "retry" }],
      });
    }
    return structuredOk({ ok: true });
  },
  { onUnexpected: (error, tool) => logger.error({ err: error, tool }, "tool failed") },
);
```

Both are taken from `tests/structured.test.ts`.

Testing a server in process, on 2026-07-28 (from the same file): serve one
half of an in-memory pair, and give the client the other.

```ts
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { MCP_TRANSPORT, serve } from "@anbase/mcp/server";

const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
void serve(MCP_TRANSPORT.stdio, () => build(), { principal: "test", transport: serverSide });
const client = new Client(
  { name: "test", version: "0.0.0" },
  { versionNegotiation: { mode: { pin: "2026-07-28" } } },
);
await client.connect(clientSide);
client.getNegotiatedProtocolVersion(); // "2026-07-28"
```

Leave out `versionNegotiation` (or pass `mode: "legacy"`) to test as a
2025-era client. Both halves of the pair must come from one package
(`@modelcontextprotocol/client` here).

## Error masking rules (`runGuarded`)

- Success: `ok(result)`, or `structuredOk(result)` when the tool declares an
  object output schema.
- A thrown `AppError` (`@anbase/errors`) with `status < 500`:
  `fail(error.message, error.code)`, so the text is `{ "error": "<message>",
  "code": "bad_request" }`.
- Anything else (a bare `Error`, a 5xx `AppError`, a driver exception, an
  output that fails its schema): `fail("The operation could not be
  completed.", "INTERNAL")`; the real error goes to `logger.error({ err },
  "mcp tool failed")`, never to the caller.
- `authorize` and `run` share these rules: throw `ForbiddenError` (or another
  client-safe `@anbase/errors` class) for a refusal the caller should read.

## Transports

`serveStdio` writes protocol messages through the `process.stdout.write` in
place when it started, so code that later points `process.stdout.write`
elsewhere (to keep a command's own output off the protocol) does not break
the stream. Pass `stdout` to write somewhere else (a file descriptor writer,
a test stream), or `transport` to replace the pipe. It resolves once stdin
ends (or the `transport` closes) and closes the server.

Every stdio transport takes an `McpServerFactory<Principal>` and calls it
once per connection for its one principal. Over HTTP, `createMcpEndpoint`
builds a server per request, for the principal that request authenticated
as (next section).

## Serving MCP over HTTP (`@anbase/mcp/http`)

`createMcpEndpoint` is an MCP Streamable HTTP endpoint on the SDK's
`createMcpHandler`. For every request it:

1. with `allowedHosts` set, refuses a `Host` header naming any other host
   (`403`, the SDK's `hostHeaderValidationResponse`): this is the DNS
   rebinding check;
2. refuses a browser `Origin` naming a host other than the one the request
   was sent to (`403`), so a page on another site cannot call it with the
   visitor's cookies; a request with no `Origin` (every non-browser MCP
   client) passes. This alone does not stop DNS rebinding: there the browser
   sends the attacker's name as both `Host` and `Origin`, so they match;
3. calls `authenticate(request)`: a principal goes on, `null` or `undefined`
   is answered `401` with `WWW-Authenticate: Bearer`, a `Response` is
   answered as it is (an RFC 9728 challenge), a thrown client-safe
   `AppError` keeps its status and code, anything else is logged and
   answered `500` `INTERNAL`;
4. builds a server holding only the tools `tools(principal)` returns, so a
   principal never sees or calls another's tools;
5. runs each call through the same guard as `defineTool` (an `AppError`
   below 500 keeps its message and code, anything else is `INTERNAL`), caps
   the serialised result at `maxResultBytes`, and reports it to `onCall`.

It speaks MCP 2026-07-28 and, unless `legacy` is `reject`, serves 2025-era
clients statelessly, one request at a time (their `GET` and `DELETE` session
calls are answered `405`).

```ts
import { ForbiddenError } from "@anbase/errors";
import { createLogger } from "@anbase/logger";
import { TOOL_EFFECT } from "@anbase/mcp";
import { createMcpEndpoint, mcpFetchHandler, mcpTool, type ToolCallContext } from "@anbase/mcp/http";
import { z } from "zod";

interface Caller {
  user: string;
  team: string;
  admin: boolean;
}

const whoami = mcpTool(
  {
    name: "whoami",
    title: "Who am I",
    description: "The caller's user and team.",
    input: z.object({}),
    output: z.object({ user: z.string(), team: z.string() }),
    behaviour: { effect: TOOL_EFFECT.read },
  },
  (_args, call: ToolCallContext<Caller>) => ({ user: call.principal.user, team: call.principal.team }),
);

const purge = mcpTool(
  {
    name: "purge",
    title: "Purge",
    description: "Deletes everything.",
    input: z.object({ confirm: z.boolean() }),
    behaviour: { effect: TOOL_EFFECT.destructive },
  },
  () => ({ purged: true }),
  {
    authorize: (args) => {
      if (!args.confirm) throw new ForbiddenError("Pass confirm: true.");
    },
  },
);

const endpoint = createMcpEndpoint<Caller>({
  info: { name: "my-app", version: "1.0.0" },
  authenticate: async (request) => lookUpBearerToken(request), // Caller | null | Response
  tools: (caller) => (caller.admin ? [whoami, purge] : [whoami]),
  logger: createLogger({ name: "mcp" }),
  onCall: (call) => meter(call.principal.team, call.tool, call.outcome),
});

export default mcpFetchHandler(endpoint); // a module Worker; answers /mcp, 404 elsewhere
```

Taken from `tests/endpoint.test.ts` and `tests/adapters.test.ts`, which run
a real SDK client against it on both protocol eras. On Elysia:

```ts
import { mcpElysiaPlugin } from "@anbase/mcp/elysia";

app.use(mcpElysiaPlugin(endpoint, { path: "/mcp" }));
```

`@anbase/mcp/http` exports:

| Export | What it is |
|---|---|
| `createMcpEndpoint(config)` | The endpoint: `{ fetch(request), notify, close() }`; `fetch` answers any path (the adapters route) |
| `mcpTool(spec, run, options?)` | A tool for `tools(principal)`: the same `ToolSpec` `defineTool` takes (annotations from `behaviour`, an object `output` as `outputSchema`); `run(args, call)` and `options.authorize(args, call)` get `call.principal` and `call.signal`; `options.maxResultBytes` overrides the endpoint's cap for this tool |
| `McpTool<Principal>` | What `mcpTool` returns: `{ name, register(server, serving) }`; implement it yourself only to register a tool some other way |
| `mcpFetchHandler(endpoint, options?)` | `{ fetch }` for a module Worker, Bun or Deno; `path` (default `/mcp`) and `notFound` (default `404` `not_found`) |
| `McpToolCall<Principal>` | What `onCall` hears: `{ principal, tool, outcome, code?, durationMs }` |
| `MCP_CALL_OUTCOMES`, `MCP_CALL_OUTCOME` | `ok`, `refused` (a client-safe `AppError`), `failed` (masked), `too_large` |
| `RESULT_TOO_LARGE_CODE` | `RESULT_TOO_LARGE`, the code of a result over the cap |
| `MCP_ENDPOINT_DEFAULTS` | `{ maxResultBytes: 262144, legacy: "serve", allowedOriginHosts: [], allowedHosts: [], path: "/mcp", pluginName: "anbase-mcp" }`; also exported, with `LEGACY_OPENINGS`, from `@anbase/mcp/defaults`, which loads no SDK code |
| `McpAuthenticate<Principal>` | `(request) => Principal \| Response \| null \| undefined`, sync or async |
| `McpRequestCheck` | `(request) => Response \| undefined`, sync or async: a check before `authenticate` |
| `refusalResponse({ status, code, message, wwwAuthenticate? })` | A coded refusal `{ error: { code, message } }` with its challenge header; what the generated token modes answer |
| `unauthenticatedResponse()`, `authenticateFailedResponse(error, logger)`, `sameHostOrigin(hosts)`, `hostAllowlist(hosts)` | The defaults behind `unauthenticated`, `authenticateFailed`, `checkOrigin` and `allowedHosts`, to wrap in your own hooks |
| `MCP_ENDPOINT_ADAPTERS` | `fetch-handler`, `elysia-plugin` |

`@anbase/mcp/elysia` exports `mcpElysiaPlugin(endpoint, { path?, name? })`:
every method on `path` (default `/mcp`), body left unparsed so the SDK reads
it; `name` (default `anbase-mcp:<path>`) is what Elysia deduplicates plugins
by. `elysia` is an optional peer: only this subpath needs it.

`createMcpEndpoint` options:

| Option | Type | Default | Effect |
|---|---|---|---|
| `info` | `{ name, version, instructions? }` | required | the server's identity, sent to clients |
| `authenticate` | `McpAuthenticate<Principal>` | required | who the request acts for (above); a principal must not itself be a `Response` |
| `tools` | `(principal) => McpTool[]`, sync or async | required | the principal's tools, built per request: keep it cheap |
| `logger` | `Logger` (`@anbase/logger`) | required | masked errors, `onCall` failures and transport errors |
| `onCall` | `(call) => void \| Promise<void>` | none | after every tool call, awaited before the result is sent; a throw is logged, never shown |
| `maxResultBytes` | positive whole number | `262144` | largest serialised tool result (the whole `CallToolResult` as JSON, UTF-8); `Infinity`, `0` or a fraction throws when the endpoint is built. A tool's own `maxResultBytes` replaces it for that tool, higher or lower |
| `tooLarge` | `({ tool, bytes, maxBytes }) => CallToolResult` | `fail(..., "RESULT_TOO_LARGE")`, asking for a narrower request | the result sent in place of one over the cap; a throw is logged and the default is sent |
| `unauthenticated` | `(request) => Response` | `401`, `WWW-Authenticate: Bearer`, `{ error: { code: "unauthenticated", message } }` | the answer when `authenticate` returns null or undefined |
| `authenticateFailed` | `(error, request) => Response` | `authenticateFailedResponse`: a client-safe `AppError` keeps its status and code, anything else is logged and answered `500` `INTERNAL` | the answer when `authenticate` throws |
| `allowedHosts` | `string[]` (hostnames) | none: no `Host` check | the `Host` values let through; set it (`localhost`, `127.0.0.1`) wherever DNS rebinding matters: a server bound to localhost or a private network |
| `allowedOriginHosts` | `string[]` (hostnames) | none | browser origins let through besides the request's own host |
| `checkOrigin` | `McpRequestCheck`, sync or async | the same-host check above | replaces the `Origin` check (`() => undefined` turns it off); async, so it can read an allowlist from a store |
| `legacy` | `serve` \| `reject` | `serve` | `reject` lets only MCP 2026-07-28 clients in |
| `responseMode` | `auto` \| `sse` \| `json` | the SDK's, `auto` | `auto` answers JSON and upgrades to SSE only when a tool sends progress first; `json` drops those notifications (and the SDK warns on the console once) |
| `maxRequestBodySize` | bytes | the SDK's, 4 MiB | larger bodies are answered `413` before parsing |
| `keepAliveMs` | ms | the SDK's, 15000 | SSE keep-alive interval, `0` off |
| `onTransportError` | `(error) => void` | `logger.warn` | requests the SDK refused (bad JSON, an unsupported protocol version, a `GET` on the stateless leg) |

On Cloudflare Workers: `@anbase/mcp/http` imports no Node API, and the SDK
picks its Workers build (a JSON Schema validator without `new Function`)
through the `workerd` export condition. Checked with wrangler 4.149: the
bundle above runs under `wrangler dev`, and a real client lists and calls
tools on both protocol eras. A Worker serves each request in full, and keeps
streaming an SSE response while the client stays connected (Cloudflare's
Workers limits: no wall-clock limit while connected, CPU time only); no
Durable Object is needed. A tool that needs `env` reads it with
`import { env } from "cloudflare:workers"`, or build the endpoint inside
`fetch(request, env)`.

## Dev introspection tools (`@anbase/mcp/dev`, `@anbase/mcp/dev-elysia`)

Tools for the coding agent working on a project locally, never for a
deployed server: recent errors, logs and request traces, the route list,
the database schema, read-only SQL and the project's typecheck. In a
generated project add them with `anbase add dev-mcp` (the `anbase-dev-mcp`
skill), which wires everything below behind an environment gate; use these
exports directly only in a backend anbase did not generate.

`@anbase/mcp/dev` (no framework import):

| Export | What it is |
|---|---|
| `devTools(sources, options?)` | `McpTool[]` for `createMcpEndpoint`'s `tools`: one tool per source given, every one `readOnlyHint: true` |
| `DevToolSources` | `{ logs?, requests?, routes?, database?, typecheck? }`, the ports below |
| `DevToolOptions` | `tools` (which of `DEV_TOOL_NAMES`), `logLimit`/`maxLogLimit`, `traceLimit`/`maxTraceLimit`, `queryMaxRows`, `queryTimeoutMs`, `refusedFunctions`, `refusedRelations`, `readKeywords`, `readRole`, `maxSqlLength`, `maxFilterLength`, `excludedSchemas`; defaults in `DEV_TOOLS_DEFAULTS` |
| `DEV_TOOL_NAMES`, `DEV_TOOL`, `DevToolName` | `recent_errors`, `recent_logs`, `list_routes`, `db_schema`, `query_db`, `recent_traces`, `typecheck` |
| `DEV_TOOLS_DEFAULTS` | `logLimit` 100, `maxLogLimit` 500, `traceLimit` 20, `maxTraceLimit` 200, `queryMaxRows` 200, `queryTimeoutMs` 5000, `readRole` `pg_read_all_data`, `maxSqlLength` 20000, `maxFilterLength` 200, `logCapacity` (the log ring's own default), `requestCapacity` 200, `maxStackLength` 4000, `typecheckScript` `typecheck`, `scriptCommand` `["bun", "run"]`, `scriptTimeoutMs` 300000, `scriptKillGraceMs` 5000, `scriptExitSettleMs` 1000, `maxScriptOutput` 20000, `excludedSchemas` |
| `DEV_MCP_ENDPOINT_DEFAULTS` | `{ path: "/dev-mcp", allowedHosts: ["localhost", "127.0.0.1", "[::1]"] }` (the SDK's localhost names) |
| `createRequestRecorder({ capacity?, maxStackLength? })`, `RequestRecorderOptions` | an in-memory `DevRequestSource` an adapter feeds (default 200 requests, 4000 stack characters) |
| `runReadOnlyQuery(database, sql, options?)`, `ReadOnlySqlOptions` | the guard `query_db` runs (below), usable on its own; options `timeoutMs`, `refusedFunctions`, `refusedRelations`, `readKeywords`, `readRole`, `maxRows` |
| `assertReadStatement(sql, { refusedFunctions?, refusedRelations?, readKeywords? })` | the first step alone |
| `DEV_SQL_ERROR_CODES`, `DEV_READ_KEYWORDS`, `DEV_ROW_SOURCE_KEYWORDS`, `DEV_REFUSED_FUNCTIONS`, `DEV_REFUSED_RELATIONS`, `DEV_RISKY_ROLES` | `QUERY_REFUSED`, `QUERY_FAILED`, `UNSAFE_EXECUTOR`; the first keywords that read; those wrapped under a row limit; the function and relation names refused; the roles whose members can act outside a transaction |
| `POSTGRES_JS_ONE_STATEMENT` | the postgres.js query options that send one statement per message |
| `packageScriptRunner({ dirs, script?, command?, timeoutMs?, maxOutput?, killGraceMs?, exitSettleMs? })`, `SCRIPT_MISSING_CODE` | a `DevScriptRunner` for `typecheck` (below) |

| Port | Shape | Tool |
|---|---|---|
| `DevLogSource` | `entries({ minLevel?, limit?, requestId? })`, `written`: `@anbase/logger`'s `createLogRing` fits | `recent_logs` |
| `DevRequestSource` | `traces(limit)`, `errors(limit)` of `DevRequestTrace` (`requestId`, `method`, `path`, `route`, `status`, `startedAt`, `durationMs`, `spans[{ event, durationMs, error? }]`, `error?{ name, message, code?, stack?, event }`) | `recent_traces`, `recent_errors` |
| `DevRouteSource` | `routes()` of `{ method, path }` | `list_routes` |
| `DevDatabase` | `transaction(work)`: runs `work(execute)` in one transaction, rolled back when it throws; `execute(sql)` runs one statement and returns its rows | `db_schema`, `query_db` |
| `DevScriptRunner` | `run()` resolving `{ script, cwd, command, exitCode, timedOut, durationMs, output, truncated }` | `typecheck` |

### What keeps `query_db` read only

Three layers each stop a different kind of harm, and none of them alone is
enough:

- **The transaction stops writes, and only writes.** A read-only
  transaction lets a function act outside it (a replication slot, a file
  read, a signal) and lets caller SQL change session settings.
- **The role stops privileges Postgres checks when the query starts**:
  EXECUTE on a function (`pg_read_file`, `pg_hba_file_rules`,
  `pg_current_logfile`). Such a check has run before any caller expression,
  so it holds whatever the query does next.
- **The name lists stop what the role cannot**: functions that check their
  privilege while they run (replication slots check REPLICATION, signals
  check membership as they execute), `set_config`, which can reset the role
  mid-query (`set_config('role','none',true)` puts the login role back for
  the rest of the statement), functions that run SQL held in a string or
  read a relation named by one, where any name can be built by
  concatenation, and catalogs that hold credentials, which the read role
  can otherwise read.

In order:

1. **Keywords and names, before anything is sent.** The text must start
   (after comments and parentheses) with one of `readKeywords` (`SELECT`,
   `WITH`, `TABLE`, `VALUES`, `EXPLAIN`, `SHOW`), use no Unicode-escape
   identifier (`U&"..."`), name none of `refusedFunctions`
   (`DEV_REFUSED_FUNCTIONS`: `set_config`; replication slot and origin
   functions (`pg_*replication_slot*`, `pg_logical_*`,
   `pg_replication_origin*`); WAL, backup and recovery; other sessions;
   session advisory locks (`pg_advisory_lock*`, `pg_try_advisory_lock*`);
   statistics resets; server files (`pg_read_file`, `pg_read_binary_file`, `pg_stat_file`, `pg_ls_*`, `pg_file_*`,
   `lo_import`, `lo_export`); and `ts_stat`, `ts_rewrite`, the
   `*_to_xml` family and `dblink*`), and none of `refusedRelations`
   (`DEV_REFUSED_RELATIONS`: `pg_authid`, `pg_shadow`, `pg_user_mapping`,
   `pg_user_mappings`, `pg_subscription`). An entry ending in `*` refuses
   every name that starts with it. Names are matched anywhere in the text,
   case-insensitively, quoted or schema-qualified. Refusal: `QUERY_REFUSED`.
2. **One statement per message.** Once per adapter it proves the adapter
   refuses two statements sent as one (`SELECT 1; SELECT 1` must fail with
   SQLSTATE 42601); otherwise every query answers `UNSAFE_EXECUTOR`, since
   `SELECT 1; COMMIT; DROP ...` would end the read-only transaction.
3. **A read-only transaction.** `SET TRANSACTION READ ONLY`, checked with
   `SHOW transaction_read_only`, under `SET LOCAL statement_timeout`, always
   rolled back.
4. **The read role.** When the session may take `readRole` (Postgres 14's
   `pg_read_all_data`, which a superuser always may), it runs `SET LOCAL ROLE
   pg_read_all_data` and checks the role it landed in is plain: not a
   superuser, no `REPLICATION` attribute, not a member of `DEV_RISKY_ROLES`
   (`pg_read_server_files`, `pg_write_server_files`,
   `pg_execute_server_program`, `pg_signal_backend`). A session that cannot
   take it runs as itself only when it is plain itself; otherwise every query
   answers `UNSAFE_EXECUTOR`. A least-privilege app role (the `db` module's
   `db.appRole`) runs as itself.
5. **Session locks: released.** Advisory locks are open to every role and
   outlive a rollback, so it runs `pg_advisory_unlock_all()` before and after
   the statement, and again in a fresh transaction after one that failed.
   Give the adapter a connection of its own (`max: 1`), so nothing a query
   leaves on a connection reaches the app's pool.
6. **Size.** With `maxRows` (the tool always passes `queryMaxRows`), a
   statement that yields rows (`SELECT`, `WITH`, `TABLE`, `VALUES`) is sent,
   after its trailing `;` and comments are dropped, as `SELECT * FROM
   (<sql>) AS dev_query LIMIT maxRows + 1`, so the server never sends more;
   `query_db` answers `rowCount` (rows returned) and `truncated` (more
   existed).

A Postgres error answers `QUERY_FAILED` with `SQLSTATE <code>: <message>`.
Through `query_db` (wrapped, checked live on Postgres 14): a data-modifying
`WITH` answers `0A000` (it must be at the top level), `SELECT INTO` `42601`,
`FOR UPDATE` `25006`, a function the read role lacks (`nextval` included)
`42501`, several statements `42601`, the timeout `57014`. `runReadOnlyQuery`
without `maxRows` runs the text as it is, where a data-modifying `WITH` and
`SELECT INTO` answer `25006`.

Functions the project itself defines with `SECURITY DEFINER` run as their
owner, whatever the session's role: none of the above can see inside one,
so do not give the database such functions that act outside a transaction,
or add them to `refusedFunctions`. The postgres.js adapter, on a connection
of its own:

```ts
import postgres from "postgres";
import { type DevDatabase, POSTGRES_JS_ONE_STATEMENT } from "@anbase/mcp/dev";

const devSql = postgres(databaseUrl, { max: 1 });
const devDatabase: DevDatabase = {
  transaction: (work) =>
    devSql.begin((tx) => work((text) => tx.unsafe(text, [], POSTGRES_JS_ONE_STATEMENT))),
};
```

`POSTGRES_JS_ONE_STATEMENT` is `{ prepare: false, simple: false }`:
postgres.js sends `unsafe` text with no parameters over the simple protocol,
which runs several statements, unless `simple` is `false` (its own source;
its types leave the option out); step 2 catches a release that drops it.

`packageScriptRunner` reads each of `dirs` in order and runs `script`
(default `typecheck`) in the first whose `package.json` has it, as
`<command> <script>` (default `bun run typecheck`) in its own process group.
After `timeoutMs` (default 300000) the group gets SIGTERM, then SIGKILL
`killGraceMs` (default 5000) later; a script that exits while a child it
started holds its output open settles `exitSettleMs` (default 1000) after
its exit; the group is killed when the run ends and when the server process
exits. The result keeps the last `maxOutput` characters (default 20000). No
dir with the script answers `SCRIPT_MISSING`, listing each dir's scripts.
Calls during a run share it.

`@anbase/mcp/dev-elysia`:

| Export | What it is |
|---|---|
| `createDevMcpElysia({ path?, recorder?, allowClient?, onRefused?, recordPath? })` | `{ requests, routes, plugin(endpoint) }`: `plugin` is a function plugin to `.use()` on the app (or the routes barrel); it records every request through Elysia's global `trace` (each lifecycle step timed, the first error kept with its step) and an `onAfterResponse` hook, lists the routes of the app it is mounted on, and answers MCP at `path` (default `/dev-mcp`, hidden from the OpenAPI document) |
| `allowClient(address, request)` | who may call it; default `isLocalClient`: a loopback address (`127.0.0.0/8`, `::1`, IPv4-mapped) and none of `DEV_PROXY_HEADERS` (`Forwarded`, `X-Forwarded-For`, `X-Real-IP`, `CF-Connecting-IP`), since a proxy or tunnel on this machine connects from loopback for a client anywhere. An unknown address (no Bun server, as under `app.handle`) is refused |
| `onRefused(request, address)` | the answer to a refused client; default `refuseRemoteClient`: 403 `DEV_MCP_REMOTE_REFUSED` |
| `isLoopbackAddress(address)`, `isLocalClient`, `refuseRemoteClient`, `DEV_PROXY_HEADERS`, `DEV_MCP_REMOTE_REFUSED_CODE`, `TRACED_EVENTS` | the pieces above; the steps recorded (`request` to `mapResponse`) |

```ts
import { createLogRing } from "@anbase/logger";
import { createRequestRecorder, DEV_MCP_ENDPOINT_DEFAULTS, devTools } from "@anbase/mcp/dev";
import { createDevMcpElysia } from "@anbase/mcp/dev-elysia";
import { createMcpEndpoint } from "@anbase/mcp/http";

const logs = createLogRing();
const dev = createDevMcpElysia({ recorder: createRequestRecorder({ capacity: 200 }) });
const endpoint = createMcpEndpoint({
  info: { name: "billing-dev", version: "0.0.0" },
  authenticate: () => ({ local: true }),
  tools: () => devTools({ logs, requests: dev.requests, routes: dev.routes }),
  logger,
  allowedHosts: DEV_MCP_ENDPOINT_DEFAULTS.allowedHosts,
});
export const devRoutes = dev.plugin(endpoint); // new Elysia().use(devRoutes)...
```

- **Mount it only where a gate is open.** It traces every request; the
  endpoint authenticates nobody (`allowClient` and `allowedHosts` are what
  keep it local).
- **Behind a proxy on the same machine, a remote client looks local** unless
  the proxy adds one of `DEV_PROXY_HEADERS`; nginx's default `proxy_pass`
  adds none, so add `proxy_set_header X-Forwarded-For $remote_addr;` (or do
  not proxy the dev path).
- **Errors come from the trace, not `onError`**, so an error plugin that
  answers first (`@anbase/elysia`'s `errorPlugin`) does not hide them.
- **`recent_traces` reads after the response**: Elysia runs after-response
  hooks once the response is handed back, so a trace appears a moment after
  its request ends.

## The mcp CLI module

In a project anbase generated, `anbase add mcp` writes the endpoint onto the
backend (`requires` base, anbase, shared and backend; not in any preset):

```sh
anbase add mcp --dry-run           # lists every file, install and answer
anbase add mcp --yes
anbase add mcp --yes --answer mcp.auth=mcp-token --answer mcp.scopes=read   # with auth.mcpOAuth
```

| File | Owner | Content |
|---|---|---|
| `apps/backend/src/lib/mcp.ts` | anbase: rewritten while unedited when an answer changes | `mcpEndpoint = createMcpEndpoint<McpCaller>({ authenticate, logger, maxResultBytes, legacy, allowedOriginHosts, allowedHosts, ...mcpApp })`, a logger named `mcp` on the project's `LOG_LEVEL`, the `McpCaller` type for the auth mode, and the `McpApp` type the tools file satisfies |
| `apps/backend/src/routes/mcp.ts` | anbase: rewritten while unedited | `mcpRoutes = mcpElysiaPlugin(mcpEndpoint, { path })`, mounted on the routes barrel (`.use(mcpRoutes)`), so the Bun entry and a `backend-workers` Worker both serve it |
| `apps/backend/src/<dir>/tools.ts` | the project, seeded once | `mcpApp`: `info` (the app name, version `0.0.0`) and `tools(caller)`, empty; add `onCall`, `tooLarge`, `unauthenticated`, your own `logger` or any other endpoint option here, and it wins over the generated value |
| `apps/backend/src/<dir>/authenticate.ts` | the project, seeded once, with `auth=custom` only | `McpCaller` (`{ id }`) and `authenticate`, which returns null: every request is refused `401` until you write it |
| `apps/backend/package.json` | - | `@anbase/mcp`, `@anbase/logger`, and `zod` unless the backend already declares it |

| Answer | Type | Default | Effect |
|---|---|---|---|
| `mcp.path` | lowercase path, not under `/api`, `/api/auth`, `/api/webhooks` or `auth.publishedPrefix` | `auth.mcpResourcePath` with `mcp-token`/`mcp-auth`, else `/mcp` (recorded as unset, so it follows) | the route; with token auth it must equal `auth.mcpResourcePath`, the resource tokens are issued for |
| `mcp.auth` | `custom`, `session`, `mcp-token`, `mcp-auth` | `custom` | `custom`: the seeded `authenticate.ts`. `session`: a better-auth session (`McpCaller` is `auth.api.getSession`'s result; needs `auth`). `mcp-token`: the auth module's `mcpGuard`, answering its RFC 9728 challenge on a refusal with a coded body `{ error: { code, message } }`, `code` the guard's refusal (`missing`, `expired`, `insufficient_scope`...) (`McpCaller` is `AccessTokenPrincipal`; needs `auth.mcpOAuth`). `mcp-auth`: an access token or an API key through `createMcpAuth` (`McpCaller` is `McpPrincipal`; needs `auth.mcpOAuth` and `auth.apiKeys`) |
| `mcp.scopes` | comma-separated, each one of `auth.mcpScopes`, or empty | empty | scopes every request's token or key must hold; only with `mcp-token`/`mcp-auth` |
| `mcp.maxResultBytes` | 1 to 67108864 | `262144` | the endpoint's `maxResultBytes` |
| `mcp.legacy` | `serve`, `reject` | `serve` | the endpoint's `legacy` |
| `mcp.allowedOriginHosts` | comma-separated lowercase hostnames, or empty | empty | the endpoint's `allowedOriginHosts` |
| `mcp.allowedHosts` | comma-separated lowercase hostnames, or empty | empty (no `Host` check) | the endpoint's `allowedHosts`; set `localhost,127.0.0.1` for a backend reachable only locally |
| `mcp.dir` | lowercase directory name | `mcp` | where `tools.ts` (and `authenticate.ts`) are seeded, under `apps/backend/src` |

A tool in the seeded file:

```ts
// apps/backend/src/mcp/tools.ts
import { mcpTool, type ToolCallContext } from "@anbase/mcp/http";
import { z } from "zod";
import type { McpApp, McpCaller } from "../lib/mcp";

const whoami = mcpTool(
  {
    name: "whoami",
    title: "Who am I",
    description: "The caller's id.",
    input: z.object({}),
    output: z.object({ id: z.string() }),
    behaviour: { effect: "read" },
  },
  (_args, call: ToolCallContext<McpCaller>) => ({ id: call.principal.id }),
);

export const mcpApp = {
  info: { name: "app", version: "0.0.0" },
  tools: () => [whoami],
} satisfies McpApp;
```

Checked end to end: `anbase init app --preset api`, `anbase add mcp`, this
file and an `authenticate.ts` checking a bearer token, then `bun
src/index.ts`; a real MCP client listed and called `whoami` on both protocol
eras through the backend's request-id, error and access-log plugins, an
anonymous request got `401` and a foreign `Origin` `403`.

Changing it later: `anbase upgrade mcp --answer mcp.<key>=<value> --apply` in
a managed project (the two generated files fast-forward or merge); in a
create-once project, `anbase add mcp --force --answer mcp.<key>=<value>
--yes`, which rewrites each generated file only while it is as generated
and warns `EDIT_KEPT` otherwise. With token auth, re-applying `auth` with a
new `auth.mcpResourcePath` moves the route too, in either order.

Gotchas:

- `mcp-token`, `mcp-auth` and `session` need the auth module (and its
  answers) first: `anbase add mcp --answer mcp.auth=mcp-token` before `auth`
  exits 1 with `mcp: auth=mcp-token needs the auth module (anbase add auth)`,
  and removing `auth` (or turning `auth.mcpOAuth` off) while `mcp` uses it is
  refused the same way, before anything is written.
- The endpoint is a URL people and agents see, so it stays off `/api`:
  publish it on the product's own origin (`https://example.com/mcp`) and route
  that path to the backend in the front proxy, as the MCP OAuth resource
  already is.
- `anbase remove mcp` deletes the two generated files and the barrel mount
  while they are as generated (an edited one stays, with a `MANUAL_STEP`
  warning, and so does its mount), keeps `src/<dir>/` (your code), and so
  keeps `@anbase/mcp` installed while those files import it: delete them,
  then `bun remove @anbase/mcp`.
- Behind a front proxy that rewrites `Host` to the backend's own name, a
  browser `Origin` naming the public host fails the same-host check (`403`):
  set `mcp.allowedOriginHosts` to the public host (and `mcp.allowedHosts`, if
  set, to the host the backend receives).
- `tools(caller)` runs on every request, `tools/list` included: look the
  caller's permissions up once per request, not once per tool.
- The endpoint has no rate limit of its own: limit callers inside
  `authenticate` (`@anbase/rate-limit`'s `rateLimiter`, keyed by the
  caller, throwing `RateLimitedError`, which keeps its `429`) or in the front
  proxy.
- `mcp.scopes` set with `custom` or `session` is refused (`scopes apply to
  auth=mcp-token or mcp-auth`); clear it with `--answer mcp.scopes=`.

## Moving from `@anbase/mcp` 0.3 (SDK 1.x)

`@anbase/mcp` 0.4 replaces `@modelcontextprotocol/sdk` 1.x with
`@modelcontextprotocol/server` 2.x (the SDK split into `server` and `client`
packages; `sdk` stays on 1.x and the 2025-era protocol).

- `bun update @anbase/mcp`. Tools written with `defineTool` and
  `registerStructuredTool` need no change: `ToolCallExtra` still carries
  `signal`, now taken from the SDK's `ctx.mcpReq.signal`.
- Serve through `serveStdio`/`serve` and the server speaks 2026-07-28 too;
  2025-era clients keep working (`legacy: "serve"`).
- The `McpServer` type is now 2.x's. Code that imports from
  `@modelcontextprotocol/sdk` next to `@anbase/mcp` moves to
  `@modelcontextprotocol/server` (`McpServer`, types, `ResourceTemplate`,
  `ProtocolError` in place of `McpError`, `ProtocolErrorCode` in place of
  `ErrorCode`), `@modelcontextprotocol/server/stdio` and
  `@modelcontextprotocol/client` (+ `/stdio`); add each with `bun add` (the
  client is usually a devDependency, for tests).
- A `server.registerTool` callback written by hand gets `(args, ctx)`:
  `extra.signal` is `ctx.mcpReq.signal`. A `registerResource` call needs its
  metadata argument (`{}` when there is none).
- A resource that is not found answers JSON-RPC `-32602` (the SDK maps a
  thrown `-32002` to it); throw `new ResourceNotFoundError(uri.href, message)`
  from `@modelcontextprotocol/server`.
- Tests that wired `InMemoryTransport` straight into `server.connect` still
  run, on the 2025-era protocol; to test 2026-07-28, serve the pair through
  `serve` as above.
- zod 3 schemas are not accepted; `@anbase/mcp` already requires zod 4.

## Adopting it in an existing server

- `bun update @anbase/mcp`. `ok` and success results are unchanged.
- Add `behaviour` to every `defineTool` spec; without it the tool advertises
  no hints.
- A tool with an object `output` now advertises it as `outputSchema` and
  returns `structuredContent`; pass `structured: false` to keep the
  text-only result.
- Error text gains a `code` key (`{ "error": "...", "code": "bad_request" }`):
  a caller that compared the whole text must compare the `error` key.
- Point the logger at stderr when serving over stdio.

## Common mistakes

| Mistake | Why it's wrong | Fix |
|---|---|---|
| Calling `server.registerTool` directly | Skips the guard, the hints and the result shape; internal error messages can reach the AI caller | `defineTool` or `registerStructuredTool` |
| No `behaviour` on a read tool | Clients assume `destructiveHint: true` and `openWorldHint: true`, and may ask the user before every call | `behaviour: { effect: TOOL_EFFECT.read }` |
| A failure's `structuredContent` that does not fit the output schema | A 1.x SDK client checks `structuredContent` against `outputSchema` even when `isError` is true and throws `Structured content does not match the tool's output schema` (2.x clients skip the check on errors) | Make the output schema accept the failure shape (`toolError` returns `{ ok, error, data }`), or return failures without `structuredContent` (`fail`) |
| Expecting a broken factory to fail at startup | The SDK builds the server on the client's first message, not when `serveStdio` starts: a factory that throws (bad settings) answers that message with `-32603`, closes the connection, and only then does `serveStdio` reject with its error | Validate settings before calling `serveStdio`, or let its rejection end the process with your own coded error, as `anbase mcp` does |
| Extra keys in a not-found error's `data` | A 2.x client rebuilds `ResourceNotFoundError` only while `data` is exactly `{ uri }`; with more keys it is a plain `-32602` Invalid Params | `resourceNotFound(uri, message)`, with anything else in `message` |
| `server.connect(new StdioServerTransport())` on a server you built | Speaks the 2025-era protocol only: a client pinned to 2026-07-28 cannot connect | `serveStdio(factory, { principal })` |
| Logging to stdout from a stdio server | One log line corrupts the protocol stream | `createLogger({ ..., destination: process.stderr })` |
| Throwing a bare `Error` whose message should reach the caller | Only `AppError` subclasses below 500 pass their message | Throw `BadRequestError`, `ConflictError`, `NotFoundError`... |
| Building a permission model into `@anbase/mcp` | The package is deliberately permission-agnostic | Write `authorize` in the project |
| One MCP server for every caller, checking permissions inside each tool | A tool the caller may not use still shows up in `tools/list`, and one forgotten check leaks across tenants | `createMcpEndpoint` with `tools(principal)` returning only that principal's tools |
| Mounting the SDK's `createMcpHandler` on an Elysia route that parses the body | Elysia reads the JSON first and the SDK finds the body used | `mcpElysiaPlugin` (or `parse: "none"` on your own route) |
| Returning a huge listing from a tool | A client truncates it or the model loses the thread; one call can return megabytes | Page the tool's output; `maxResultBytes` turns an oversized result into `RESULT_TOO_LARGE` |

## Don't hand-roll this

Skip writing your own `registerTool` wrapper, annotation defaults,
try/catch-and-mask boilerplate, `CallToolResult` helpers or stdio wiring per
project: this package provides them, tested against the real SDK.
