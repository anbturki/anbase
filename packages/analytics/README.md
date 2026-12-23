# @anbase/analytics

A hexagonal product-analytics port: null-safe `capture`/`identify`/
`captureException`, request-scoped context, and environment stamping over a
swappable provider (PostHog first). See the `anbase-analytics` skill for full
usage, the port/adapter design, and common mistakes.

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

`noopAnalytics()` is what makes "analytics never fails a request" a
type-system guarantee rather than a sentence in a comment - a caller always
has an `AnalyticsPort`, never a client that might be `null`. Pair it with
`@anbase/elysia`'s `analyticsContextPlugin`/`analyticsCapturePlugin` for
request-scoped identity and automatic per-request capture. On Cloudflare
Workers, where `AsyncLocalStorage.enterWith()` does not exist, scope the
request with `analytics.withContext(data, fn)` (or `@anbase/elysia`'s
`analyticsContextAround`) instead of `enterContext`, and register
`analytics.flush()` with `ctx.waitUntil` (or `@anbase/elysia`'s
`analyticsFlushAround`) so batched events are sent before the Worker stops.

Part of [anbase](../../README.md). Zero business logic: see the boundary
check at `tools/boundary/`.
