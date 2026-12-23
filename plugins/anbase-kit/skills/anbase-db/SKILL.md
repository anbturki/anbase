---
name: anbase-db
description: Use when working with Drizzle + Postgres in any Bun/TypeScript project - defining table columns (id/timestamps/soft-delete), building keyset (cursor-based) pagination for a list endpoint, shaping a paginated JSON response envelope, checking a Postgres error for SQLSTATE (especially unique-violation/23505) through drizzle's wrapped DrizzleQueryError, filtering a jsonb metadata column, refusing app startup when the database has pending migrations, lazily constructing a database client singleton without opening a connection at import time, or building a Postgres/Drizzle client that works under both Bun/Docker and Cloudflare Workers (e.g. Hyperdrive). @anbase/db is the shared package for all of this - reach for it before writing pagination, cursor encoding, SQLSTATE-matching, or a runtime-specific Postgres client factory by hand.
---

# @anbase/db

Drizzle conventions and helpers shared across every project: column helpers, keyset-cursor pagination, a list response envelope, SQLSTATE error checks, a migration-drift startup guard, a jsonb metadata filter, a runtime-agnostic Postgres client factory, and a lazy-singleton helper for client construction. Zero business logic - no table names, no domain types.

See the `anbase` skill for how to install it and how to propose changes.

## What it exports (`src/index.ts`)

Each concern lives in its own file; import everything from `@anbase/db`.

- **Columns** (`columns.ts`) - `primaryId()`, `timestamps`, `softDelete`: spread into a `pgTable` definition.
- **Pagination sizing** (`pagination.ts`) - `DEFAULT_PAGE_SIZE` (25), `MAX_PAGE_SIZE` (100), `clampPageSize(requested)`.
- **Keyset cursor codec** (`keyset-cursor.ts`) - `KeysetCursor<TSortValue>`, `createKeysetCursorCodec(keyBase64)`, `type KeysetCursorCodec`.
- **Keyset page fetch** (`keyset-page.ts`) - `KeysetPage<T>`, `fetchKeysetPage(fetchPage, limit, toCursor)`.
- **Keyset tiebreaker** (`keyset-seek.ts`) - `keysetSeek(sortColumn, idColumn, cursor, direction)`, `keysetOrderBy(sortColumn, idColumn, direction)`, `KEYSET_DIRECTIONS`, `type KeysetDirection`.
- **List envelope** (`list-envelope.ts`) - `ListEnvelope<T>`, `toListEnvelope(page)`.
- **SQLSTATE checks** (`sql-state.ts`) - `hasSqlState(error, state)`, `isUniqueViolation(error)`.
- **Metadata filter** (`metadata-filter.ts`) - `metadataContains(column, filter)` for jsonb `@>` containment.
- **Migration guard** (`migration-guard.ts`) - `MigrationGuardOptions`, `refuseIfDatabaseBehind(options)`.
- **Pending-migrations counter** (`pending-migrations.ts`) - `PendingMigrationsOptions`, `countPendingMigrations(options)` - the drizzle+postgres reader that feeds the guard's `pending` thunk.
- **Lazy singleton** (`lazy-client.ts`) - `createLazySingleton(factory)`.
- **Postgres client** (`postgres-db.ts`) - `createPostgresDb({ url, schema, options?, onNotice? })`, `PostgresDb<TSchema>`, `PostgresDbConfig<TSchema>`.
- **Request-scoped Postgres client** (`scoped-postgres-db.ts`) - `createRequestScopedPostgresDb(options?)`, `RequestScopedPostgresDb<TSchema>`, `RequestScopedPostgresDbOptions<TSchema>`.
- **Server notices** (`postgres-notice.ts`) - `logPostgresNotice(logger, options?)`, `dropPostgresNotice`, `pickPostgresNoticeFields(notice)`, `POSTGRES_NOTICE_LOG_FIELDS`, `DEFAULT_POSTGRES_NOTICE_LOG`, `type PostgresNotice`, `type PostgresNoticeHandler`, `type PostgresNoticeLogField`, `type PostgresNoticeLogOptions`.

## Column helpers

```ts
import { primaryId, timestamps, softDelete } from "@anbase/db";
import { pgTable, text } from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: primaryId(),                 // uuid("id").primaryKey().defaultRandom()
  email: text("email").notNull(),
  ...timestamps,                   // created_at, updated_at (both notNull, updated_at auto-touches)
  ...softDelete,                   // deleted_at (nullable)
});
```

### The timestamps are `timestamp(3)`, deliberately

All three declare millisecond precision rather than taking Postgres's default.
A bare `timestamp` stores microseconds ([Date/Time Types](https://www.postgresql.org/docs/current/datatype-datetime.html):
"By default, there is no explicit bound on precision", resolution "1
microsecond"), but these use `mode: "date"`, which drizzle reads back through
`new Date(...)` - and a JS `Date` cannot hold microseconds.

Those unreadable digits are not merely wasted, they lose rows. Sort a keyset
page on `created_at` and the boundary handed back is already truncated, so the
usual predicate matches neither branch for a row sitting between the truncated
boundary and the next stored value:

```sql
WHERE (created_at < $boundary) OR (created_at = $boundary AND id < $id)
--          excludes it              `=` misses on the lost microseconds
```

Measured: 3 rows seeded, paged with limit 1, **2 returned**. Not out of order -
one row gone, silently. Declaring 3 makes what is stored exactly what can be
read back.

**Upgrading from 0.4.x** means one migration: `drizzle-kit generate` emits an
`ALTER` narrowing the three columns. Anything written through `mode: "date"`
was already millisecond-truncated in practice, so no readable value changes.

## Keyset (cursor) pagination for a list endpoint

Four pieces compose: clamp the requested page size, build the tiebreaking
predicate/order, fetch one row past the limit to know if there's more, then
wrap the page in the response envelope.

```ts
import {
  clampPageSize,
  createKeysetCursorCodec,
  fetchKeysetPage,
  keysetOrderBy,
  keysetSeek,
  toListEnvelope,
} from "@anbase/db";

const cursorCodec = createKeysetCursorCodec(process.env.CURSOR_KEY!);
const limit = clampPageSize(query.limit);
const cursor = cursorCodec.decode(query.cursor, (raw) => raw);

const page = await fetchKeysetPage(
  async (fetchLimit) =>
    db.select().from(events)
      .where(cursor ? keysetSeek(events.createdAt, events.id, cursor, "asc") : undefined)
      .orderBy(...keysetOrderBy(events.createdAt, events.id, "asc"))
      .limit(fetchLimit),
  limit,
  (lastItem) =>
    cursorCodec.encode({ sortValue: lastItem.createdAt.toISOString(), id: lastItem.id }),
);

return toListEnvelope(page);
// => { object: "list", data: [...], hasMore: boolean, nextCursor: string | null }
```

`fetchKeysetPage`'s `fetchPage` callback is always called with `limit + 1` -
it fetches the lookahead row itself; the caller's `where`/`orderBy` still
defines order, but `keysetSeek`/`keysetOrderBy` are what should build them,
not a hand-written predicate. `cursorCodec.decode(raw, parseSortValue)`
returns `null` (never throws) on a tampered, forged, or key-mismatched
cursor, so treat a `null` result as "start from the first page," not an
error.

### `keysetSeek`/`keysetOrderBy` - the tiebreaker is not optional

A sort column is rarely unique (`created_at` collides under concurrent
inserts). Without a tiebreaker, rows are silently skipped or duplicated
across pages, and no correctness test catches it - the query returns
plausible rows either way, and the loss only appears under load at a
specific timestamp collision.

`keysetSeek(sortColumn, idColumn, cursor, direction)` emits the predicate as
**one row-value comparison** - `(sort, id) > (cursor.sortValue, cursor.id)`
for `"asc"`, `<` for `"desc"` - never the OR-expanded equivalent
(`sort > $1 OR (sort = $1 AND id > $2)`). Both forms return identical rows,
but only the row-value form can be satisfied as an index condition against a
`(sort, id)` composite btree index. Measured on a 400k-row table: the OR form
fell back to a full-index `Filter` scan (2263 buffers, 22ms, discarding
200k+ rows); the row-value form used an `Index Cond` straight to the
boundary (4 buffers, 0.1ms). `keysetOrderBy(sortColumn, idColumn, direction)`
returns `[SQL, SQL]` for `.orderBy(...)` - always the id column in the same
direction as the sort column, which is what makes the order stable enough
for `keysetSeek`'s comparison to mean what it says.

### The cursor is opaque and authenticated, not just encoded

`createKeysetCursorCodec(keyBase64)` builds a codec around
`@anbase/crypto`'s `createSecretCipher` - AES-256-GCM, the same 32-byte
base64 key shape that primitive already requires, injected by the caller
(an env var, typically). `encode`/`decode` operate on the same `{s, i}` JSON
payload the pre-0.7.0 codec exposed directly, but now under encryption:
decoding without the right key, or decoding tampered ciphertext, fails the
GCM auth check and returns `null` - the same "no cursor" path a malformed
cursor already took.

**Before 0.7.0** the cursor was `base64url(JSON.stringify({s, i}))` - trivially
decodable in a browser console, and carrying no authentication of its own.
[AIP-158](https://google.aip.dev/158) calls out exactly this shape as
insufficient: "must not be user-parseable... base-64 encoding an otherwise-
transparent page token is not a sufficient obfuscation mechanism." Rotating
the key invalidates every outstanding cursor - they decode to `null`, which
callers already handle as "render a fresh first page."

**Cursors issued before 0.7.0 decode to `null`** under the new codec - they
were never encrypted, so GCM auth verification fails closed, the same
guarantee the 0.4.x → 0.5.0 format change already relied on for its own
breaking change.

## SQLSTATE checks (unique violations, etc.)

`hasSqlState`/`isUniqueViolation` walk the error's `.cause` chain because drizzle-orm 0.44 re-throws driver errors as `DrizzleQueryError`, putting the original postgres.js error (which carries `.code`) on `.cause` - a shallow `error.code === "23505"` check silently never matches:

```ts
import { isUniqueViolation } from "@anbase/db";

try {
  await db.insert(users).values({ email });
} catch (err) {
  if (isUniqueViolation(err)) {
    throw new DuplicateUserError();
  }
  throw err;
}
```

Use `hasSqlState(error, "23503")` (or any other SQLSTATE) for cases beyond the built-in unique-violation helper.

The `.cause` walk is capped at a depth of 5 (`MAX_CAUSE_DEPTH`), headroom over the real driver/ORM nesting (2 levels) that turns a cyclic or adversarially-deep `.cause` chain into a clean `false` instead of an infinite loop.

## Jsonb metadata filtering

```ts
import { metadataContains } from "@anbase/db";

await db.select().from(events)
  .where(metadataContains(events.metadata, { orgId: "org_123", kind: "invite" }));
```

Generates `column @> '{"orgId":"org_123","kind":"invite"}'::jsonb` - GIN-indexable Postgres containment, filter value bound as a parameter (never interpolated).

## Migration-drift startup guard

`refuseIfDatabaseBehind` is the generic decision primitive: it only knows how
to react to a pending count, not how to compute one. `countPendingMigrations`
is the drizzle+postgres reader that produces that count - pair them:

```ts
import { countPendingMigrations, refuseIfDatabaseBehind } from "@anbase/db";
import { createLogger } from "@anbase/logger";

await refuseIfDatabaseBehind({
  pending: countPendingMigrations({
    client: queryClient,          // the postgres.js Sql client, e.g. from createPostgresDb
    migrationsFolder: "drizzle",  // the folder drizzle-kit generate writes into
  }),
  logger: createLogger({ name: "startup" }),
  exit: (code) => process.exit(code),
});
```

Logs an error and calls `exit(1)` when there are pending migrations. If
`pending()` throws (database unreachable), it logs a warning and returns
without exiting - an unreachable database is not evidence of drift. `exit` is
injected (not assumed to be `process.exit`) so it's testable; the function
always `return`s afterward regardless of what `exit` does.

### `countPendingMigrations` - what "pending" actually means

There is no `migrator.pendingMigrations()` on drizzle-orm - `drizzle-orm/migrator`
exports exactly one function, `readMigrationFiles`, which only lists migration
files on disk. `countPendingMigrations` reimplements drizzle's own ledger
comparison (`PgDialect.migrate`, `drizzle-orm/pg-core/dialect.js`) as a
read-only count, so you never have to reverse-engineer it yourself:

- A migration file is pending iff its journal timestamp (`folderMillis`) is
  **strictly greater than** the ledger's single most recently applied
  `created_at` - matching drizzle's own `<` comparison exactly. `created_at`
  is a Postgres `bigint`, read back by postgres.js as a `string`; getting the
  `Number(...)` conversion wrong (or using `>=` instead of `>`) is exactly the
  off-by-one this function exists to absorb.
- **No ledger table at all, or a ledger table that exists but is empty,
  both mean every migration is pending** - not zero. A fresh database that
  has never run `drizzle-kit migrate` must fail the guard, not pass it by
  accident.
- Detecting "the ledger table doesn't exist" uses `to_regclass(...) is not
  null`, which resolves to `NULL` rather than throwing on a missing table or
  schema - so a genuine connection failure (wrong host, auth failure, network
  partition) still throws and is still caught by `refuseIfDatabaseBehind`'s
  own "unreachable database" branch, rather than being misread as "nothing is
  pending."
- `migrationsSchema`/`migrationsTable` default to drizzle's own defaults
  (`"drizzle"` / `"__drizzle_migrations"`) and only need overriding if
  `drizzle-kit migrate` was configured with different ones - matching
  whatever `migrate(db, { migrationsSchema, migrationsTable })` was actually
  called with.
- Postgres-and-drizzle only, matching this package's peer dependencies. A
  different ORM or database needs its own reader behind the same `pending`
  thunk - `refuseIfDatabaseBehind` doesn't change either way.
- The `drizzle-orm` peer is `^0.45.2`: earlier releases, 0.44 included, are
  open to GHSA-gpj5-g38j-94v9 (SQL injection through identifier escaping).
  Bun does not warn when the installed version is below a peer's range, so
  check with `bun why drizzle-orm` and raise it with `bun add
  'drizzle-orm@^0.45.2'`.

## Lazy client singleton

```ts
import { createLazySingleton } from "@anbase/db";

export const db = createLazySingleton(() => drizzle(connectionString));
```

Importing `db` does nothing; the factory runs on first property access on the returned proxy, and the result is cached and reused.

What a property read off the proxy gives back:

| Property value | What you get | Since |
|---|---|---|
| Plain data (object, string, number) | The real value itself | always |
| Ordinary method | A function that always runs with the real instance as `this`, so `const run = proxy.run; run()` works | always |
| Callable object (a function carrying its own properties, like postgres.js's `Sql` client) | A wrapper that forwards calls, tagged-template calls, `new`, property reads and writes, `in` and `Object.keys` to the real value; its own methods also run with the real value as `this` | 0.7.6 |

A callable comes back as the same wrapper on every read (`proxy.run === proxy.run`). Before 0.7.6 it came back as a fresh `bind()` copy with none of its own properties.

### What `queryClient` is safe for

With `createPostgresDb` behind the proxy (the shape the CLI's `db` module generates as `database`), `database.queryClient` is safe for everything the postgres.js client does:

```ts
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { database } from "@your-scope/db";

const db = drizzle(database.queryClient); // reads queryClient.options
await db.execute(sql`select 1 as one`);   // [{ one: 1 }]

const [row] = await database.queryClient`select ${2}::int as two`; // { two: 2 }
await database.queryClient.unsafe("select 1");
await database.queryClient.begin(async (tx) => tx`select 1`);
database.queryClient.options.max;          // the real connection options
await database.queryClient.end();          // closes the real pool
```

It is a forwarding wrapper, not the client object itself, so identity checks differ: `database.queryClient === database.db.$client` is `false`. When a library compares by identity (or keys a `WeakMap` by the client), pass `database.db.$client`, which is drizzle's own property holding the real client (the same instance `createPostgresDb` built). Needs `@anbase/db` 0.7.6 or later: on 0.7.5 and earlier `drizzle(database.queryClient)` throws `undefined is not an object (evaluating 'client.options.parsers')` (Bun) or `Cannot read properties of undefined (reading 'parsers')` (Node), and `database.db.$client` is the workaround.

To pick up the fix in an existing project: `bun update @anbase/db`, then check `bun pm ls | grep @anbase/db` shows 0.7.6 or later. No generated file changes.

## Postgres client factory

`createPostgresDb({ url, schema, options?, onNotice? })` builds a `{ db, queryClient }` pair from a connection string, a Drizzle schema, and postgres.js connection options - the one piece actually duplicated between a Bun/Docker deployment and a Cloudflare Workers one. It has no notion of "runtime" itself; how often it's called is the caller's decision, and that decision genuinely differs by deploy target:

```ts
// Bun/Docker - built once, lazily, at module scope
import { createLazySingleton, createPostgresDb } from "@anbase/db";
import * as schema from "./schema";

export const database = createLazySingleton(() =>
  createPostgresDb({
    url: process.env.DATABASE_URL!,
    schema,
    options: { max: 10, prepare: true },
  }),
);
// Use database.db and database.queryClient at the call site.
```

Keep the pair behind the proxy and read `database.db`/`database.queryClient` where they are used. Destructuring (`export const { db, queryClient } = createLazySingleton(...)`) reads both properties at import time, which runs the factory and builds the client immediately, so the laziness is lost.

`options` has no defaults from this package except `onnotice` (see "Postgres NOTICE messages" below) - `prepare` in particular needs to match what's actually on the other end of the connection (a direct Postgres connection vs. a transaction-mode pooler like PgBouncer accept prepared statements differently), which varies by backend, not by runtime.

## Request-scoped Postgres client (Cloudflare Workers)

A binding like Hyperdrive's connection string only exists inside `fetch(request, env)`, never at module scope, so the client can't be built once and reused the way Bun's can - it has to be built fresh per request. `createRequestScopedPostgresDb` is the Workers counterpart to `createLazySingleton`: it exports `db`/`queryClient` proxies that read whichever client is active for the *current* request (via `node:async_hooks`' `AsyncLocalStorage`), and a `runWithPostgresDb` to scope one:

```ts
// db.ts - shared between the Bun and Workers entry points
import { createRequestScopedPostgresDb } from "@anbase/db";
import * as schema from "./schema";

export const { db, queryClient, runWithPostgresDb } =
  createRequestScopedPostgresDb({
    // Optional: only needed if this same module is also used on Bun/Docker,
    // where there's never a request scope and this fallback is used instead.
    fallback: () => ({
      url: process.env.DATABASE_URL!,
      schema,
      options: { max: 10, prepare: true },
    }),
  });
```

```ts
// index.worker.ts - the Cloudflare Workers entry point
import { db, runWithPostgresDb } from "./db";

export default {
  fetch(request: Request, env: { HYPERDRIVE: { connectionString: string } }) {
    return runWithPostgresDb(
      {
        url: env.HYPERDRIVE.connectionString,
        schema,
        options: { max: 5, fetch_types: false, prepare: true },
      },
      () => appFetch(request),
    );
  },
};
```

Accessing `db`/`queryClient` outside of `runWithPostgresDb` and with no `fallback` configured throws - there is no client to resolve to.

`queryClient` here is itself callable and forwards everything to the active request's postgres.js client, the same as the lazy singleton's (see "What `queryClient` is safe for" above): `drizzle(queryClient)`, ``queryClient`select 1` ``, `.unsafe()`, `.begin()`, `.options`, `Object.keys(queryClient)`. `db.$client` is the active request's real client. Before 0.7.6 a tagged-template call on `queryClient` threw `is not a function`, `Object.keys(queryClient)` threw a proxy invariant `TypeError`, and `db.$client` had no `.options`.

The `anbase` CLI's `db` module generates this shape when `backend-workers` is applied (see `anbase-cli`):

- `database = createRequestScopedPostgresDb({ fallback })` in `packages/db/src/client.ts` - the fallback is the Bun entry's one lazy client on `DATABASE_URL`.
- `runWithDatabase(fn, binding?)` runs `fn` on a client of its own, from the Hyperdrive binding's `connectionString` when one is passed, else `DATABASE_URL`, with `{ max: 5, fetch_types: false }` (Cloudflare's postgres.js guide for Hyperdrive).
- No `end()`: the request's connections close with it.
- The backend Worker's generated `around` chain calls `runWithDatabase` once per request.
- better-auth's `drizzleAdapter(database.db)` works per request: the adapter reads `db` on every call, not at construction (`@better-auth/drizzle-adapter` 1.7.5), and `database.db` dispatches to the active request's client.
- Without `hyperdriveIds` the module warns: each Worker request connects straight to Postgres, with no pooling.

## Postgres NOTICE messages

Postgres sends a NOTICE for things that are not errors: `websearch_to_tsquery` on input with no searchable words, `drop table if exists` on a missing table, a `raise notice` in a function. postgres.js hands each one to its `onnotice` option and, with none set, prints it with `console.log`, which bypasses the structured logger and can put query input on stdout. Its README says `onnotice: false` silences them; in postgres.js 3.4.9 it does not (the check is a truthiness test that falls back to `console.log`), so silencing takes a function.

`@anbase/db` 0.8.0 and later sets one on every client it builds:

| Where | Option | Type | Default | Effect |
|---|---|---|---|---|
| `createPostgresDb` config | `onNotice` | `(notice: PostgresNotice) => void` | none | Receives every notice. Wins over `options.onnotice` |
| `createPostgresDb` config | `options.onnotice` | same | none | postgres.js's own option, still honoured when `onNotice` is unset |
| (neither set) | | | `dropPostgresNotice` | Notices are dropped, never printed |
| `createRequestScopedPostgresDb` options | `onNotice` | same | none | Handler for the fallback and for every `runWithPostgresDb` config that sets neither `onNotice` nor `options.onnotice`; a config's own handler wins |

`logPostgresNotice(logger, options?)` builds a handler that logs through an `@anbase/logger` (pino) logger:

| Option | Type | Default | Effect |
|---|---|---|---|
| `level` | `LogLevel` (`fatal`, `error`, `warn`, `info`, `debug`, `trace`, `silent`) | `"debug"` | Level the line is logged at. `silent` logs nothing |
| `toLogFields` | `(notice: PostgresNotice) => Record<string, unknown>` | `pickPostgresNoticeFields` | Builds the line's fields. The default keeps `severity`, `code` and `message` only (`POSTGRES_NOTICE_LOG_FIELDS`). `message` is whatever the notice interpolates, user input included |
| `message` | `string` | `"postgres notice"` | The line's `msg` |

```ts
import { createLazySingleton, createPostgresDb, logPostgresNotice } from "@anbase/db";
import { createLogger } from "@anbase/logger";
import * as schema from "./schema";

const logger = createLogger({ name: "db", level: "info" });

export const database = createLazySingleton(() =>
  createPostgresDb({
    url: process.env.DATABASE_URL!,
    schema,
    onNotice: logPostgresNotice(logger, { level: "debug" }),
  }),
);
```

A notice then logs as `{"level":20,"name":"db","severity":"NOTICE","code":"00000","message":"...","msg":"postgres notice"}`, and only when the logger's own level lets `debug` through. `message` carries whatever a `RAISE NOTICE` (or a built-in notice) interpolates, which can be user input. To keep it out of the log, map the fields yourself:

```ts
onNotice: logPostgresNotice(logger, {
  level: "info",
  toLogFields: ({ severity, code }) => ({ severity, code }),
}),
```

A `PostgresNotice` is postgres.js's parsed field map (`severity`, `severity_local`, `code`, `message`, `detail`, `hint`, `where`, `position`, `routine` and the rest, as strings). Never log the whole object: `detail`, `where` and `internal_query` can quote row data or the statement, and `message` can quote user input.

The `anbase` CLI's `db` module generates this wiring in `packages/db/src/client.ts`, in both the Bun and the Workers variant, and adds `@anbase/logger` to `packages/db`:

```ts
// Server NOTICEs can quote query input, so they reach the logger as their
// severity, code and message only, never stdout.
const logger = createLogger({ name: "db", level: config.log.level });
const onNotice = logPostgresNotice(logger, { level: "debug" });
```

The level comes from the `db.noticeLogLevel` answer (default `debug`; `silent` drops them); the logger's own level is the project's `LOG_LEVEL`, so at the default `info` notices are not written at all. Change it with `anbase upgrade db --answer db.noticeLogLevel=info --apply`.

**Adopting it in an existing project:** `anbase upgrade db --apply`. It rewrites `packages/db/src/client.ts` to the version above (a fast-forward when the file is as anbase generated it, a three-way merge when you edited it) and installs `@anbase/db@^0.8.0` and `@anbase/logger` in `packages/db`. Without the CLI, `bun add @anbase/db@^0.8.0 @anbase/logger` in `packages/db` and pass `onNotice` as in the example. Upgrading `@anbase/db` alone already stops the `console.log` output, because the default is to drop.

Changing `client_min_messages` (which notices the server sends at all) is a database setting, not something this package sets; put it in the connection options (`options: { connection: { client_min_messages: "warning" } }`) if you want the server to stop sending them.

## Your own tables and queries (generated `packages/db`)

The `anbase` CLI's `db` module writes two barrels it keeps up to date,
`packages/db/src/index.ts` and `packages/db/src/schemas/index.ts`, and each
re-exports a file the project owns: `src/<db.extensionFile>.ts` and
`src/schemas/<db.extensionFile>.ts` (default `app`, so `src/app.ts` and
`src/schemas/app.ts`). Put the project's own tables in the schemas one and
its queries in the other; anbase writes them once and never changes them
again, so `anbase upgrade` keeps reaching the barrels without touching your
code.

```ts
// packages/db/src/schemas/app.ts
import { primaryId, timestamps } from "@anbase/db";
import { pgTable, text } from "drizzle-orm/pg-core";

export const documents = pgTable("documents", {
  id: primaryId(),
  title: text("title").notNull(),
  ...timestamps,
});
```

Then `bun run db:generate` and `bun run db:migrate` in `packages/db`. The
answer's rules, how to turn it off, and adopting it in an older project are
in the `anbase-cli` skill's "Extension points" section.

## Least-privilege app role (generated `packages/db`)

The `anbase` CLI's `db` module can give the runtime a role that reads and
writes rows but cannot change the schema: `--answer db.appRole=app_user`
(answers, defaults and the upgrade path are in `anbase-cli`, "Least-privilege
app role"). What it generates for `dml` access:

```sql
-- anbase:app-role {"role":"app_user","access":"dml","schema":"public","revokePublicCreate":true,"ledgerRead":true}
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'app_user') THEN
    CREATE ROLE "app_user" NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
  END IF;
END
$$;
--> statement-breakpoint
REVOKE CREATE ON SCHEMA "public" FROM PUBLIC;
--> statement-breakpoint
GRANT USAGE ON SCHEMA "public" TO "app_user";
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "public" TO "app_user";
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA "public" GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO "app_user";
--> statement-breakpoint
GRANT USAGE ON ALL SEQUENCES IN SCHEMA "public" TO "app_user";
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA "public" GRANT USAGE ON SEQUENCES TO "app_user";
--> statement-breakpoint
GRANT USAGE ON SCHEMA "drizzle" TO "app_user";
--> statement-breakpoint
GRANT SELECT ON TABLE "drizzle"."__drizzle_migrations" TO "app_user";
```

- The file is a drizzle-kit custom migration (`db:generate --custom`), so it
  runs with the rest through `db:migrate`, in the same transaction.
- No password enters the ledger. Where the role logs in, create it first
  (local compose does it through `packages/db/initdb/app-role.sql`; elsewhere
  SQL as the owner or IaC) and the `DO` block skips.
- The ledger `SELECT` is what lets `countPendingMigrations` (above) run as
  the app role at startup.
- With the role set, the generated `.env.example` gives the runtime the
  role (`DATABASE_URL=postgres://app_user:${DATABASE_APP_ROLE_PASSWORD}@...`)
  and drizzle-kit the owner (`DATABASE_MIGRATION_URL`, which
  `drizzle.config.ts` reads). Changing an answer later is one
  `anbase upgrade db --answer ... --apply`, which writes the delta
  migration; a change anbase cannot write (a role rename) is refused before
  anything is recorded.
- Verified against Postgres 17: as `app_user`, insert/update/select/delete
  succeed; `CREATE TABLE` fails with `permission denied for schema public`,
  `DROP`/`ALTER` with `must be owner of table`, `TRUNCATE` and ledger writes
  with `permission denied for table` (SQLSTATE `42501`).

## Common mistakes

| Mistake | Fix |
|---|---|
| Checking `error.code === "23505"` directly on a caught drizzle error | Use `isUniqueViolation(err)` / `hasSqlState(err, code)` - drizzle wraps the real error under `.cause` |
| Treating a `codec.decode` result of `null` as an error to throw | Treat `null` as "no cursor, start from page one" |
| Calling `fetchPage` with the caller-requested `limit` | Don't - `fetchKeysetPage` already asks for `limit + 1` internally; the callback receives that inflated number automatically |
| Running a second `COUNT(*)` query to compute `hasMore` | Unnecessary - `fetchKeysetPage`'s lookahead-row fetch already answers it |
| Hand-writing `sort > $1 OR (sort = $1 AND id > $2)` for the keyset predicate | Use `keysetSeek` - the OR form returns the same rows but can't use a composite index as an index condition, only as a filter |
| Sorting by `orderBy(asc(sortColumn))` alone, with no tiebreaker | Use `keysetOrderBy` - a non-unique sort column without a tiebreaker silently skips or duplicates rows under concurrent inserts |
| Constructing the drizzle client at module top level | Wrap it in `createLazySingleton` (Bun) or `createRequestScopedPostgresDb` (Workers) so import order doesn't matter and importing a module never opens a connection |
| Migrating through the app-role URL, a pooler or Hyperdrive | Migrate as the owner, always the same role: `ALTER DEFAULT PRIVILEGES` covers only tables created by the role that ran it |
| Creating the app role in Neon's Console, API or Terraform `neon_role` | Those roles join `neon_superuser` (`BYPASSRLS`, `pg_write_all_data`) and ignore the grants; create it in SQL (the generated migration does) |
| Editing an applied `*_app_role_grants.sql` to change access | Change the `db.appRole*` answer; the CLI adds a delta migration |
| Hand-writing `REVOKE UPDATE, DELETE` and a trigger to make one table append-only | `--answer db.appendOnlyTables=<table>` (the `anbase-cli` skill, "Append-only tables"); the CLI writes the triggers and the revoke, and repeats the revoke after every later app-role migration |
| Interpolating a metadata filter into raw SQL by hand | Use `metadataContains` - it binds the filter as a parameter |
| Destructuring the lazy singleton (`const { db, queryClient } = createLazySingleton(...)`) | Export the proxy (`database`) and read `database.db` at the call site; destructuring runs the factory at import |
| Returning a callable directly from the `createLazySingleton` factory (`createLazySingleton(() => postgres(url))`) | Return an object holding it (`createPostgresDb`'s `{ db, queryClient }`); the proxy itself is a plain object and cannot be called |
| Comparing `database.queryClient` by identity or using it as a `WeakMap` key | Use `database.db.$client`, the real client; `queryClient` is a forwarding wrapper |
| Passing `onnotice: false` to postgres.js to silence notices, or `onnotice: console.log` | `false` still prints with `console.log`. Pass `onNotice: logPostgresNotice(logger)` (or nothing: `@anbase/db` drops them by default) |
| Logging a whole `PostgresNotice` (`onNotice: (n) => logger.info(n)`) | `detail`, `where` and `internal_query` can quote row data. Use `logPostgresNotice`, whose default logs `severity`, `code` and `message` only. `message` can still quote user input (whatever the notice interpolates); to drop it pass `toLogFields: ({ severity, code }) => ({ severity, code })` |
| Hand-rolling an `AsyncLocalStorage`+`Proxy` dance to scope a Postgres client per Workers request | Use `createRequestScopedPostgresDb` - it already does exactly this |
| Calling a nonexistent `migrator.pendingMigrations()` for the guard's `pending` thunk | Use `countPendingMigrations({ client, migrationsFolder })` - drizzle-orm has no built-in pending-count API |
| Treating "no ledger table yet" as zero pending migrations | `countPendingMigrations` already treats an absent or empty ledger as everything pending, matching a fresh database that must run its first migration |

## Don't hand-roll this

Don't write your own encrypted or base64 cursor codec, a hand-rolled row-value or OR-expanded keyset predicate, a `LIMIT n+1` pagination loop, a `.code`-only Postgres error check, a "check migrations before serving traffic" script, a drizzle pending-migrations counter, or a duplicate Bun-vs-Workers Postgres/Drizzle client factory (request-scoped or otherwise) - `@anbase/db` already covers all of it, tested against drizzle-orm 0.44's actual error-wrapping behavior.
