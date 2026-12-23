---
name: anbase-analytics
description: Use `@anbase/analytics` for server-side product analytics - a null-safe AnalyticsPort (capture/identify/captureException/request-scoped context) over a swappable provider, PostHog first. Load when wiring PostHog (or any) analytics into a Bun/Elysia backend, deciding how to avoid analytics failing a request when unconfigured, stamping which environment (staging/prod) produced an event, scoping request identity on Cloudflare Workers (where `AsyncLocalStorage.enterWith()` does not exist, so use `withContext`, not `enterContext`), delivering events from a Cloudflare Worker or serverless function before it stops (`flush()` inside `ctx.waitUntil`, events otherwise silently lost), or reading posthog-node's own `enterContext`/`flush`/`_shutdown` API correctly - each has a footgun this package absorbs once. Pair with `anbase-elysia`'s analyticsContextPlugin/analyticsCapturePlugin and `anbase-logger`'s createOtlpLogDestination for the full server-analytics story.
---

# @anbase/analytics

A hexagonal product-analytics port. It handles four things that are easy to get
subtly wrong when wiring `posthog-node` in directly: crashing (or
forgetting not to) when analytics is unconfigured, stamping which
environment produced an event, threading request-scoped identity through
`posthog-node`'s own unexported context types, and knowing that the
events posthog-node batches are lost when a Worker stops before sending
them.

See the `anbase` skill for how to install it and how to propose changes.

## Port and adapters

- Port: `AnalyticsPort` (`src/analytics-port.ts`) - `capture`, `identify`,
  `captureException`, `enterContext`/`withContext`/`getContext`
  (request-scoped identity, see "Request context" below), `flush`
  (send what is queued, see "Flushing" below), `shutdown`. `kind: AnalyticsProvider | "noop"`.
- `CaptureEvent`/`IdentifyInput`/`AnalyticsContext` are this package's **own**
  types, not aliases of posthog-node's `EventMessage`/`IdentifyMessage`/
  `ContextData` - a consumer using only `noopAnalytics()` never needs
  `posthog-node` resolvable even for typechecking. The posthog adapter
  translates onto the vendor's shapes internally.
- `noopAnalytics()` - the default when unconfigured, every method a true
  no-op. This is the actual fix for "analytics must never fail a request":
  a caller always has an `AnalyticsPort`, never a client that might be
  `null`, so there is nothing to null-check and nothing to forget.
- `posthogAnalytics(config: PosthogAnalyticsConfig)` - the one real adapter.
  `posthogAnalyticsWithClient(client, environmentProperty)` takes an
  already-built client instead, for injecting a fake in tests (mirrors
  `@anbase/cache`'s `redisCacheWithTransport`).
- Selection: `createAnalyticsPort(provider, config, extensions?)` (see
  "Extension points"); posthog's default host is
  `POSTHOG_ANALYTICS_DEFAULTS.host` (`https://us.i.posthog.com`) -
  `ANALYTICS_PROVIDERS` is `["posthog"] as const` (mirrors
  `@anbase/query`'s `createResponseUnwrapPort` shape). `noopAnalytics()` is
  reached directly, not through this selector - it's the unconfigured
  fallback, not a provider choice.

## `flush()` and `shutdown()`

| Method | Calls on posthog-node | Client afterwards | Use it |
|---|---|---|---|
| `flush(): Promise<void>` | `client.flush()` | still usable | at the end of a unit of work in a runtime that may stop right after it: a Cloudflare Worker request (`anbase-elysia`'s `analyticsFlushAround` does it for you), a serverless function, a queue or cron handler |
| `shutdown(): Promise<void>` | `client._shutdown()` | stopped | once, when the process exits |

- `flush()` waits for captures already started (posthog-node prepares each
  one asynchronously), then sends the queue. It rejects when delivery
  fails, as posthog-node's does; wrap it where a failure must not escape.
  `noopAnalytics().flush()` resolves at once.
- posthog-node's own serverless guidance is to call `flush()` per request,
  since the client is reused across invocations and `shutdown()` would
  discard it (posthog.com/docs/libraries/node).
- posthog-node 5.x has both `shutdown()` and `_shutdown()`; the adapter
  calls `_shutdown()`. A `PosthogClientLike` fake needs `flush` and
  `_shutdown`.

## Configuration is curated, not a raw passthrough

`PosthogAnalyticsConfig` is a handful of named fields - `apiKey`, `host`,
`flushAt`, `flushInterval`, `requestTimeout`, `fetchRetryCount`,
`fetchRetryDelay`, `enableExceptionAutocapture`,
`environmentProperty: { name, value }` - not the vendor's entire
`PostHogOptions` object spread through. Matches `@anbase/cache`'s
`RedisCacheOptions`. No feature-flag options are exposed: posthog-node only
polls for flag definitions when `secretKey`/`personalApiKey` is set, and this
config never sets either, so there's no hidden background chatter to
suppress and nothing to configure for a capability this package doesn't use.

`environmentProperty` exists because staging and production commonly share
one PostHog project, and nothing on a landed event otherwise says which one
produced it - the property *name* is configurable since not every consumer
calls its own field `environment`.

`enableExceptionAutocapture` is off unless set. Turning it on alongside this
package's Elysia `analyticsCapturePlugin` or an app's own `captureException`
calls risks reporting the same exception twice through two independent
paths - know that before enabling it.

## Usage

```ts
import {
  type AnalyticsPort,
  createAnalyticsPort,
  noopAnalytics,
} from "@anbase/analytics";

function buildAnalytics(): AnalyticsPort {
  if (!process.env.POSTHOG_API_KEY) {
    return noopAnalytics();
  }
  return createAnalyticsPort("posthog", {
    apiKey: process.env.POSTHOG_API_KEY,
    environmentProperty: { name: "environment", value: process.env.APP_ENV },
  });
}

export const analytics = buildAnalytics();
```

Pair with `anbase-elysia`'s two plugins for request-scoped identity and
per-request capture:

```ts
import { analyticsCapturePlugin, analyticsContextPlugin } from "@anbase/elysia";

app
  .use(analyticsContextPlugin(analytics, {
    resolveContext: (request) => ({
      distinctId: request.headers.get("x-posthog-distinct-id") ?? undefined,
      sessionId: request.headers.get("x-posthog-session-id") ?? undefined,
    }),
  }))
  .use(analyticsCapturePlugin(analytics, { skipPaths: ["/health"] }));
```

Pair with `anbase-logger`'s `createOtlpLogDestination` to ship pino lines to
the same PostHog project over OTLP - that helper is vendor-agnostic, so the
PostHog endpoint/header shape lives here, not in `@anbase/logger`:

```ts
import { createLogger, createOtlpLogDestination } from "@anbase/logger";
import { multistream } from "pino";

const logger = createLogger({
  name: "my-service",
  destination: multistream([
    { stream: process.stdout },
    {
      stream: createOtlpLogDestination({
        endpoint: `${process.env.POSTHOG_HOST}/i/v1/logs`,
        headers: { Authorization: `Bearer ${process.env.POSTHOG_API_KEY}` },
        resourceAttributes: {
          "service.name": "my-service",
          "deployment.environment": process.env.APP_ENV,
        },
      }),
    },
  ]),
});
```

Call `await analytics.shutdown()` and `await otlpDestination.flush()` during
your own graceful-shutdown sequence - neither drains automatically. In a
runtime that stops after each request, call `await analytics.flush()` instead
(see "Flushing" below).

## Request context: `enterContext` or `withContext`

Two ways to scope `distinctId`/`sessionId`/`properties` to a request, so
`capture()`/`captureException()` anywhere inside it pick them up without the
caller passing them. Every adapter implements both.

| Method | Mechanism | Runtimes | Use it from |
|---|---|---|---|
| `enterContext(data): void` | `AsyncLocalStorage.enterWith()`, delegated to posthog-node's own `enterContext` | Bun, Node | `anbase-elysia`'s `analyticsContextPlugin` (an `onRequest` hook, which has no callback to wrap) |
| `withContext(data, fn): T` | `AsyncLocalStorage.run()`, owned by the adapter; returns `fn`'s value (a promise included) | Bun, Node, Cloudflare Workers | `anbase-elysia`'s `analyticsContextAround` on Workers, or any code that can wrap a callback (a queue consumer, a cron handler, a test) |

- Cloudflare Workers' `AsyncLocalStorage` omits `enterWith()`
  (developers.cloudflare.com/workers/runtime-apis/nodejs/asynclocalstorage,
  "Caveats"), so `enterContext` cannot work there. On posthog-node's Node
  build it throws `asyncLocalStorage.enterWith() is not implemented`; on its
  edge build (what wrangler resolves by default, through posthog-node's
  `workerd` export condition) the client keeps no context at all, so
  `enterContext` does nothing and every capture goes out without a
  `distinctId`.
- `withContext` does not rely on the client's context: the PostHog adapter
  applies the scoped values to each call itself - `distinctId` when the call
  passes none, `properties` under the call's own, and `sessionId` as
  PostHog's `$session_id` property. Anything the call passes explicitly wins.
- A nested `withContext` inherits the fields it does not set, and merges
  `properties`, the same way posthog-node's own `withContext` does.
- `getContext()` returns the innermost `withContext` scope, falling back to
  what `enterContext` entered.
- `noopAnalytics().withContext(data, fn)` just returns `fn()`.
- `node:async_hooks` must be available on workerd: a compatibility date at or
  after `2026-08-04`, or the `nodejs_compat` (or `nodejs_als`) flag.

```ts
await analytics.withContext({ distinctId: user.id, sessionId }, async () => {
  await handleJob(job);
  analytics.capture({ event: "job_processed" }); // carries user.id and $session_id
});
```

## Flushing: delivering events before a Worker stops

posthog-node sends events from a timer (after 20 are queued or 10 seconds
pass). A Cloudflare Worker stops running a request's work once the response
is returned, unless it is registered with `ctx.waitUntil`, so a queued event
is never sent. Flush the port inside `waitUntil`:

- In an Elysia Worker: compose `anbase-elysia`'s `analyticsFlushAround(analytics)`
  into `createElysiaApp("cloudflare-worker", ...)`'s `around`.
- Anywhere else (a plain `fetch` handler, a queue consumer, a cron handler):

  ```ts
  export default {
    async fetch(request: Request, env: Env, ctx: ExecutionContext) {
      const response = await analytics.withContext({ distinctId }, () => handle(request));
      ctx.waitUntil(analytics.flush().catch(() => {}));
      return response;
    },
  };
  ```

- Or send with posthog-node's own tuning, `flushAt: 1` and `flushInterval: 0`
  (PostHog's Workers guide), which starts a send on every capture; a
  `waitUntil(analytics.flush())` is still needed so the Worker waits for it.
- Keep one flush inside the 30 seconds `ctx.waitUntil` allows after the
  response (developers.cloudflare.com/workers/runtime-apis/context). A send
  can take `requestTimeout x (fetchRetryCount + 1) + fetchRetryDelay x
  fetchRetryCount`; with posthog-node's defaults (10000 ms, 3 retries,
  3000 ms) that is about 49 seconds, and a flush started while another is
  running waits for it first. On a Worker set lower values, e.g.:

  | Field | posthog-node default | Example for a Worker |
  |---|---|---|
  | `requestTimeout` | `10000` ms | `5000` |
  | `fetchRetryCount` | `3` | `1` |
  | `fetchRetryDelay` | `3000` ms | `1000` |

  (5000 x 2 + 1000 = 11 seconds.) All three stay unset unless you pass them.
- posthog-node's own `waitUntil` constructor option is not used: it is marked
  experimental, and it takes one function for the client's whole life, while
  a Worker's `ctx.waitUntil` belongs to one request and the port is usually
  shared by every request an isolate serves. Flushing through the port per
  request needs neither.

## Concurrency: `enterContext` is safe across Elysia's hook chain, verified not assumed

`enterContext` is backed by `AsyncLocalStorage.enterWith()` (posthog-node's
own doc comment warns it "will leak context across unrelated work" if called
outside a request-scoped async continuation). Before `anbase-elysia`'s two
plugins were written, this was proven safe under 200 concurrent requests
against Elysia's actual `onRequest` → handler → `onAfterResponse` hook chain
(a fake port backed by a real `AsyncLocalStorage`, asserting zero
cross-request distinctId leakage) - not assumed from the vendor's docs. That test lives in `anbase-elysia`'s
`analytics-plugins.test.ts` as a permanent regression guard.

## Extension points

Change what a capture or a flush does without forking the package or
writing an adapter. Reach for the lowest rung that works (the contract
every package follows is in the `anbase-extend` skill):

| Need | Rung | Use |
|---|---|---|
| Another vendor | adapter | any object implementing `AnalyticsPort` |
| Scrub or enrich every event, drop internal events, alert on a failed flush | hook | `beforeCapture`, `afterCapture`, `beforeFlush`, `afterFlush`, `onError` |
| Replace or wrap the call (send one event elsewhere too, sample) | override | `capture`, `flush`, each gets `next` |
| Ship a reusable bundle of the above | plugin | `plugins: [...]` |
| Anything else | eject | the `anbase-eject` skill |

`extendAnalyticsPort(port, extensions)` adds them around any
`AnalyticsPort`, `noopAnalytics()` included; `createAnalyticsPort(provider,
config, extensions?)` does the same for the built-in adapter. With no
`extensions`, or ones that add nothing, both return the adapter itself.
`identify`, `captureException` and the context methods pass straight
through.

```ts
import { createAnalyticsPort, type AnalyticsPlugin } from "@anbase/analytics";

class InternalEventError extends Error {
  readonly code = "ANALYTICS_EVENT_DROPPED";
}

const scrub: AnalyticsPlugin = {
  id: "scrub-email",
  hooks: {
    beforeCapture: (event) => {
      if (event.event.startsWith("internal.")) throw new InternalEventError(event.event);
      const { email: _email, ...properties } = event.properties ?? {};
      return { ...event, properties };
    },
  },
};

const analytics = createAnalyticsPort("posthog", config, {
  plugins: [scrub],
  hooks: { onError: (error, event) => logger.warn({ op: event.op, phase: event.phase, err: error }, "analytics") },
});
```

| Point | Kind | Signature | Default | Effect |
|---|---|---|---|---|
| `beforeCapture` | hook | `(event: CaptureEvent, context) => CaptureEvent \| void` | none | runs before the event is queued; return a replacement, nothing to keep it, or throw to drop the event |
| `afterCapture` | hook | `(result: void, event: context & { input: CaptureEvent }) => void` | none | runs after the adapter queued the event (not delivered: see `flush`) |
| `beforeFlush` | hook | `(input: undefined, context) => void` | none | runs before a flush; throw to refuse it |
| `afterFlush` | hook | `(result: void, event: context & { input: undefined }) => void` | none | runs after every queued event was delivered |
| `onError` | hook | `(error, event: context & { op: "capture" \| "flush", phase: "before" \| "operation", input }) => void` | none | sees every failed capture or flush, a dropping `beforeCapture` included (`phase: "before"`) |
| `capture` | override | `(event, next) => void` | the adapter's `capture` | replaces the capture; `next(event)` runs the adapter (or the override before this one) |
| `flush` | override | `(input: undefined, next) => void` | the adapter's `flush` | replaces the flush the same way |

The hook context is `{ kind }`, the adapter's `kind` (`posthog` or `noop`),
never its API key. Plugins (`AnalyticsPlugin`: `id`, optional `requires`,
`hooks`, `overrides`) run in list order before the caller's own hooks; the
caller's own override is outermost. Exported for listing them:
`ANALYTICS_HOOK_POINTS`, `ANALYTICS_OVERRIDE_POINTS`,
`ANALYTICS_OPERATIONS` and `ANALYTICS_EXTENSION_POINTS`.

How capture stays safe: `capture` is still synchronous and never throws.
Its hooks run in the background, so a failed or dropped capture reaches
`onError` hooks only, never the caller. `flush` and `shutdown` first wait
for every capture still in its hooks, so `flush` in a Worker's `waitUntil`
still delivers them. A `flush` failure is rethrown after `onError`, as
before. Errors carry a stable `code`: `HOOK_FAILED` (an `afterFlush` or
`onError` hook threw), and `PLUGIN_DUPLICATE`, `PLUGIN_REQUIRES`,
`INVALID_PLUGIN_ID`, `UNKNOWN_EXTENSION_POINT` when the port is built.

Adopting it: `bun update @anbase/analytics`; `@anbase/extend` comes with it
as a peer dependency. Nothing changes until something passes extensions.

Gotchas:

- An `onError` or `afterCapture` hook that throws during a capture has
  nowhere to report to (capture never fails its caller), so it is dropped:
  keep those hooks simple, or log inside them.
- With hooks, a captured event reaches the adapter a few microtasks later.
  `withContext` still applies (the async context follows the hooks), but
  read events back only after `await analytics.flush()`. The event's
  `timestamp` is stamped at the `capture()` call, not when the adapter
  finally receives it, so ordering by `timestamp` stays correct even when
  delivery order doesn't - `identify`/`captureException` bypass the hook
  queue entirely and reach the adapter immediately.
- A `beforeCapture`/`afterCapture` hook that never settles (a hung network
  lookup) keeps that capture pending forever: `flush`/`shutdown` wait on it
  and never return, and the pending set grows without bound across many
  such captures. Hooks must settle - race your own hook against a timeout
  if the thing it calls might hang.
- posthog-node's own `before_send` option is not exposed; use
  `beforeCapture`, which runs on every adapter.

## Common mistakes

| Mistake | Why it's wrong | Fix |
|---|---|---|
| Calling `analytics.shutdown()` after each request in a Worker or serverless function | It stops the shared client for every later request | Call `analytics.flush()` inside `ctx.waitUntil` instead; `shutdown()` once at process exit |
| Capturing in a Cloudflare Worker with no flush | posthog-node's batch timer never fires once the request ends, so events are silently lost | `ctx.waitUntil(analytics.flush())`, or `anbase-elysia`'s `analyticsFlushAround` |
| Leaving posthog-node's retry defaults on a Worker | One flush can take about 49 seconds (4 attempts of 10s plus 3 waits of 3s), past the 30-second `waitUntil` limit, and the runtime cancels it | Lower `requestTimeout`, `fetchRetryCount` and `fetchRetryDelay` so their total stays under 30 seconds |
| Typing a capture/identify/context shape as `Parameters<PostHog['capture']>[0]` etc. | It puts a dependency on posthog-node into code that might only ever run the noop adapter | Use this package's own `CaptureEvent`/`IdentifyInput`/`AnalyticsContext` |
| Checking `posthog === null` before every `capture()` call | Every call site has to remember it, and one that forgets fails the request | Use `noopAnalytics()` as the unconfigured default - there is no null to check, by construction |
| Passing the vendor's entire options object through this package's config | `PosthogAnalyticsConfig` is deliberately curated; there is no escape hatch | Add a named field here |
| Calling `enterContext` (or mounting `analyticsContextPlugin`) in a Cloudflare Worker | Workers has no `AsyncLocalStorage.enterWith()`: it throws, or with posthog-node's edge build silently drops the context | Wrap the request in `withContext` - `anbase-elysia`'s `analyticsContextAround` does it for a Worker built with `createElysiaApp("cloudflare-worker", ...)` |
| Implementing `AnalyticsPort` yourself (a test fake) without `withContext` or `flush` | Both are part of the port, so the object no longer type-checks | Add `withContext(data, fn) { return store.run(data, fn); }` (or `return fn()` for a fake that keeps no context) and `async flush() {}`, or spread `noopAnalytics()` and override what the test records |
| Enabling feature flags via this port | Out of scope by design: posthog-node carries feature flags/experiments as a separate seam with different caching/polling concerns | Use `posthog-node` directly for flags; this port is capture/identify/context only |

## Out of scope

- A second analytics provider - `ANALYTICS_PROVIDERS` is a closed set of one
  on purpose; adding one is a pure addition (new adapter file, new union
  member), never an edit to the existing adapter.
- Browser/React Native analytics (`posthog-js`/`posthog-react-native`) -
  different lifecycles, a separate concern if ever wanted.
