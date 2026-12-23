# @anbase/elysia

Elysia plugins: request id, an `onError` handler over `@anbase/errors`, an
access-log line per response, and a per-route rate-limit guard over
`@anbase/rate-limit`.

Part of [anbase](../../README.md). Zero business logic: see the boundary check
at `tools/boundary/`.

## Usage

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

All three track request state on `onRequest`/`onAfterResponse`, not `derive` -
`derive` is skipped for a route that matches nothing, and a 404 still needs a
request id on its header, an error body, and a line in the access log.

`errorPlugin` maps a thrown `AppError` to its own code, Elysia's own
`NOT_FOUND`/`PARSE` failures to the matching `@anbase/errors` subclass, and
anything else to a masked `internal` (500) body - the original message is
logged, never returned to the caller.

A `VALIDATION` failure takes its status from `DEFAULT_VALIDATION_STATUS`,
keyed by the failure's `type`: request input (`body`, `query`, `params`,
`headers`/`header`, `cookie`, `message`, and a `t.File({ type })` upload
of the wrong type, which takes the `body` status) answers 422 with `issues`; a
`response` schema failure (and `property`, `env`, or a type the table does
not know) answers the masked 500 body and logs the issues with the request
id (each logged issue is its schema path and expectation, never the failing
value). Override per type, or the `unmapped` fallback, with
`errorPlugin(logger, { validationStatus: { body: 400 } })`: below 500 the
body carries `issues` and the `@anbase/errors` code for that status
(`bad_request` for 400, `unprocessable` when no code owns it); 500 and above
it never carries issues.

A factory plugin (`errorPlugin(logger)`, `accessLogPlugin(logger)`) is seeded
by its argument's identity (`seedOf`), so mounting the same logger twice stays
one plugin instance and a different logger never silently collapses into it -
see `seed.ts`.

## Rate limiting

`rateLimitGuard(port)` is a macro, mounted like the three plugins above but
opted into per-route with a plain option - `rateLimit: { key }` - the same
call-site shape as `query`/`params`/`body`, rather than wiring `beforeHandle`
by hand:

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

The limiter itself (`@anbase/rate-limit`'s `RateLimiterPort`) is always
injected at mount time, never constructed by this package - anbase owns the
guard mechanism, the caller owns the backend and limits. `rateLimitGuard(port)`
is scoped to that one limiter per mount, seeded by the limiter's identity and
the error port's the same way `errorPlugin(logger)`/`accessLogPlugin(logger)`
are.

**Mount shape is what keeps two guards apart, not the seed.** Verified against
`elysia@1.4.29`: `.macro()` registers by name on the instance, so two guards
mounted on the *same* instance collapse onto the later definition - the earlier
route silently inherits the later limiter - while two mounted on separate
sub-instances stay independent. Both behave identically whatever the seed says,
so a project needing two differently-configured limiters mounts them on
separate, non-globally-scoped sub-instances. The seed still distinguishes the
plugin by its injected dependencies (Elysia's documented `name` + `seed`
contract); it is simply not the thing that isolates the macros.

`key` namespaces the bucket, and both halves of the bucket id are escaped
before they are joined: an IPv6 caller address is full of colons and a
`by: "key"` extractor usually returns something the caller supplied, so a
plain `key:subject` join would let route `otp` + caller `2001:db8::1` and
route `otp:2001` + caller `db8::1` land in one shared bucket.

`subject` is required, and deliberately so: the thing a route buckets on is
never safe to default. A route reached only by a first-party service puts
every end user in one bucket under `by: "caller"` - a cap on the whole
product rather than on whoever is abusing it - so `{ by: "caller" }` reads
as the assertion that the caller really is the party being limited. The
other form supplies the project's own vocabulary:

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

When `from` returns `undefined` - or a blank string, which is trimmed and
treated the same way, so drifting whitespace cannot buy a bucket per variant -
the request lands in one fixed shared bucket, never the caller: with no server
bound the caller key comes from a header, so falling back to it would hand an
attacker a fresh bucket per request. Unattributable traffic therefore contends
with itself, including across call sites - vary `key`, which is already
per-route, to separate two unrelated ones.

Denial throws `RateLimitedError` from `@anbase/errors` by default, so it
flows through `errorPlugin` like every other `AppError`. A service with its
own error taxonomy injects it once instead of adopting anbase's:

```ts
const rateLimit = rateLimitGuard(limiter, {
  errors: { rejected: (retryAfterMs) => new TooManyRequests(retryAfterMs) },
});
```

Without that seam a consumer whose edge matches its own base class sees an
`@anbase/errors` instance miss every branch and answer 500 instead of 429.

**Inject `errors` only when you also own the `onError` that understands it.**
This package's own `errorPlugin` maps anything that is not an `@anbase/errors`
`AppError` to 500 *and logs it as a server fault*, so pairing a foreign taxonomy
with `errorPlugin` turns every rate-limit rejection into a 500 plus a stack
trace - which hands a caller control of the service's error-log volume. Both
halves of that pairing are pinned by tests.

By default the client key is the real TCP peer address
(`server.requestIP(request)`, unspoofable), and then the edge-set
`cf-connecting-ip`. The header path only comes up when no live server is bound -
Elysia's own `.handle()` test harness, and the Cloudflare Worker adapter, where
`server` is null for the process lifetime.

`x-forwarded-for` is **not** trusted by default. Cloudflare *appends* to it
rather than replacing it, and synthesises it from `cf-connecting-ip` when it is
absent - so a request that arrives here carrying only `x-forwarded-for` never
passed an edge, and its first entry is whatever the caller typed. MDN is explicit
that a security use such as rate limiting "must only use IP addresses added by a
trusted proxy", and consuming the left-most entry is the misconfiguration
`express-rate-limit` refuses to start on (`ERR_ERL_PERMISSIVE_TRUST_PROXY`).

Which headers to trust is a deployment question, so a service behind a different
edge names its own - which is that trust assertion made deliberately rather than
inherited:

```ts
rateLimitGuard(limiter, { trustedClientHeaders: ["true-client-ip"] });
```

With no trusted header present the key falls to a single fixed `unknown`
bucket - coarse, but fail-closed, and never a fresh bucket per request.

**Behind a reverse proxy, container platform, or gateway that terminates its
own TCP connection to the process** (Cloudflare Containers, nginx, an ALB, a
Kubernetes ingress), `server.requestIP()` returns that hop's address, not the
real visitor's - and it still wins over any header, since it is non-null.
Every caller then collapses onto one bucket. `resolveClientKey` replaces
`defaultClientKey` entirely for the `by: "caller"` path so a consumer in this
position can force header-only resolution:

```ts
rateLimitGuard(limiter, {
  resolveClientKey: (request, _server, trustedHeaders) =>
    defaultClientKey(request, null, trustedHeaders),
});
```

or supply any other resolution strategy - the package cannot know its
consumer's network topology, so this is an escape hatch, the same idiom as
`errorPlugin`'s own `resolve` option.

## Version gating

`versionGateGuard` blocks a client whose version is below a per-platform
minimum, server-side - the same split as rate limiting: `@anbase/version-gate`
is the portable comparison primitive, this is the Elysia wiring.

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

A `{ versionGate: true }` per-route opt-in, the same shape as this codebase's
`auth: true` macro - only the routes that need gating (typically sign-in)
carry the cost. Reads `x-client-platform`/`x-client-version` by default
(`platformHeader`/`versionHeader` options override either name - never
hardcoded to one product's naming), and throws `ForbiddenError('...', {
reason: "upgrade_required", minimumVersion, ...meta })` only when the client
is confirmed below the resolved requirement's `minimumVersion`.

**Fails open, not closed**, mirroring `rateLimitGuard`'s treatment of an
unattributable subject: no platform/version header present, an unrecognized
platform key, or an unparseable version string all pass the request through
untouched. Reading the client's own installed version, and any UI, stay
consumer-side - this package only enforces.

## Runtime targets

`createElysiaApp(runtime, build)` picks how the app is constructed and
served - Elysia's own `adapter` option can only be set at construction, so
`build` runs against an instance already built for the target runtime, never
retrofitted after the fact.

Docker or any other generic Bun-process host (this also covers a Cloudflare
Container, which just runs a normal Bun process - no separate "docker"
runtime exists):

```ts
import { createElysiaApp, requestIdPlugin } from "@anbase/elysia";

const { serve } = createElysiaApp("bun", (app) =>
  app.use(requestIdPlugin).get("/", () => "ok"),
);

serve(3000);
```

Cloudflare Workers - `wrangler.jsonc` needs `"compatibility_date"` at or
after `"2025-06-01"` for this adapter, and `node:async_hooks`: a
compatibility date at or after `2026-08-04` has it by default, an older one
needs the `nodejs_compat` (or `nodejs_als`) flag. This returns `{ app, fetch
}`: `app` for `export type App = typeof app`, `fetch(request, env, ctx)` for
the Worker. The app is built eagerly, at module scope, not
deferred to the first request - Workers imposes two restrictions that point
in *opposite* directions here: module scope forbids generating randomness
(`seedOf`, used by `errorPlugin`/`accessLogPlugin`, is a monotonic counter
rather than `crypto.randomUUID()` for exactly this reason - see `seed.ts`),
while request-handling scope forbids `eval`/`new Function`, which Elysia's
own `.compile()` uses internally to generate its optimized dispatcher -
building lazily inside `fetch()` throws `Code generation from strings
disallowed for this context`. Building eagerly at module scope is the only
place that satisfies both:

```ts
import {
  accessLogPlugin,
  createElysiaApp,
  errorPlugin,
  requestIdPlugin,
} from "@anbase/elysia";
import { createLogger } from "@anbase/logger";

const logger = createLogger({ name: "api" });

export default createElysiaApp("cloudflare-worker", (app) =>
  app
    .use(requestIdPlugin)
    .use(errorPlugin(logger))
    .use(accessLogPlugin(logger, { skipPaths: ["/healthz"] }))
    .get("/", () => "ok"),
);
```

Elysia's `handle` takes only the request, so `fetch` runs it inside one
AsyncLocalStorage scope holding `env` and `ctx`. Read them anywhere in the
request (derive, route, `onError`, 404) with `workerEnv<Env>()` and
`workerContext()`. `Env` and `Ctx` are asserted, not checked at runtime (as
with Hono's `Bindings`); to validate, parse it: `schema.parse(workerEnv<unknown>())`.
Outside a request both throw `WorkerScopeMissingError`, a plain `Error` with
`.missing` (`scope`, `env` or `ctx`): `errorPlugin` logs its message and
answers the generic `internal` body, so the diagnostic never reaches a client. `around` wraps every request inside that
scope, e.g. to give each one its own database client;
`composeWorkerArounds(a, b)` nests layers with `a` outermost.
`runInWorkerScope({ env, ctx }, fn)` opens the same scope for a `scheduled`
or `queue` handler:

```ts
import {
  composeWorkerArounds,
  createElysiaApp,
  type WorkerAround,
  workerEnv,
} from "@anbase/elysia";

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

For analytics on Workers, compose `analyticsContextAround(analytics, {
resolveContext })` (request identity through `withContext`, since Workers has
no `AsyncLocalStorage.enterWith()`) and `analyticsFlushAround(analytics)`
(`analytics.flush()` in `ctx.waitUntil`, so batched events are sent before the
Worker stops) into `around`. See the `anbase-elysia` skill.

Mounted inside a Next.js app (`app/api/[[...slug]]/route.ts`) - pair this
with the `"bun"` runtime, not `"cloudflare-worker"`: a Route Handler needs a
plain `.fetch` function, and Next.js's own build already handles whatever
deploy target *it* runs on (self-hosted Bun/Docker or Workers via OpenNext -
see `@anbase/next`'s README), so the nested Elysia app doesn't need the raw
Workers `ExportedHandler` shape:

```ts
import { createElysiaApp, requestIdPlugin, toNextRouteHandlers } from "@anbase/elysia";

const { app } = createElysiaApp("bun", (app) =>
  app.use(requestIdPlugin).get("/", () => "ok"),
);

export const { GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS } =
  toNextRouteHandlers(app);
```
