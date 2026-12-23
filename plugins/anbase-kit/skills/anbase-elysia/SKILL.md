---
name: anbase-elysia
description: Use `@anbase/elysia` to wire request id, error handling, access logging, analytics capture, per-route rate limiting, and a minimum-client-version gate into any Elysia HTTP service, and to pick how that service gets served - Bun/Docker, Cloudflare Workers, or mounted inside a Next.js app. Load when building or reviewing an Elysia app - "add request id", "onError handler", "access log", "wire @anbase/errors into Elysia", "map AppError to HTTP status in Elysia", "response schema failure returns 422", "validation error status", "log one line per request", "x-request-id header", "capture an event per request", "enter a PostHog/analytics context in Elysia", "analytics context on Cloudflare Workers", "enterWith is not implemented", "rate limit an Elysia route", "protect a route with a session", "require a signed-in user on an Elysia route", "auth macro for Elysia", "resolve the current user/principal in Elysia", "per-route permission check", "force header-only client key behind a proxy/container", "block a stale client version", "deploy Elysia to Cloudflare Workers", "run Elysia on Workers", "mount Elysia in Next.js route handlers", "Elysia in a Docker container", or when a route that matches nothing (404) needs the same request id / error body / access-log line as a matched route. Also load when someone is about to write an Elysia `.derive()` for request-scoped state and needs to know why `onRequest`/`onAfterResponse` is required instead.
---

# @anbase/elysia

Elysia plugins: request id, an `onError` handler over `@anbase/errors`, an access-log line per response, request-scoped analytics context and capture over `@anbase/analytics`, a per-route rate-limit guard over `@anbase/rate-limit`, a per-route session guard that resolves the caller and refuses with a coded error, and a per-route minimum-client-version guard over `@anbase/version-gate` - plus hexagonal runtime selection (Bun/Docker vs Cloudflare Workers) and a Next.js Route Handler mount. Zero business logic - see the `anbase` skill for install/proposal process.

## What it exports (`src/index.ts`)

- `requestIdPlugin` - a ready-made `Elysia` instance, no factory call needed. `createRequestIdPlugin(options?: ResolveRequestIdOptions)` is the factory it's built from (`requestIdPlugin = createRequestIdPlugin()`) - reach for the factory when a custom `generate` is needed, since the ready-made instance takes none.
- `errorPlugin(logger: Logger, options?: ErrorPluginOptions)` - factory plugin, maps errors to `@anbase/errors` wire shape. `ErrorPluginOptions = { resolve?: ErrorResolver; validationStatus?: Partial<ValidationStatusTable> }`, `ErrorResolver = (error: Error) => AppError | undefined` - an optional seam for a third-party error type this package can't know about (Better Auth's `APIError`, Stripe's, a driver's), tried after the built-in mappings and before the unclassified fallback. Two instances sharing a `logger` but different `resolve` functions don't collapse into one - see the seed note below. `validationStatus` sets the HTTP status per Elysia validation type - see "Validation failures: request vs response" below.
- `DEFAULT_VALIDATION_STATUS`, `ELYSIA_VALIDATION_TYPES`, `ElysiaValidationType`, `UNMAPPED_VALIDATION_TYPE` (`"unmapped"`), `VALIDATION_STATUS_KEYS`, `ValidationStatusKey`, `ValidationStatusTable` - the default status table `errorPlugin` applies to Elysia `ValidationError`s, the closed list of validation types it is keyed by, the fallback key for a type not in that list, and their types.
- `accessLogPlugin(logger: Logger, options?: AccessLogOptions)` - factory plugin, one log line per response. `AccessLogOptions = { skipPaths?: readonly string[]; isProbe?: (path: string) => boolean; generate?: () => string }` - all three fold into the seed alongside the logger, the same reason and mechanism as `errorPlugin`'s `resolve` - see the seed note below. `isProbe`, when it matches, logs that one line at `warn` with `type: "scanner"` instead of the usual `info` line - not a second line. Defaults to never matching. `isProbePath` (a curated substring list of the paths every internet-facing service gets scanned on - WordPress paths, dotfiles, `phpmyadmin`, `/.git`, `actuator`, etc.) and its backing `DEFAULT_PROBE_PATTERNS` are exported so a consumer composes rather than re-derives the list from its own 404s. `generate` overrides the fallback request-id generator (`resolveRequestId`'s own `crypto.randomUUID()` default) - see the seed note below. The logged `status` is the returned `Response`'s own status when a handler returns one (an auth library's handler, a proxied upstream) - Elysia leaves `set.status` at 200 in that case; `analyticsCapturePlugin` reports status the same way.
- `analyticsContextPlugin(port: AnalyticsPort, options: AnalyticsContextPluginOptions)` - `onRequest`, enters a request-scoped analytics context via an injected `resolveContext(request)` - which header/cookie/claim carries distinctId/sessionId is the consumer's own convention, not assumed here. `analyticsCapturePlugin(port, options?)` - `onAfterResponse`, captures one event per response; `skipPaths`, `shouldCapture`, `eventName` and `properties` are all options, none hardcoded. Both take an `@anbase/analytics` `AnalyticsPort` the same way `errorPlugin` takes a `Logger` - see the "Analytics" section below. `analyticsContextPlugin` is Bun/Node only.
- `analyticsContextAround(port: AnalyticsPort, options: AnalyticsContextAroundOptions): WorkerAround` - the Cloudflare Workers counterpart of `analyticsContextPlugin`: wraps the whole request in `port.withContext(resolveContext(request), next)`. Same options (`AnalyticsContextAroundOptions` is `AnalyticsContextPluginOptions`). Pass it as, or compose it into, `createElysiaApp("cloudflare-worker", ...)`'s `around` - see "Analytics on Cloudflare Workers" below.
- `analyticsFlushAround(port: AnalyticsPort, options?: AnalyticsFlushAroundOptions): WorkerAround` - after the app answers (or throws), registers `port.flush()` with the request's `ctx.waitUntil`, so events a batching client holds are sent before the Worker stops. `AnalyticsFlushAroundOptions = { onFlushError?, waitUntil?, afterResponse? }`; `waitUntil` also makes it usable outside the Worker adapter. See "Delivering analytics events from a Worker" below.
- `rateLimitGuard(port: RateLimiterPort, options?: RateLimitGuardOptions)` - a `.macro()` plugin over `@anbase/rate-limit`'s `RateLimiterPort`, opted into per-route with `{ rateLimit: { key, subject } }`. `options` injects the error taxonomy (`errors: RateLimitErrorPort`, default `anbaseRateLimitErrors`), the trusted client-IP header list, and `resolveClientKey?: ResolveClientKey` - an escape hatch that replaces `defaultClientKey` entirely for the `by: "caller"` path (see "Forcing header-only resolution" below). Its `beforeHandle` awaits `port.admit` (the port is async since `@anbase/rate-limit` 0.3.0); on Cloudflare Workers pass `durableObjectRateLimiter`, since `memoryRateLimiter` is per isolate there and enforces nothing.
- `sessionGuard(resolve: ResolvePrincipal<P>, options?: SessionGuardOptions<P>)` - a `.macro()` plugin, opted into per route with `{ session: true }`, `{ session: { scope: true } }` or `{ session: { permissions: [...] } }`; the handler reads `principal` and `scopeId`. `namedSessionGuard(name, resolve, options?)` is the same guard under another route option. `SessionGuardOptions = { scopeOf?, authorize?, errors?, contextKeys? }`; refusals go through `SessionGuardErrorPort` (default `anbaseSessionGuardErrors`, codes `SESSION_GUARD_ERROR_CODES`). Also exports `DEFAULT_SESSION_GUARD`, `SessionGuardConfigError` and the types `Authorize`, `PermissionCheck`, `ResolvePrincipal`, `ScopeOf`, `SessionContext`, `SessionContextKeys`, `SessionRequirement`, `SessionRouteOption`, `SessionGuardErrorCode`. See "Protecting routes with a session" below.
- `defaultClientKey(request, server, trustedHeaders?)` - the client-key derivation `{ by: "caller" }` resolves to (socket address, then each trusted header in turn, defaulting to `DEFAULT_TRUSTED_CLIENT_HEADERS`, which is `cf-connecting-ip` **only** - see the trusted-header note below), falling back to a fixed `unknown` bucket. Exported standalone to compose with.
- `RATE_LIMIT_SUBJECT_KINDS`, `type RateLimitSubjectKind` - the closed set `["caller", "key"]` the `subject` discriminant is drawn from.
- `versionGateGuard(lookup: VersionGateLookup, options?: VersionGateOptions)` - a `.macro()` plugin over `@anbase/version-gate`, opted into per-route with `{ versionGate: true }` (same shape as this codebase's own `auth: true` macro). `lookup(platform): VersionRequirement | undefined` is caller-supplied - the package has no opinion on platform keys. `options` overrides the two header names read (`platformHeader`/`versionHeader`, defaulting to `x-client-platform`/`x-client-version`). Throws `ForbiddenError('...', { reason: "upgrade_required", ...})` only when the resolved requirement's `minimumVersion` is confirmed higher than the client's - see "Version gating" below.
- `contextOf(request)`, `trackRequest(request, requestId)`, `type RequestContext` - the shared `WeakMap<Request, RequestContext>` (`{ requestId, startedAt }`) the other plugins read/write.
- `seedOf(dependency: object)` - identity-based seed generator used internally by the factory plugins.
- `ELYSIA_RUNTIMES`, `type ElysiaRuntime` - the closed set `["bun", "cloudflare-worker"]`.
- `createElysiaApp(runtime, build, options?)` - constructs the `Elysia` instance for the chosen runtime and hands it to `build`, returning `BunElysiaApp<App>` = `{ app, serve }` for `"bun"` (`serve(port)` wraps `.listen()`) or `CloudflareWorkerApp<App>` = `{ app, fetch }` for `"cloudflare-worker"` (built eagerly, at module scope). There `app` is the compiled instance (`export type App = typeof worker.app`) and `fetch(request, env?, ctx?)` is the Worker handler. `options` (`CloudflareWorkerOptions`) is `{ around?: WorkerAround }`, Workers only.
- Worker request scope (`worker-scope.ts`): `workerEnv<Env>()`, `workerContext<Ctx>()`, `currentWorkerContext()` (the ctx, or `undefined` outside a Worker call), `runInWorkerScope({ env, ctx }, fn)`, `composeWorkerArounds(...layers)`, `composeWorkerScopes(...layers)`, `type WorkerScopeLayer`, `type WorkerAround`, `type WorkerScope`, `type WorkerExecutionContext`, and `WorkerScopeMissingError` (a plain `Error`, not an `AppError`; `.missing` one of `WORKER_SCOPE_PARTS`: `scope`, `env`, `ctx`). See "Worker env and ctx per request" below.
- `toNextRouteHandlers(app)` - wraps `app.fetch` into the seven Next.js Route Handler verb exports (`GET`/`HEAD`/`POST`/`PUT`/`PATCH`/`DELETE`/`OPTIONS`).

Single file per plugin in `src/`: `request-id-plugin.ts`, `error-plugin.ts`, `access-log-plugin.ts`, `analytics-context-plugin.ts`, `analytics-context-around.ts`, `analytics-flush-around.ts`, `analytics-capture-plugin.ts`, `rate-limit-guard.ts`, `session-guard.ts`, `version-gate-guard.ts`, `request-context.ts`, `seed.ts`, `worker-scope.ts`. Runtime selection: `select-elysia-runtime.ts`, `adapters/bun.ts`, `adapters/cloudflare-worker.ts`, `to-next-route-handlers.ts`.

## Runtime targets

The `adapter` Elysia uses can only be set at `new Elysia({ adapter })`
construction (verified against Elysia's own `.d.ts` - there is no method to
change it afterward), so `createElysiaApp` builds the instance itself from a
`build` callback rather than accepting an already-built app.

```ts
import { createElysiaApp, requestIdPlugin } from "@anbase/elysia";

// Docker, or any generic Bun-process host - a Cloudflare Container included,
// it's still just a Bun process, no separate "docker" runtime exists.
const { serve } = createElysiaApp("bun", (app) =>
  app.use(requestIdPlugin).get("/", () => "ok"),
);
serve(3000);

// Cloudflare Workers - wrangler.jsonc needs compatibility_date >= 2025-06-01
// for this adapter, plus node:async_hooks for the request scope (default from
// 2026-08-04, else the nodejs_compat flag). Returns { app, fetch } - the build
// happens eagerly right here, at module scope (see "Eager build on Cloudflare
// Workers" below).
const worker = createElysiaApp("cloudflare-worker", (app) =>
  app.use(requestIdPlugin).get("/", () => "ok"),
);
export type App = typeof worker.app;
export default { fetch: worker.fetch };

// Mounted inside a Next.js app (app/api/[[...slug]]/route.ts) - pair this
// with "bun", not "cloudflare-worker": a Route Handler just needs .fetch,
// and Next.js's own build already handles whichever target *it* deploys to.
import { toNextRouteHandlers } from "@anbase/elysia";
const { app: nextApp } = createElysiaApp("bun", (app) =>
  app.use(requestIdPlugin).get("/", () => "ok"),
);
export const { GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS } =
  toNextRouteHandlers(nextApp);
```

### Eager build on Cloudflare Workers

Workers imposes two restrictions on a Worker's module ("global") scope that
point in *opposite* directions for this call:

- **Module scope forbids generating randomness, I/O, or timers.** This is
  why `seedOf` (used by `errorPlugin`/`accessLogPlugin`) is a monotonic
  counter, not `crypto.randomUUID()` - a counter is plain synchronous code,
  safe at module scope. See `seed.ts`.
- **Request-handling scope forbids `eval`/`new Function`.** Elysia's own
  `.compile()` generates its optimized dispatcher this way internally
  (confirmed directly against `elysia`'s installed `dist/compose.js`, which
  calls the `Function(...)` constructor to synthesize the compiled route
  handler). Calling `.compile()` lazily inside `fetch()` throws `Code
  generation from strings disallowed for this context` on real `workerd` -
  reproduced empirically, not just inferred from docs.

Building eagerly, at module scope, is the only place that satisfies both:
no randomness happens there (`seedOf`'s counter), and dynamic codegen is
allowed there (Workers' startup phase, given
`compatibility_date >= 2025-06-01`). So `createElysiaApp` builds and
`.compile()`s the app the moment it's called - calling
`createElysiaApp("cloudflare-worker", build)` at module scope and exporting
`{ fetch: worker.fetch }` (or the whole result) is the correct and only safe
usage; deferring the build into `fetch()` breaks the codegen constraint
instead of the randomness one.

### Worker env and ctx per request

Elysia's `handle` takes only the request, so `fetch(request, env, ctx)` runs
it inside one `AsyncLocalStorage` scope holding `{ env, ctx }`:

- `workerEnv<Env>()` / `workerContext<Ctx>()` read them anywhere in the
  request: `derive`, a route, `onError`, a 404. `Env` is your own binding
  type, cast without a runtime check (as Hono's `Bindings` and
  `cloudflare:workers`' `env` are); to validate, parse it:
  `schema.parse(workerEnv<unknown>())`.
- Outside a request both throw `WorkerScopeMissingError` with `missing:
  "scope"`; a scope opened without `env` or `ctx` throws with `"env"` or
  `"ctx"`.
  `errorPlugin` logs its message and `missing`; the client gets only the
  generic `internal` body.
- `around: (next, request) => Promise<Response>` runs inside the scope,
  around the app: nest a per-request client (a database, a bucket) around
  `next()`, or return a `Response` without calling it to short-circuit.
- `composeWorkerArounds(a, b, ...)` nests layers with `a` outermost.
- `runInWorkerScope({ env, ctx }, fn)` opens the same scope for a
  `scheduled` or `queue` handler, or a test.
- `composeWorkerScopes(a, b, ...)` nests `WorkerScopeLayer`s
  (`<T>(next: () => Promise<T>) => Promise<T>`), `a` outermost. A scope
  wraps any work, not only a request, and every scope is also a
  `WorkerAround`: build the layers once, pass the scope as `around`, and
  reuse it for a Workflow run and each of its steps:

  ```ts
  const scope = composeWorkerScopes((next) => runWithDatabase(next));
  export const around: WorkerAround = scope;
  export const runInBindings = <T>(env: Env, ctx: WorkerExecutionContext, fn: () => Promise<T>) =>
    runInWorkerScope({ env, ctx }, () => scope(fn));
  ```

  A layer that reads the request (`analyticsContextAround`) stays a
  `WorkerAround`; compose it with `composeWorkerArounds`.
- `currentWorkerContext()` tells code shared by a Bun entry and a Worker
  entry which one it runs in, without the throw `workerContext()` gives
  outside a Worker call.
- Needs `node:async_hooks` on workerd: a compatibility date at or after
  `2026-08-04` has `nodejs_compat` by default; an older one needs the
  `nodejs_compat` (or `nodejs_als`) flag.
- `analyticsContextPlugin` does not work on workerd: it calls the port's
  `enterContext`, backed by `AsyncLocalStorage.enterWith()`, which Workers
  does not implement. Compose `analyticsContextAround` into `around`
  instead (see "Analytics on Cloudflare Workers").

```ts
import {
  composeWorkerArounds,
  createElysiaApp,
  type WorkerAround,
  workerEnv,
} from "@anbase/elysia";
import { build } from "./app";
import { runWithPostgresDb, schema } from "./db";

type Env = { HYPERDRIVE: { connectionString: string } };

const database: WorkerAround = (next) =>
  runWithPostgresDb(
    { url: workerEnv<Env>().HYPERDRIVE.connectionString, schema },
    next,
  );

const worker = createElysiaApp("cloudflare-worker", build, {
  around: composeWorkerArounds(database),
});

export type App = typeof worker.app;
export default { fetch: worker.fetch };
```

## The `onRequest`/`onAfterResponse`-not-`derive` gotcha

Elysia's `derive` only runs for a request that matches a registered handler. A request to a path with no matching route (a 404) never reaches `derive` - so a request-id, error-mapped body, or access-log line built on `derive` would silently be missing for every unmatched route.

All three plugins here instead track state on `onRequest` (which fires for every request, matched or not) and read it back on `onAfterResponse` / inside `onError` (both of which also fire for unmatched routes), keyed by the `Request` object itself via a `WeakMap` (`request-context.ts`). `requestIdPlugin` still exposes `requestId` through `.derive({ as: "global" })` for handler code to read conveniently on matched routes, but the header/tracking itself is set in `onRequest` first - `derive` here is just a convenience read of what `onRequest` already wrote, never the primary write path.

If you're porting an error/request-id pattern from another framework or from memory, and it uses `derive` as the single source of truth, that pattern will drop 404s. Don't copy it as-is.

## Usage

From the package's own `README.md` and `tests/elysia.test.ts`:

```ts
import { accessLogPlugin, errorPlugin, requestIdPlugin } from "@anbase/elysia";
import { createLogger } from "@anbase/logger";
import { Elysia } from "elysia";

const logger = createLogger({ name: "api" });

new Elysia()
  .use(requestIdPlugin)
  .use(errorPlugin(logger))
  .use(accessLogPlugin(logger, { skipPaths: ["/healthz"] }))
  .get("/", () => "ok")
  .listen(3000);
```

Reading the request id in a handler (from `tests/elysia.test.ts`):

```ts
const app = new Elysia().use(requestIdPlugin).get("/", ({ requestId }) => ({
  requestId,
}));
```

Throwing a typed error and getting the matching wire shape:

```ts
import { NotFoundError } from "@anbase/errors";

new Elysia()
  .use(requestIdPlugin)
  .use(errorPlugin(logger))
  .get("/missing", () => {
    throw new NotFoundError("invoice not found");
  });
// -> 404 { code: "not_found", message: "invoice not found", requestId, ... }
```

`errorPlugin` maps:
- a thrown `AppError` (from `@anbase/errors`) -> its own `code`/`status` as-is
- A `MethodNotAllowedError` with `allowed` now sends `Allow` (RFC 9110 §15.5.6 requires it on a 405); a 405 thrown without `allowed` still has no `Allow`, so pass the methods. An `UnsupportedMediaTypeError` with `accepted` sends `Accept` (§15.5.16). Each list is joined with `, `; without it, no header is added
- Elysia's own `ValidationError` -> the status its `type` maps to in the validation-status table: request input -> `UnprocessableError` (422, with `issues`); a `response` schema failure -> masked `internal` (500), issues logged, never sent (see below)
- Elysia's own `NotFoundError` -> `@anbase/errors` `NotFoundError` (404)
- Elysia's own `ParseError` -> `@anbase/errors` `BadRequestError` (400)
- Elysia's own `InvalidFileType` (a `t.File({ type })` field whose bytes are not one of the declared types; Elysia checks them with the optional `file-type` package) -> the `fileType` status of the validation-status table, which follows `body` unless you set it (422 by default, with `issues`), one issue `{ path: "/<field>", message: "Expected a file of type image/png" }`. Before it answered 500. The path comes from Elysia's `body.<field>` name; anything else (Elysia's fallback is the uploaded file's own name) gives path `""`, so a file name is never echoed
- if none of the above matched and `options.resolve` was given, tries it next
- anything still unmatched (a bare `Error`, a typo, a driver exception) -> masked as `internal` (500); the real error is logged via `logger.error({ err: error, requestId }, "unhandled error")` but the response body never repeats the message

### Validation failures: request vs response

`response` schemas are safe to declare. A request that fails its `body`,
`query`, `params`, `headers` or `cookie` schema is the caller's mistake and
answers 422 with `issues`. A handler whose return value fails its `response`
schema is a server bug: it answers the same masked 500 body as any unexpected
error (`code: "internal"`, `message: "Something went wrong."`, no `issues`),
so the internal shape of what the handler returned never reaches the wire.
The issues go to the injected logger instead, as one `error` line:
`{ requestId, validationType: "response", issues: [{ path, message }] }`,
message `"validation failed on a server-side value"`. Each logged issue
carries only the schema path and the schema's own expectation (for example
`Expected string`), never the value the handler returned: Elysia's
human-readable summary quotes the failing value (`... but found: 42`) and its
error message embeds it too, so neither the summary nor the raw `err` is
logged on this path. A custom schema error message that itself interpolates
the value would still be logged as written.

```ts
import { t } from "elysia";

new Elysia()
  .use(requestIdPlugin)
  .use(errorPlugin(logger))
  .get("/me", () => loadProfile(), {
    response: t.Object({ id: t.String(), name: t.String() }),
  });
// handler returns { id: 1 } by mistake
// -> 500 { code: "internal", message: "Something went wrong.", requestId, issues: undefined }
// log: { level: 50, requestId, validationType: "response", issues: [...] }
```

Default table (`DEFAULT_VALIDATION_STATUS`), keyed by Elysia's
`ValidationError.type`:

| `type` | Raised by | Status | Body |
|---|---|---|---|
| `body` | request body schema | 422 | `issues` |
| `query` | query schema | 422 | `issues` |
| `params` | path params schema | 422 | `issues` |
| `headers` | headers schema (default compiled handler) | 422 | `issues` |
| `header` | headers schema (`aot: false` handler) | 422 | `issues` |
| `cookie` | cookie schema | 422 | `issues` |
| `message` | WebSocket message schema | 422 | `issues` |
| `property` | a custom `t.*` type (`t.Numeric`, `t.Date`, `t.ObjectString` ...) failing its own decode or encode; it cannot tell request from response, so it fails closed | 500 | generic, issues logged |
| `response` | response schema | 500 | generic, issues logged |
| `env` | startup `env` validation (never reaches a request) | 500 | generic, issues logged |
| `unmapped` (fallback key) | any other `type`, such as one a newer Elysia adds | 500 | generic, issues logged |
| `fileType` (`FILE_TYPE_VALIDATION`, not an Elysia `type`) | a `t.File({ type })` upload of another type (`InvalidFileType`) | the `body` status (422) unless set | `issues` |

`validationStatus: { fileType: 415 }` answers a wrong upload type with 415
`unsupported_media_type` while body shape failures keep 422; with only
`body: 400`, wrong upload types answer 400 too.

Override the status per type with `validationStatus` (type
`Partial<ValidationStatusTable>`, default `{}`, merged over the table above;
a key left out or set to `undefined` keeps its default):

| Status you set | Effect |
|---|---|
| 400-499 | the body carries `issues`; its `code` is the `@anbase/errors` code for that status (400 `bad_request`, 401 `unauthenticated`, 403 `forbidden`, 409 `conflict`, 413 `content_too_large`, 415 `unsupported_media_type`, 422 `unprocessable`, 429 `rate_limited` ...), or `"unprocessable"` when no code owns the status (418) |
| 500-599 | generic `internal` body, issues logged with the request id |
| anything else (200, 422.5, 700) | `errorPlugin(...)` throws a `RangeError` when built: `validationStatus.body must be an integer HTTP error status from 400 to 599, got 200.` |

The `unmapped` key takes an override like any other type and fails closed by
default. `validationStatus: { unmapped: 422 }` would put the issues of every
type Elysia adds in future on the wire before you have checked which side
they come from, so keep it at 500 or above unless you have checked.

```ts
app.use(
  errorPlugin(logger, {
    validationStatus: { body: 400, query: 400 },
  }),
);
// POST with a bad body -> 400 { code: "bad_request", issues: [...] }
```

Adopting it: `bun update @anbase/elysia`. No code change is needed. What
changes on the wire: a `response` (or `property`) schema failure that used
to answer 422 with `issues` now answers 500 with the generic body. A client
or test that asserted the old 422 on a response mismatch must expect 500, or
restore it with `validationStatus: { response: 422 }` (which puts the
internal shape back on the wire - only for a service whose responses are not
sensitive). Request validation is unchanged.

### Mapping a third-party error type with `resolve`

`@anbase/elysia` stays free of any dependency on Better Auth, Stripe, or
whatever else a consuming service uses - the consumer supplies the one thing
the package can't know:

```ts
import { AppError } from "@anbase/errors";
import { isAPIError } from "better-auth";

const resolveBetterAuthError = (error: Error) =>
  isAPIError(error)
    ? new AppError(codeForStatus(error.statusCode), error.message)
    : undefined;

app.use(errorPlugin(logger, { resolve: resolveBetterAuthError }));
```

Returning `undefined` leaves the error unclassified (still masked to
`internal`), so a resolver only needs to handle the types it recognizes.

**Two `errorPlugin`s sharing a `logger` but different `resolve` functions
need different seeds**, or Elysia's dedup-by-`name`+`seed` silently collapses
the second registration - confirmed directly against the installed
`elysia` source, which returns early with no diagnostic on a repeat
`checksum(name + JSON.stringify(seed))`. `errorPlugin` already folds
`options.resolve` into its seed via `seedOf`, so this is handled for you as
long as each call site passes its own distinct `resolve` function (not the
same function reference reused for two logically different mappings, which
`seedOf`'s identity-based keying would then treat as one).

**Mount shape decides whether two `resolve`s can coexist at all - the seed
only decides whether the second registration survives.** Elysia's dedup
registry lives on whichever instance `.use()` was called on, so two
`errorPlugin`s in separate `.group()`s never collide regardless of seed -
each branch gets its own instance and its own registry. Two sibling
`.use()` calls on the *same* instance are the one case the seed fix
actually matters for, and even there, Elysia's `onError` takes the first
handler that returns a defined value - `errorPlugin`'s handler always does
(it falls back to the raw error, never `undefined`) - so a second sibling's
`resolve` is unreachable either way. **Give each `resolve` its own
`.group()`** (Better Auth's mapping in one branch, Stripe's in another) when
more than one is genuinely needed - that is what the example above's real
usage looks like once there is more than one third-party error source, and
it is the only mount shape where two different `resolve`s actually both run.

### `accessLogPlugin`'s `skipPaths` folds into the seed too, and here it actually matters

Same dedup mechanism, different consequence. `accessLogPlugin(logger, options)`
seeds by `JSON.stringify(options.skipPaths)` alongside the logger when given,
for the identical reason `errorPlugin` folds in `resolve` - two sibling
`.use()` calls sharing a logger but different `skipPaths` would otherwise
collapse onto whichever mounted first, silently dropping the second's
config. Unlike `onError`, `onAfterResponse` doesn't short-circuit - every
surviving instance logs independently - so two correctly-seeded siblings
both genuinely take effect: a path skipped by neither logs once per
instance (twice total), not once. Mounting two access loggers on the same
tree is an unusual shape in the first place; reach for one `accessLogPlugin`
with the union of both skip lists unless per-branch logging destinations are
a real requirement.

`isProbe` folds into the seed the same way `resolve` does - by function
identity via `seedOf`, not by value - since a predicate can't be
meaningfully `JSON.stringify`d. Compose rather than replace `isProbePath`
for a framework-specific probe path (`/wp-json`, `/telescope`,
`/_ignition`):

```ts
const isProbe = (path: string) => isProbePath(path) || path.includes("/wp-json");
accessLogPlugin(logger, { isProbe });
```

`generate` folds into the seed the same way, by function identity. It
overrides the fallback id generator (`crypto.randomUUID()` by default) used
whenever a request carries no adoptable `x-request-id` - for a consumer whose
request-id format is a published wire contract (e.g. a prefixed ULID in every
error envelope), not for changing the header/adoption rules themselves.
`requestIdPlugin` (a ready-made instance) has no way to take an option; use
`createRequestIdPlugin({ generate })` instead when a custom generator is
needed:

```ts
import { createRequestIdPlugin } from "@anbase/elysia";

app.use(createRequestIdPlugin({ generate: () => ulid() }));
```

## Analytics

Two plugins, mounted like the request-id/error/access-log set, both taking an
injected `@anbase/analytics` `AnalyticsPort` rather than constructing one:

```ts
import { analyticsCapturePlugin, analyticsContextPlugin } from "@anbase/elysia";
import { analytics } from "./lib/analytics"; // @anbase/analytics AnalyticsPort

new Elysia()
  .use(requestIdPlugin)
  .use(
    analyticsContextPlugin(analytics, {
      resolveContext: (request) => ({
        distinctId: request.headers.get("x-posthog-distinct-id") ?? undefined,
        sessionId: request.headers.get("x-posthog-session-id") ?? undefined,
      }),
    }),
  )
  .use(analyticsCapturePlugin(analytics, { skipPaths: ["/health"] }))
  .listen(3000);
```

`analyticsContextPlugin` runs on `onRequest`, entering the context as early
as possible so it's visible to `analyticsCapturePlugin`'s later
`onAfterResponse` **and** to arbitrary application code in a route handler
that calls `analytics.capture(...)` without threading distinctId through
itself. `resolveContext` is an injected function, not a fixed header name -
mirrors `errorPlugin`'s `resolve` - since which header/cookie/claim carries
identity is the consumer's own convention.

`analyticsCapturePlugin` defaults to capturing one `"api_request"` event per
response with `{ method, path, status }`, but only when the request's
context has a `distinctId` - an anonymous caller isn't worth capturing under
a throwaway id. All four knobs are options, not hardcoded policy:
`skipPaths` (exact match, same shape as `accessLogPlugin`'s), `shouldCapture`
(full override of the anonymous-skip default), `eventName`, and `properties`
(full override of the default fields). Both plugins seed like
`errorPlugin`/`accessLogPlugin`: the injected port folds in by identity,
`skipPaths`/`eventName` by value, `shouldCapture`/`properties` by function
identity - two differently-configured mounts sharing a port don't collapse
into one.

**Concurrency safety was proven before this plugin pair was written, not
assumed.** `enterContext` is backed by `AsyncLocalStorage.enterWith()`
(`@anbase/analytics`), which the vendor's own docs warn can leak across
unrelated work if the entering call and every later read don't share one
request's async continuation. `analytics-plugins.test.ts` fires 200
concurrent requests through the real `onRequest` → handler →
`onAfterResponse` chain with distinct `distinctId`s and asserts zero
cross-request leakage - a permanent regression guard, not a one-time check.
If Elysia's own hook-dispatch model ever changes in a way that breaks this,
that test is what will catch it.

### Analytics on Cloudflare Workers

Workers' `AsyncLocalStorage` has no `enterWith()`, so `analyticsContextPlugin`
fails there: with posthog-node's Node build every request throws
`asyncLocalStorage.enterWith() is not implemented`, and with its edge build
(what wrangler resolves by default) the context is silently lost, so the
default `analyticsCapturePlugin` captures nothing. Scope the request from
outside the app instead, with `analyticsContextAround` as a Worker `around`
layer; it calls the port's `withContext`, backed by `AsyncLocalStorage.run()`:

```ts
import {
  analyticsContextAround,
  composeWorkerArounds,
  createElysiaApp,
} from "@anbase/elysia";
import { build } from "./app"; // mounts analyticsCapturePlugin(analytics), no analyticsContextPlugin
import { analytics } from "./lib/analytics";

const worker = createElysiaApp("cloudflare-worker", build, {
  around: composeWorkerArounds(
    analyticsContextAround(analytics, {
      resolveContext: (request) => ({
        distinctId: request.headers.get("x-posthog-distinct-id") ?? undefined,
        sessionId: request.headers.get("x-posthog-session-id") ?? undefined,
      }),
    }),
  ),
});

export default { fetch: worker.fetch };
```

| Option | Type | Default | Effect |
|---|---|---|---|
| `resolveContext` | `(request: Request) => AnalyticsContext` | required | Reads `distinctId`/`sessionId`/`properties` off the request; the result scopes everything the request runs, `analyticsCapturePlugin`'s `onAfterResponse` included |

- It runs inside the Worker scope, so `resolveContext` may call
  `workerEnv()`. Put it after any layer it depends on in
  `composeWorkerArounds` (the first layer is outermost).
- Keep `analyticsContextPlugin` out of a Worker's `build`: mounting both
  still calls `enterWith()` on every request.
- A project whose `src/lib/bindings.ts` is generated by `anbase` composes
  `around` there; add the layer in the Worker entry
  (`composeWorkerArounds(around, analyticsContextAround(...))`) rather than
  editing the generated file.
- Concurrency is covered the same way as the plugin: 100 concurrent requests
  through a Worker whose `AsyncLocalStorage.enterWith()` throws, asserting
  each capture carries its own request's `distinctId`.

### Delivering analytics events from a Worker

posthog-node batches events (by default until 20 are queued or 10 seconds
pass) and sends them from a timer. A Worker's request ends when the response
is returned unless work is registered with `ctx.waitUntil`, so without it the
events a request captured are never sent: in `wrangler dev --local` an event
captured by `analyticsCapturePlugin` had still not reached the collector 12
seconds later. Add `analyticsFlushAround` to `around`; it registers
`port.flush()` with `ctx.waitUntil` after every request, which sends the queue
within the same request (50 of 50 concurrent requests delivered in the same
local run):

```ts
import {
  analyticsContextAround,
  analyticsFlushAround,
  composeWorkerArounds,
  createElysiaApp,
} from "@anbase/elysia";
import { build } from "./app"; // mounts analyticsCapturePlugin(analytics)
import { analytics } from "./lib/analytics";
import { logger } from "./lib/logger";

const worker = createElysiaApp("cloudflare-worker", build, {
  around: composeWorkerArounds(
    analyticsFlushAround(analytics, {
      onFlushError: (error) => logger.warn({ err: error }, "analytics flush failed"),
    }),
    analyticsContextAround(analytics, {
      resolveContext: (request) => ({
        distinctId: request.headers.get("x-posthog-distinct-id") ?? undefined,
      }),
    }),
  ),
});

export default { fetch: worker.fetch };
```

| Option | Type | Default | Effect |
|---|---|---|---|
| `onFlushError` | `(error: unknown) => void` | drops the error | Receives a failed flush (the provider unreachable, a non-2xx answer). The promise given to `waitUntil` always fulfils, even when this callback throws, so a failure never shows up as an uncaught rejection in the Worker's logs |
| `waitUntil` | `(promise: Promise<void>) => void` | the Worker request's `ctx.waitUntil`; outside a Worker request, nothing (the flush runs in the background) | Where the flush promise goes: Vercel's `waitUntil` from `@vercel/functions`, Next.js's `after`, or a test that collects the promise and awaits it |
| `afterResponse` | `() => Promise<void>` | one timer turn (`setTimeout(0)`) | Resolves when the request's capture hooks have started; the flush begins after it |

- The flush waits one timer turn first: Elysia runs `onAfterResponse` hooks
  (where `analyticsCapturePlugin` captures) in a `setImmediate` (a microtask
  where there is none) scheduled before the response resolves, and the port's `flush()` waits for every
  capture already started. A capture that starts later, such as one an
  `onAfterResponse` hook makes after awaiting I/O, or one inside your own
  `waitUntil` task, misses this flush: call `await analytics.flush()` at the
  end of that task yourself.
- Streamed responses (a generator handler, server-sent events) miss it too:
  `app.handle` resolves as soon as the stream starts, and Elysia 1.4 runs
  `onAfterResponse` only after the stream has drained (`elysia/dist/compose.mjs`,
  the `afterHandlerStreamListener` loop), so the flush runs first and
  `analyticsCapturePlugin`'s event for that request waits in the queue for a
  later flush, or is lost when the isolate stops. For a streamed route, list
  its path in `analyticsCapturePlugin`'s `skipPaths`, capture its event
  yourself in the generator's `finally`, and flush there:

  ```ts
  .get("/events", async function* () {
    try {
      yield* produceEvents();
    } finally {
      analytics.capture({ event: "stream_closed" });
      workerContext().waitUntil(analytics.flush().catch(() => {}));
    }
  })
  ```
- It flushes on every request, including ones that captured nothing (the
  client returns at once when its queue is empty) and ones where an inner
  layer threw.
- Either order with `analyticsContextAround` works.
- Without an execution context (a test calling `worker.fetch(request)`) the
  flush still runs, in the background, with nothing extending the request.
- `ctx.waitUntil` keeps the Worker alive at most 30 seconds after the
  response (developers.cloudflare.com/workers/runtime-apis/context). With
  posthog-node's defaults one flush can take about 49 seconds
  (`requestTimeout` 10000 ms x 4 attempts + `fetchRetryDelay` 3000 ms x 3
  retries), and a flush waits for one already running. Set
  `requestTimeout`, `fetchRetryCount` and `fetchRetryDelay` on the port so
  the total stays under 30 seconds (see `anbase-analytics`, "Flushing").
- The port is usually built once at module scope and shared by every
  request an isolate serves; the flush sends whatever is queued, other
  requests' events included. PostHog's own Workers guide builds a client per
  request and calls `shutdown()` in `waitUntil`; with a shared port,
  `flush()` is the call, since `shutdown()` stops the client for later
  requests.

## Rate limiting

`rateLimitGuard(port)` is a macro, mounted like the plugins above but opted into per-route with a plain option - `rateLimit: { key }` - the same call-site shape as `query`/`params`/`body`, rather than wiring `beforeHandle` by hand:

```ts
import { errorPlugin, rateLimitGuard, requestIdPlugin } from "@anbase/elysia";
import { memoryRateLimiter } from "@anbase/rate-limit";
import { createLogger } from "@anbase/logger";
import { Elysia } from "elysia";

const logger = createLogger({ name: "api" });
const rateLimit = rateLimitGuard(memoryRateLimiter({ limit: 5, windowMs: 60_000 }));

new Elysia()
  .use(requestIdPlugin)
  .use(errorPlugin(logger))
  .use(rateLimit)
  .post("/login", () => "ok", {
    rateLimit: { key: "login", subject: { by: "caller" } },
  })
  .listen(3000);
```

The limiter itself (`@anbase/rate-limit`'s `RateLimiterPort`) is always injected at mount time, never constructed by this package. `rateLimitGuard(port, options?)` is scoped to that one limiter per mount, seeded by its identity plus the error port's the same way `errorPlugin(logger)`/`accessLogPlugin(logger)` are. `key` namespaces the bucket so two guarded routes never share one even for the same subject - both halves of the bucket id are URI-escaped before being joined, so a colon in either (an IPv6 caller address, a caller-supplied `by: "key"` value) cannot collapse two different pairs onto one bucket.

**Mount shape is what keeps two guards apart, not the seed.** Verified against `elysia@1.4.29`: `.macro()` registers by name on the instance, so two guards mounted on the *same* instance collapse onto the later definition - the earlier route silently inherits the later limiter - while two on separate, non-globally-scoped sub-instances stay independent. Both hold identically whatever the seed says (Elysia's `.macro()` has no `{ as: "global" }` scope option). A project needing two differently-configured limiters at once therefore mounts them on separate sub-instances.

**Upgrading from below `0.3.7`:** `rateLimit: { key }` without a `subject` is
the old shape and does not typecheck on `0.4.0` or later; add the `subject`
described below.

`subject` is **required**, and deliberately so: what a route buckets on is never safe to default. A route reached only by a first-party service puts every end user in one bucket under `by: "caller"` - a cap on the whole product rather than on whoever is abusing it - so `{ by: "caller" }` reads as the assertion that the caller really is the party being limited. `{ by: "key", from }` supplies the project's own vocabulary:

```ts
.post("/login", () => "ok", {
  rateLimit: {
    key: "login",
    subject: {
      by: "key",
      from: (request) => request.headers.get("x-user-id") ?? undefined,
    },
  },
})
```

When `from` returns `undefined` - or a blank string, which is trimmed and treated identically, so drifting whitespace cannot buy a bucket per variant - the request lands in one fixed shared bucket, never the caller: with no server bound the caller key comes from a header, so falling back to it would hand an attacker a fresh bucket per request - nominally limited, effectively unlimited. Unattributable traffic therefore contends with itself, including across call sites; vary `key`, which is already per-route, to separate two unrelated ones.

Denial throws `RateLimitedError` from `@anbase/errors` by default, so it flows through `errorPlugin` like every other `AppError`. A service with its own error taxonomy injects it once rather than adopting anbase's - without that seam, an edge that matches its own base class sees an `@anbase/errors` instance miss every branch and answer 500 instead of 429:

```ts
const rateLimit = rateLimitGuard(limiter, {
  errors: { rejected: (retryAfterMs) => new TooManyRequests(retryAfterMs) },
});
```

By default the client key is the real TCP peer address (`server.requestIP(request)`, unspoofable), then the edge-set `cf-connecting-ip`. The header path only comes up when no live server is bound - Elysia's own `.handle()` test harness, and the Cloudflare Worker adapter, where `server` is null for the whole process lifetime.

`x-forwarded-for` is **not** in the default trusted list. Cloudflare *appends* to it rather than replacing it, and synthesises it from `cf-connecting-ip` when absent - so a request arriving with only `x-forwarded-for` never passed an edge, and its left-most entry is whatever the caller typed. MDN states that a security use such as rate limiting "must only use IP addresses added by a trusted proxy", and consuming the left-most entry is precisely the misconfiguration `express-rate-limit` refuses to start on (`ERR_ERL_PERMISSIVE_TRUST_PROXY`). Which headers to trust is a deployment question, so a service behind a different edge names its own - the trust assertion made deliberately rather than inherited: `rateLimitGuard(limiter, { trustedClientHeaders: ["x-forwarded-for"] })`. With no trusted header present the key falls to a single fixed `unknown` bucket: coarse, fail-closed, never a fresh bucket per request.

### Forcing header-only resolution behind a proxy or container hop

`server.requestIP()` wins over any header whenever it is non-null - correct
for a bare Bun server exposed directly to the internet, wrong the moment the
process only ever accepts a proxy/platform hop's own TCP connection
(Cloudflare Containers, nginx, an ALB, a Kubernetes ingress). The socket
address is then a constant-ish internal one, not the real visitor, so every
caller collapses onto one shared bucket - confirmed directly: Bun's
`server.requestIP(request)` on a real accepted TCP connection is non-null
regardless of any header set on the request.

`resolveClientKey` replaces `defaultClientKey` entirely for the `by:
"caller"` path:

```ts
rateLimitGuard(limiter, {
  resolveClientKey: (request, _server, trustedHeaders) =>
    defaultClientKey(request, null, trustedHeaders),
});
```

or any other resolution strategy - the package cannot know its consumer's
network topology, so this is an escape hatch, the same idiom as
`errorPlugin`'s own `resolve` option (folded into the plugin's `seed` the
same way, when supplied).

## Version gating

`versionGateGuard(lookup)` blocks a client whose version is below a
per-platform minimum, server-side - the same split as rate limiting:
`@anbase/version-gate` is the portable comparison primitive (`checkVersion`,
`compareVersions`), this package is the Elysia wiring.

```ts
import { versionGateGuard } from "@anbase/elysia";

const requirements = {
  ios: { minimumVersion: "2.0.0", meta: { updateUrl: "https://apps.apple.com/..." } },
  android: { minimumVersion: "2.0.0", meta: { updateUrl: "https://play.google.com/..." } },
};

app.use(versionGateGuard((platform) => requirements[platform])).post(
  "/auth/sign-in",
  handler,
  { versionGate: true },
);
```

A `{ versionGate: true }` per-route opt-in - the same shape as this
codebase's `auth: true` macro - so only the routes that need gating
(typically sign-in) carry the cost. Reads `x-client-platform`/
`x-client-version` by default (`platformHeader`/`versionHeader` options
override either name).

**Fails open, not closed**, mirroring `rateLimitGuard`'s treatment of an
unattributable subject: no platform/version header present, an unrecognized
platform key, or an unparseable version string all pass the request through
untouched. Only a version `checkVersion` confirms is `belowMinimum` throws
`ForbiddenError('This client version is no longer supported.', { reason:
"upgrade_required", platform, clientVersion, minimumVersion, ...meta })`. RFC
9110 §15.5.22 scopes `426 Upgrade Required` specifically to protocol
switching, not this use case - a normal 403 carrying structured `detail` is
the right shape, which `@anbase/errors`' `ForbiddenError` already supports.

Reading the client's own installed version, and any UI/banner, stay
consumer-side - this package only enforces.

## Protecting routes with a session

`sessionGuard(resolve, options?)` resolves who a request acts for before the
handler runs, refuses with a coded error when it cannot, and hands the
handler a typed `principal`. Use it on every route that needs a signed-in
caller, instead of an `auth: true` macro written by hand in each project.
Routes that anyone may call simply leave the option off. `resolve` is the
port: any function from a `Request` to the principal (an object), or
`null`/`undefined` when there is none. With better-auth (organization plugin on):

```ts
import { errorPlugin, requestIdPlugin, sessionGuard } from "@anbase/elysia";
import { Elysia } from "elysia";
import { auth } from "./lib/auth";

async function resolvePrincipal(request: Request) {
  const current = await auth.api.getSession({ headers: request.headers });
  if (current === null) return null;
  const organizationId = current.session.activeOrganizationId;
  if (!organizationId) return { ...current, scopeId: null };
  const { adapter } = await auth.$context;
  const member = await adapter.findOne({
    model: "member",
    where: [
      { field: "userId", value: current.user.id },
      { field: "organizationId", value: organizationId },
    ],
  });
  return { ...current, scopeId: member === null ? null : organizationId };
}

const session = sessionGuard(resolvePrincipal, {
  scopeOf: (current) => current.scopeId,
  authorize: ({ principal, permission, scopeId }) => can(principal.user.id, scopeId, permission),
});

new Elysia()
  .use(requestIdPlugin)
  .use(errorPlugin(logger))
  .use(session)
  .get("/me", ({ principal }) => principal.user, { session: true })
  .get("/notes", ({ scopeId }) => listNotes(scopeId), { session: { scope: true } })
  .delete("/notes/:id", ({ params, scopeId }) => deleteNote(scopeId, params.id), {
    session: { scope: true, permissions: ["note:delete"] },
  });
```

Read the membership on every request, as above. better-auth clears
`activeOrganizationId` only in the session that made the change, so a removed
member's other sessions still carry the organization; returning that field
from `scopeOf` unchecked keeps their access.

`can` is your own permission check (better-auth's
`auth.api.hasPermission`, a role table, a policy library). Any other
credential is an adapter too: an API key verifier, an OAuth access-token
guard, or a stub in tests (`sessionGuard((request) => request.headers.get("x-test-user") === "a" ? { id: "a" } : null)`).

| Route option | Checks, in order | Refusal |
|---|---|---|
| `{ session: true }` | `resolve(request)` returned a principal | `errors.unauthenticated()`: 401, code `unauthenticated` |
| `{ session: { scope: true } }` | also `scopeOf(principal)` is a non-empty string | `errors.scopeRequired()`: 403, code `scope_required` |
| `{ session: { permissions: ["a", "b"] } }` | also `authorize` returned `true` for each, in order (anything else refuses) | `errors.forbidden(permission)`: 403, code `permission_denied`, `detail.permission` naming the first refused |

The handler context gets `principal` (the resolver's type) and `scopeId`
(`string | null`: null without `scopeOf`, or when the principal has none),
under the names `contextKeys` sets.

| Option | Type | Default | Effect |
|---|---|---|---|
| `scopeOf` | `(principal) => string \| null \| undefined` | none: `scopeId` is always null | the principal's active scope (account, team, project); a blank string counts as none |
| `authorize` | `({ principal, permission, scopeId, request }) => boolean \| Promise<boolean>` | none | decides one permission; only `true` allows |
| `errors` | `SessionGuardErrorPort` (`unauthenticated()`, `scopeRequired()`, `forbidden(permission)`) | `anbaseSessionGuardErrors` (`@anbase/errors` classes) | what each refusal throws; return your own error classes when your `onError` is not `errorPlugin` |
| `contextKeys` | `{ principal?: string; scopeId?: string }` | `DEFAULT_SESSION_GUARD.contextKeys`: `principal`, `scopeId` | the handler context keys the guard writes, typed from the strings you pass; both must be non-empty and different, or `SessionGuardConfigError` is thrown when the guard is built |

`namedSessionGuard(name, resolve, options?)` reads the route option `name`
instead of `session` (`DEFAULT_SESSION_GUARD.name`), so two guards can share
one instance, e.g. a session for the app and API keys for a service route:

```ts
app
  .use(sessionGuard(getSession))
  .use(namedSessionGuard("apiKey", verifyApiKey))
  .get("/me", ({ principal }) => principal, { session: true })
  .post("/ingest", ({ principal }) => ingest(principal), { apiKey: true });
```

When both guard one route, give the second its own `contextKeys`, or it
overwrites the first's `principal` and `scopeId` (and their types clash):

```ts
app
  .use(sessionGuard(getSession))
  .use(namedSessionGuard("apiKey", verifyApiKey, {
    contextKeys: { principal: "apiKey", scopeId: "apiKeyScope" },
  }))
  .get("/audit", ({ principal, apiKey }) => audit(principal.user, apiKey), {
    session: true,
    apiKey: true,
  });
```

Fails closed:

- A resolver, `scopeOf` or `authorize` that throws reaches the error
  handler as a 500, never as a pass, so a session-store outage does not
  open the route.
- A route asking for `scope` on a guard built without `scopeOf`, or for
  `permissions` on one without `authorize`, or listing an empty permission,
  throws `SessionGuardConfigError` when the route is registered: the app
  does not start, rather than serve an unchecked route.

Gotchas:

- Elysia validates `params`, `query` and `body` before a macro's `resolve`
  runs, so an anonymous request with a malformed body gets the validation
  error (422 with `errorPlugin`) rather than 401. The handler still never
  runs.
- Two guards sharing one route need distinct `contextKeys`: with the
  defaults both write `principal` and `scopeId`, and the later one wins.
  Pick keys Elysia's own context does not use (`request`, `body`, `params`,
  `query`, `headers`, `set`, `store`, `cookie`).
- The principal is an object: a resolver typed to return `false` (or any
  other primitive) does not compile, since only `null` and `undefined`
  mean "no principal".
- Like `rateLimitGuard`, the macro registers by name on the instance it is
  mounted on; mounting two `sessionGuard`s (same name) on one instance keeps
  only the later. Use `namedSessionGuard` for the second.
- `scopeId` comes from the principal, never from the request: a route that
  also takes a scope id in its path must check it against `scopeId` (or in
  `authorize`), or a caller can name another scope.

## Common mistakes

| Mistake | Why it's wrong | Fix |
|---|---|---|
| Building request-scoped state with `derive` instead of `onRequest` | `derive` is skipped for unmatched routes; a 404 loses its request id/log line | Track in `onRequest`, read in `onAfterResponse`/`onError`, as this package does |
| Mounting `errorPlugin(logger)` twice with two *different* logger instances expecting both to apply | Elysia dedupes plugins by `name` (+`seed`); `seedOf` seeds by the argument's object identity, so two different loggers correctly become two distinct plugin instances - but a *new* `createLogger()` call each time you mount defeats intentional reuse | Construct the logger once at the composition root and pass the same instance everywhere you `.use()` these plugins |
| Leaving `response` schemas off routes because a mismatch used to answer 422 with the internal shape | A response-schema failure is now a logged 500 with the generic body, so the schema is a server-side check that never leaks | Declare `response` schemas; watch the `"validation failed on a server-side value"` log line for handlers drifting from their schema |
| Expecting `errorPlugin` to catch and re-throw the original message to the caller | 500+ responses are intentionally masked to `"Something went wrong."` (see `@anbase/errors`' `toErrorBody`) | Log via the injected `logger`, don't try to surface the raw message on the wire |
| Reading `set.status` in your own `onAfterResponse` handler before `errorPlugin` has run | Plugin ordering matters - `.use(errorPlugin(...))` needs to run before whatever reads the final status | Mount `errorPlugin` before `accessLogPlugin` in the chain, as the README example does |
| Reading only `set.status` in your own `onAfterResponse` handler | When the handler returns its own `Response` (e.g. `auth.handler(request)`), Elysia leaves `set.status` at 200 and the real status lives on that `Response` - a 403 gets recorded as 200 | Prefer `responseValue.status` when `responseValue instanceof Response`, falling back to `set.status`, as `accessLogPlugin` does |
| Constructing `new Elysia()` yourself, then trying to attach a Cloudflare adapter to it afterward | Elysia's `adapter` can only be set in the constructor - there is no method to change it on an existing instance | Pass your route-building callback to `createElysiaApp(runtime, build)` and let it construct the instance for you |
| Hand-writing a lazy-build wrapper (`app ??= build()` inside `fetch`) around `createElysiaApp("cloudflare-worker", ...)` to dodge a Workers global-scope error | `createElysiaApp` already builds eagerly, at module scope, on purpose - Elysia's `.compile()` uses `eval`/`new Function` internally, which Workers forbids during request handling. A lazy wrapper moves the codegen into the *wrong* scope and throws `Code generation from strings disallowed for this context` instead | Call `createElysiaApp("cloudflare-worker", build)` directly at module scope and export `{ fetch: worker.fetch }`; no wrapper needed |
| Calling `workerEnv()` at module scope to read a binding once | Bindings exist only inside a request, so it throws `WorkerScopeMissingError` (`missing: "scope"`) | Call it inside the request (a route, `derive`, or an `around` layer) |
| Writing an `auth: true` macro by hand in each project, or calling `getSession` inside every handler | Each copy drifts: one forgets the scope check, one answers 500 on a missing session, one returns `route_not_found` | `sessionGuard(resolve, { scopeOf, authorize })` and `{ session: ... }` per route |
| Copying `rateLimitGuard` into a project to change what it throws | The error taxonomy is injected, not hardcoded - the copy then misses every later fix to the guard itself | `rateLimitGuard(port, { errors })`, where `errors.rejected(retryAfterMs)` returns your own class |
| Reaching for `subject` to keep two unattributable routes apart | `from` returning `undefined` is one shared bucket by design, and it is shared across call sites | Vary `key`, which is already per-route |
| Injecting a custom `errors` port while still mounting this package's `errorPlugin` | `errorPlugin` maps anything that is not an `@anbase/errors` `AppError` to **500** and logs it as a server fault, so every rate-limit rejection becomes a 500 plus a stack trace - handing a caller control of your error-log volume | Inject `errors` only when you own the `onError` that understands it; with `errorPlugin`, keep the default `anbaseRateLimitErrors` |
| Mounting two `rateLimitGuard`s on the same instance to get two different limits | `.macro()` registers by name on the instance, so the later one silently rebinds the earlier route's limit. The seed does not prevent this | Mount each on its own non-globally-scoped sub-instance |
| Assuming a `.group()`-scoped `errorPlugin`/`accessLogPlugin` test also proves the seed fold matters | Each `.group()` gets its own Elysia instance, and Elysia's dedup registry lives on the instance `.use()` was called on - two same-seed plugins in separate groups never collide regardless of seed | Test the seed fold with sibling `.use()` calls on one instance, before any route; test per-group scoping (a real, separate property) with `.group()` |
| Mounting two `accessLogPlugin`s sharing a logger with different `skipPaths`, expecting one merged skip list | Both survive and both log independently once the seed is folded correctly - a path skipped by neither logs twice, not once | Mount one `accessLogPlugin` with the union of the skip lists unless per-branch log destinations are a genuine requirement |
| Adding `x-forwarded-for` back to `trustedClientHeaders` "to support proxies" | Its left-most entry is caller-supplied unless a trusted proxy wrote it; behind Cloudflare `cf-connecting-ip` is always present, so reaching XFF means no edge was involved | Name the header *your* edge sets (`true-client-ip`, `x-real-ip`, ...) and make sure that edge overwrites it |
| Mounting `analyticsCapturePlugin` without `analyticsContextPlugin` first | There's no context to read - `getContext()` always returns `undefined`, so the default `shouldCapture` (requires a `distinctId`) skips every request | Mount `analyticsContextPlugin` before `analyticsCapturePlugin`, same ordering reasoning as `errorPlugin` before `accessLogPlugin` |
| No `analyticsFlushAround` in a Cloudflare Worker's `around` | posthog-node's batch timer never fires once the request ends, so captured events are never sent, with no error | `composeWorkerArounds(analyticsFlushAround(analytics), analyticsContextAround(...))` |
| Mounting `analyticsContextPlugin` in a Cloudflare Worker | Workers has no `AsyncLocalStorage.enterWith()`: requests fail with `asyncLocalStorage.enterWith() is not implemented`, or the context is silently empty and nothing is captured | `analyticsContextAround(analytics, { resolveContext })` in `createElysiaApp("cloudflare-worker", ...)`'s `around` |
| Hardcoding `x-posthog-distinct-id`/`x-posthog-session-id` as the only supported headers | `resolveContext` is an injected function precisely so a consumer's own header/cookie/claim convention isn't assumed | Read whatever your app actually uses inside `resolveContext` - the header names in this skill's examples are illustrative, not a fixed contract |
| Mounting a second, hand-rolled `onAfterResponse` beside `accessLogPlugin` to flag scanner probes | Re-parses the URL and re-derives the same pattern list every consumer eventually writes, and emits two log lines per probe (the plugin's `info` plus the hand-rolled `warn`) since the two can't see each other | `accessLogPlugin(logger, { isProbe: isProbePath })` - one `warn` line with `type: "scanner"`, replacing the `info` line rather than adding to it |
| Deploying behind a container platform/reverse proxy (Cloudflare Containers, nginx, an ALB, a Kubernetes ingress) without `resolveClientKey` | `server.requestIP()` wins over any header whenever non-null, but that address is the proxy/platform hop's own, not the real visitor's - every caller collapses onto one shared bucket | `resolveClientKey: (request, _server, trustedHeaders) => defaultClientKey(request, null, trustedHeaders)` to force header-only resolution |
| Reaching for a `426 Upgrade Required` status for `versionGateGuard`'s rejection | RFC 9110 §15.5.22 scopes 426 specifically to protocol switching and requires an `Upgrade` header; no real precedent (Signal, Telegram, Zoom, Microsoft Teams) uses it for a stale app version | The guard already throws a normal `ForbiddenError` (403) carrying structured `detail` - don't override the status |
| Hardcoding a platform's minimum version inside the `lookup` function passed to `versionGateGuard` | The requirement is meant to be data your service can update without a redeploy (a config value, a small table) | Resolve `VersionRequirement`s from wherever your own config lives; `lookup` is just the seam |

## Don't hand-roll this

Skip writing your own Elysia request-id middleware, `onError` handler, access-log plugin, rate-limit guard, session/auth macro, or minimum-version gate from scratch - this package already solves the 404/`derive` gap, already speaks `@anbase/errors`' wire shape, `rateLimitGuard` already wraps `@anbase/rate-limit` behind the idiomatic `.macro()` shape, and `versionGateGuard` already wraps `@anbase/version-gate` the same way. Skip hand-wiring the Cloudflare Worker adapter or a Next.js route-handler wrapper too - `createElysiaApp`/`toNextRouteHandlers` already cover the exact adapter-construction and `.fetch`-wrapping shapes those targets need.
