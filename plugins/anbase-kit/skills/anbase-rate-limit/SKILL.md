---
name: anbase-rate-limit
description: Use `@anbase/rate-limit` for admission control / throttling by key (per-user, per-IP, per-API-key, per-tenant) in any Bun/TypeScript service. Load when asked to "add rate limiting", "throttle requests", "limit requests per minute", "fixed window rate limiter", "429 too many requests", "retry after", or when deciding whether to hand-write a `Map`-based counter for rate limiting instead of using the existing port. Also load before adding a database-backed or Redis/Upstash-backed rate limiter (a Postgres adapter on drizzle already exists), since the port already exists and only needs a new adapter, not a new interface.
---

# @anbase/rate-limit

A rate-limiter port: fixed-window admission control, with an in-memory adapter, a Cloudflare Durable Object adapter and a Postgres adapter (drizzle). Zero business logic - see the `anbase` skill for install/proposal process.

## Port and adapters

- Port: `RateLimiterPort` (`src/rate-limiter-port.ts`) - two **async** methods, `admit(key: string): Promise<AdmitResult>` and `reset(key: string): Promise<void>` (async since 0.3.0 so a shared store can back it - every Cloudflare Workers primitive is async). `reset` clears one key's counter - the shape a "count only failures, clear on success" pattern needs (a mistyped-then-correct credential shouldn't leave a caller penalized once it authenticates).
- `AdmitResult` (`src/rate-limiter-port.ts`) - a discriminated union:
  ```ts
  export type AdmitResult =
    | { allowed: true }
    | { allowed: false; retryAfterMs: number };
  ```
- Adapter: `memoryRateLimiter(options: MemoryRateLimiterOptions): RateLimiterPort` in `src/adapters/memory.ts` - per process. **On Cloudflare Workers it does not enforce a limit**: each isolate has its own memory.
- `MemoryRateLimiterOptions = { limit: number; windowMs: number; now?: () => number; maxKeys?: number }` - `now` defaults to `Date.now` and exists so tests can control the clock; `maxKeys` (default 50,000, `MEMORY_RATE_LIMITER_DEFAULTS.maxKeys`) caps memory by evicting the least-recently-touched key.
- `RATE_LIMIT_ADAPTERS` (`["memory", "drizzle-postgres", "durable-object"]`, type `RateLimitAdapter`) - the adapters this package ships, for a project that picks one from config.
- Adapter: `durableObjectRateLimiter({ namespace, limit, windowMs }): RateLimiterPort` in `src/adapters/durable-object.ts` - one Durable Object per rate-limit key holds that key's window, so the limit holds across isolates and locations. `namespace` is the consumer's DO namespace binding (`CounterNamespaceLike`: `getByName(name)`); this package never imports `cloudflare:workers`. The consumer's DO class delegates to `fixedWindowCounter(this.ctx.storage)`:
  ```ts
  import { DurableObject } from "cloudflare:workers";
  import { fixedWindowCounter } from "@anbase/rate-limit";

  export class RateLimitCounter extends DurableObject {
    counter = fixedWindowCounter(this.ctx.storage);
    admit(limit: number, windowMs: number) { return this.counter.admit(limit, windowMs); }
    reset() { return this.counter.reset(); }
  }

  const limiter = durableObjectRateLimiter({ namespace: env.RATE_LIMIT_COUNTER, limit: 5, windowMs: 60_000 });
  ```
  The counter's get-then-put needs no transaction: a DO runs one event at a time and a read-modify-write with only storage I/O in between is atomic. Adding any other `await` inside it (a `fetch`, a timer) would reopen the input gate and break that.
- Adapter: `drizzlePostgresRateLimiter` from the `@anbase/rate-limit/drizzle-postgres` subpath - one row per key in a table of the project's own drizzle schema; see "Postgres adapter" below.
- The memory and Durable Object adapters run the same window math (`src/fixed-window.ts`) and the same contract suite (`tests/rate-limiter-contract.test.ts`).
- Cloudflare's Rate Limiting binding is deliberately **not** an adapter: it returns only `{ success }` (no `retryAfterMs`), has no reset, allows only 10 s or 60 s periods, and is per-location and eventually consistent.

Everything above except the Postgres adapter is exported from the package root, which imports nothing; the Postgres adapter and its table live under `@anbase/rate-limit/drizzle-postgres`, the only entry that imports `drizzle-orm`.

## Usage

From the package's own `README.md` and `tests/memory-rate-limiter.test.ts`:

```ts
import { memoryRateLimiter } from "@anbase/rate-limit";

const limiter = memoryRateLimiter({ limit: 5, windowMs: 60_000 });

const result = await limiter.admit("user:1");
if (!result.allowed) {
  console.log(`retry after ${result.retryAfterMs}ms`);
}
```

Semantics, confirmed against `src/adapters/memory.ts` and its tests:

- Each `key` gets its own independent fixed window - keyed by the string you pass in (`"user:1"`, `"ip:1.2.3.4"`, `"tenant:acme"`, whatever the caller's own vocabulary is).
- The first `admit()` call for a key starts its window; up to `limit` calls succeed before the rest are blocked (`allowed: false`) until the window rolls over.
- Once blocked, `retryAfterMs` counts down as the clock advances toward `windowStart + windowMs` and does **not** re-extend on repeated blocked calls in the same window (a blocked call does not increment `count` further).
- Pass `now: () => number` in tests to control the clock deterministically instead of real timers, exactly as `tests/memory-rate-limiter.test.ts` does.
- `reset(key)` deletes the key's entry outright, so the next `admit()` for it starts a brand-new window - not a decrement, and not the same as letting the window expire naturally.

## Postgres adapter (`@anbase/rate-limit/drizzle-postgres`)

Use it when the limit must hold across every instance of a service that already has Postgres (several Bun or Node processes, a container platform, a backend Worker reaching Postgres through Hyperdrive) and there is no Durable Object or Redis to hold counts. Use `memoryRateLimiter` for one process, and `durableObjectRateLimiter` on Workers where a round trip to Postgres per request is too slow. Do not point it at better-auth's `rateLimit` table: better-auth deletes rows older than its own longest window and reads its own columns, so the two would break each other.

`drizzle-orm` is an optional peer dependency (`^0.45.2`): install it in the workspace that imports this subpath (an anbase `db` package already has it).

### Exports

| Export | Type | Purpose |
|---|---|---|
| `createRateLimitTable(options?)` | `(RateLimitTableOptions) => RateLimitTable` | the drizzle table, for the project's own schema file |
| `drizzlePostgresRateLimiter(options)` | `(DrizzlePostgresRateLimiterOptions) => RateLimiterPort` | the limiter |
| `pruneExpiredRateLimits(options)` | `(PruneExpiredRateLimitsOptions) => Promise<number>` | deletes rows whose window has ended, returning the row count deleted |
| `DEFAULT_RATE_LIMIT_TABLE`, `DEFAULT_DRIZZLE_POSTGRES_RATE_LIMITER` | `as const` objects | the defaults below |

`createRateLimitTable` options:

| Option | Type | Default | Effect |
|---|---|---|---|
| `tableName` | `string` | `"rate_limits"` | the table, and the prefix of its index name (`<tableName>_expires_at_idx`) |
| `schema` | `string` | none: the connection's search path | a Postgres schema of its own; export its `pgSchema` from the schema barrel too so drizzle-kit writes `CREATE SCHEMA` |

The table: `key text PRIMARY KEY`, `count integer NOT NULL`, `window_start timestamptz(3) NOT NULL`, `expires_at timestamptz(3) NOT NULL`, and a btree index on `expires_at` for pruning. Rows are updated in place, so it needs no append-only guard.

`drizzlePostgresRateLimiter` options:

| Option | Type | Default | Effect |
|---|---|---|---|
| `db` | a drizzle Postgres database (`insert` and `delete`) | required | the connection; pass the database, never a transaction, or a rollback would undo the count |
| `table` | `RateLimitTable` | required | the table from `createRateLimitTable` |
| `limit` | positive integer | required | calls admitted per window; anything else throws `RangeError` |
| `windowMs` | positive integer | required | window length in milliseconds; anything else throws `RangeError` |
| `keyPrefix` | `string` | `""` | prepended to every key, so limiters with different limits share one table without sharing counts (`"sign-in:"`, `"api:"`) |
| `now` | `() => number` (epoch ms) | the database clock (`statement_timestamp()`, truncated to ms) | the clock; leave it unset in production so every instance reads one clock, set it in tests |

`pruneExpiredRateLimits({ db, table, now? })` deletes every row whose `expires_at` is at or before now.

### How an admit works

One statement per `admit`, so concurrent requests for a key queue on its row instead of reading a stale count:

```sql
insert into "rate_limits" ("key", "count", "window_start", "expires_at")
values ($key, 1, $now, $now + $windowMs * interval '1 millisecond')
on conflict ("key") do update set
  "count" = case when "expires_at" <= $now then 1 else least("count" + 1, $limit + 1) end,
  "window_start" = case when "expires_at" <= $now then $now else "window_start" end,
  "expires_at" = case when "expires_at" <= $now then <new end> else "expires_at" end
returning "count", <ms from now until "expires_at">
```

A returned `count` up to `limit` is admitted; `limit + 1` is blocked, with `retryAfterMs` the time left in the window. A blocked call never extends the window or grows the count past `limit + 1`. Tested against Postgres 17: 50 concurrent admits with `limit: 10` admit exactly 10, on a new key and on a key whose window just ended; on a key with 4 calls already counted they admit exactly 6.

### Adopting it in a project

In an anbase project, the `rate-limit` CLI module does all of this (see
"The `rate-limit` CLI module" below):

```sh
anbase add rate-limit --answer rate-limit.storage=database
cd packages/db && bun run db:migrate
```

By hand, or outside an anbase project:

1. Declare the table in the db package's seeded schema file and generate its migration (a normal drizzle-kit migration; nothing custom):

   ```ts
   // packages/db/src/schemas/app.ts
   import { createRateLimitTable } from "@anbase/rate-limit/drizzle-postgres";

   export const rateLimits = createRateLimitTable();
   ```

   ```sh
   cd packages/db
   bun add '@anbase/rate-limit@^0.4.0'
   bun run db:generate && bun run db:migrate
   ```

2. Build the limiter where the backend builds its other ports, and use it like any `RateLimiterPort` (with `@anbase/elysia`'s `rateLimitGuard`, or by hand):

   ```ts
   // apps/backend/src/lib/rate-limit.ts
   import { database, rateLimits } from "@acme/db";
   import { drizzlePostgresRateLimiter } from "@anbase/rate-limit/drizzle-postgres";

   export const signInLimiter = drizzlePostgresRateLimiter({
     db: database.db,
     table: rateLimits,
     limit: 5,
     windowMs: 60_000,
     keyPrefix: "sign-in:",
   });
   ```

   On a backend Worker, where `database.db` is per request, build the limiter inside the request (it holds no state of its own, so building one per call costs nothing).

3. Prune on a schedule (a cron job, a durable job, a Worker `scheduled` handler), or the table keeps one row per key ever seen:

   ```ts
   import { pruneExpiredRateLimits } from "@anbase/rate-limit/drizzle-postgres";

   await pruneExpiredRateLimits({ db: database.db, table: rateLimits });
   ```

With `db.appRole`, the app role's default DML grant already covers the new table. Never list it in `db.appendOnlyTables`: the limiter updates and deletes its rows.

### Gotchas

- Every `admit` is a write to Postgres. Put it in front of what needs it (sign-in, sending email, an expensive endpoint), not every request of a busy API.
- Keys are stored as given (after `keyPrefix`). Keep them short: a long key fails the insert with either `index row size ... exceeds btree version 4 maximum` (compressible values) or `index row requires N bytes, maximum size is 8191` (incompressible values, e.g. random bytes). Hash anything long (an API key, a URL) before passing it. The driver error includes the key itself in its message - don't log `err.message` verbatim for a key that might be a secret or PII.
- Changing `limit` takes effect on the next call; changing `windowMs` takes effect from each key's next window. `limit` is bound as a Postgres `integer`, so it cannot exceed 2147483646.
- A connection error is thrown from `admit` as the driver's error. Decide at the call site whether to fail open or closed.
- Give `pruneExpiredRateLimits` the same clock (`now`) as the limiter it prunes for. A prune running ahead of the limiter's clock can delete a row a caller is still blocked on, resetting its window early.

## Extension points

Change what a limiter does without forking the package or writing an
adapter. Reach for the lowest rung that works (the contract every package
follows is in the `anbase-extend` skill):

| Need | Rung | Use |
|---|---|---|
| Another store (Redis, a vendor limiter) | adapter | any object with `admit(key)` and `reset(key)` is a `RateLimiterPort` |
| Normalise keys, log or alert on refusals, count resets | hook | `beforeAdmit`, `afterAdmit`, `beforeReset`, `afterReset`, `onError` |
| Replace or wrap a call (exempt an allow list, fail open on a store outage) | override | `admit`, `reset`, each gets `next` |
| Ship a reusable bundle of the above | plugin | `plugins: [...]` |
| Anything else | eject | the `anbase-eject` skill |

`extendRateLimiterPort(port, extensions)` adds them around any
`RateLimiterPort`, every adapter here and a project's own included. With no
`extensions`, or ones that add nothing, it returns `port` itself.

```ts
import { extendRateLimiterPort, memoryRateLimiter } from "@anbase/rate-limit";

const limiter = extendRateLimiterPort(memoryRateLimiter({ limit: 5, windowMs: 60_000 }), {
  hooks: {
    beforeAdmit: (input) => ({ key: input.key.toLowerCase() }),
    afterAdmit: (result, event) => {
      if (!result.allowed) logger.warn({ key: event.input.key }, "rate limited");
    },
  },
  overrides: {
    admit: (input, next) => (trusted.has(input.key) ? { allowed: true } : next(input)),
  },
});
```

| Point | Kind | Signature | Default | Effect |
|---|---|---|---|---|
| `beforeAdmit` | hook | `(input: { key }, context) => { key } \| void` | none | runs before the count; return a replacement key, nothing to keep it, or throw a coded error to refuse |
| `afterAdmit` | hook | `(result: AdmitResult, event: { input: { key } }) => void` | none | runs after the count, allowed or refused; observes only |
| `beforeReset` | hook | `(input: { key }, context) => { key } \| void` | none | runs before a reset; replace or refuse as above |
| `afterReset` | hook | `(result: void, event: { input: { key } }) => void` | none | runs after a reset; observes only |
| `onError` | hook | `(error, event: { op: "admit" \| "reset", phase: "before" \| "operation", input }) => void` | none | sees every failed call (a store that cannot be reached, a refusing before hook); the original error is rethrown after it |
| `admit` | override | `(input: { key }, next) => AdmitResult` | the adapter's `admit` | replaces the count; `next(input)` runs the adapter (or the override before this one) |
| `reset` | override | `(input: { key }, next) => void` | the adapter's `reset` | replaces the reset the same way |

The hook context is empty: hooks see the key and the outcome, never the
adapter's settings. A refusal (`allowed: false`) is a result, not an error:
it reaches `afterAdmit`, never `onError`. Plugins (`RateLimitPlugin`: `id`,
optional `requires`, `hooks`, `overrides`) run in list order before the
caller's own hooks; the caller's own override is outermost. Errors carry a
stable `code`: `HOOK_FAILED` (with `operationCompleted: true` from an after
hook: the call was counted), and `PLUGIN_DUPLICATE`, `PLUGIN_REQUIRES`,
`INVALID_PLUGIN_ID`, `UNKNOWN_EXTENSION_POINT` when the limiter is built.
Exported for listing them: `RATE_LIMIT_HOOK_POINTS`,
`RATE_LIMIT_OVERRIDE_POINTS`, `RATE_LIMIT_OPERATIONS` and
`RATE_LIMIT_EXTENSION_POINTS`.

With `@anbase/elysia`'s `rateLimitGuard`, pass the extended limiter as the
guard's limiter; the guard calls `admit` with the key it built.

Adopting it: `bun update @anbase/rate-limit`; `@anbase/extend` comes with it
as a peer dependency. Nothing changes until something passes extensions.

Gotchas:

- Keys are what the hooks see, and a key often holds an address or an IP:
  log a hash or a prefix, never the key, where logs leave the system.
- A `beforeAdmit` that changes the key changes which counter is used, so
  apply the same change in `beforeReset`, or a reset clears another key.
- An override that answers `{ allowed: true }` without calling `next` never
  counts the call: that is how an allow list works, and how a bug disables
  the limit.
- `RATE_LIMIT_EXTENSION_POINTS`'s `options.defaults` names only
  `MEMORY_RATE_LIMITER_DEFAULTS`: `check:extensions` reads only the root
  `dist/index.js`, and `drizzlePostgresRateLimiter`'s own defaults
  (`DEFAULT_DRIZZLE_POSTGRES_RATE_LIMITER`, `DEFAULT_RATE_LIMIT_TABLE`) are
  exported only from `@anbase/rate-limit/drizzle-postgres` to keep drizzle
  out of the root bundle. They exist and are overridable the same way; look
  there, not in the root declaration, for that adapter's defaults.

## The `rate-limit` CLI module

`anbase add rate-limit` wires this package and `@anbase/elysia`'s
`rateLimitGuard` into a project with `db` and `backend`. The full reference
(every answer, what an apply changes, refusals) is the `anbase-cli` skill's
"Rate limiting" section.

| Answer | Values | Default | Effect |
|---|---|---|---|
| `rate-limit.storage` | `memory`, `database` | `memory` | `memoryRateLimiter`, or `drizzlePostgresRateLimiter` on one shared table |
| `rate-limit.tableName` | lowercase identifier, at most 48 characters | `rate_limits` | `createRateLimitTable`'s `tableName` |
| `rate-limit.schema` | empty or a lowercase identifier | `""` | `createRateLimitTable`'s `schema` |

It writes `apps/backend/src/lib/rate-limit.ts`:

| Export | Storage | What it is |
|---|---|---|
| `RateLimiterOptions` | both | `{ limit: number; windowMs: number; keyPrefix?: string }` |
| `rateLimiter(options)` | both | a `RateLimiterPort` |
| `rateLimitPlugin(options, guard?)` | both | `rateLimitGuard(rateLimiter(options), guard)` |
| `pruneRateLimits()` | `database` | `pruneExpiredRateLimits` on the table; returns the rows deleted |

With `database` it also writes `packages/db/src/schemas/rate-limit.ts`
(`export const rateLimits = createRateLimitTable({ tableName })`, exported
from the schemas barrel) and runs the project's own `db:generate
--name=rate_limit_table`, a plain migration. The database limiter reads
`database.db` on each call, so the file opens no connection when imported
and a backend Worker request uses its own client.

```ts
import { Elysia } from "elysia";
import { rateLimitPlugin } from "../lib/rate-limit";

export const appRoutes = new Elysia({ name: "appRoutes" })
  .use(rateLimitPlugin({ limit: 5, windowMs: 60_000, keyPrefix: "sign-in:" }))
  .post("/sign-in", () => ({ ok: true }), {
    rateLimit: { key: "sign-in", subject: { by: "caller" } },
  });
```

The module does not schedule the prune: call `pruneRateLimits()` from a
cron-triggered durable job or another scheduler. A Durable Object storage
is not an answer yet; wire `durableObjectRateLimiter` by hand.

## Common mistakes

| Mistake | Why it's wrong | Fix |
|---|---|---|
| Treating `retryAfterMs` as always present | It only exists on the `allowed: false` branch of the `AdmitResult` union | Narrow with `if (!result.allowed) { result.retryAfterMs }` - TypeScript will refuse to let you read it otherwise |
| Assuming this is a sliding-window or token-bucket limiter | It's fixed-window only: a burst right at a window boundary can admit close to `2 * limit` requests in a short span | If a product needs sliding-window/token-bucket behavior, that's a new adapter behind the same `RateLimiterPort`, not a change to `memoryRateLimiter` |
| Sharing one `memoryRateLimiter` instance across process restarts or multiple server instances expecting a shared limit | It's in-memory, per-process - state resets on restart and isn't shared across instances | On Cloudflare Workers use `durableObjectRateLimiter`; with Postgres use `drizzlePostgresRateLimiter`; a Redis-backed adapter behind `RateLimiterPort` is still to come |
| Wiring the raw `429`/HTTP response by hand at every call site | The port only returns `admitted`/`retryAfterMs`; the HTTP mapping is a separate concern | Combine with `@anbase/errors`' `RateLimitedError(retryAfterMs)` and `@anbase/elysia`'s `errorPlugin` to get the wire shape for free |

## Don't hand-roll this

Skip writing a `Map`-based per-key counter/window rate limiter from scratch - the port already exists, is tested for the fixed-window edge cases (boundary rollover, independent keys, no double-increment while blocked), and is ready to receive a distributed adapter later without changing any call site.
