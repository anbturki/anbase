# @anbase/rate-limit

A rate-limiter port: fixed-window admission control, with an in-memory adapter, a Cloudflare Durable Object adapter
(`durableObjectRateLimiter` + `fixedWindowCounter`) for Workers, where per-isolate
memory cannot enforce a limit, and a Postgres adapter on drizzle
(`@anbase/rate-limit/drizzle-postgres`: `createRateLimitTable`, `drizzlePostgresRateLimiter`,
`pruneExpiredRateLimits`) for a limit shared by every instance of a service.

Part of [anbase](../../README.md). Zero business logic: see the boundary check
at `tools/boundary/`.

## Usage

```ts
import { memoryRateLimiter } from "@anbase/rate-limit";

const limiter = memoryRateLimiter({ limit: 5, windowMs: 60_000 });

const result = await limiter.admit("user:1");
if (!result.allowed) {
  console.log(`retry after ${result.retryAfterMs}ms`);
}
```

Each key gets its own fixed window: the first `admit` call for a key starts
the window, and up to `limit` calls are allowed before the rest are blocked
until the window rolls over. Pass `now` to control the clock in tests.

## Postgres

```ts
import {
  createRateLimitTable,
  drizzlePostgresRateLimiter,
} from "@anbase/rate-limit/drizzle-postgres";

export const rateLimits = createRateLimitTable(); // in the drizzle schema; then db:generate

const limiter = drizzlePostgresRateLimiter({ db, table: rateLimits, limit: 5, windowMs: 60_000 });
```

Each `admit` is one `INSERT ... ON CONFLICT (key) DO UPDATE ... RETURNING`, so
concurrent requests cannot overshoot the limit. `drizzle-orm` is an optional
peer dependency, needed only for this subpath. In an anbase project,
`anbase add rate-limit --answer rate-limit.storage=database` writes the
table, its migration and the backend limiter. The Postgres tests run with
`RATE_LIMIT_TEST_DATABASE_URL=postgres://... bun test --isolate packages/rate-limit`.
