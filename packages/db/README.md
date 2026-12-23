# @anbase/db

Drizzle conventions: column helpers, a composite keyset-cursor codec and
fetch-and-slice helper, a Stripe-shaped list envelope, a jsonb containment
filter, SQLSTATE checks, a lazy client proxy, a runtime-agnostic Postgres
client factory, and a startup migration guard.

Part of [anbase](../../README.md). Zero business logic: see the boundary
check at `tools/boundary/`.

## Usage

### Keyset pagination

`createKeysetCursorCodec(keyBase64)` builds an opaque, authenticated cursor
codec. `keysetSeek`/`keysetOrderBy` emit the row-value predicate and matching
`ORDER BY` a non-unique sort column needs, so the tiebreaker isn't left to
the caller to get right. `fetchKeysetPage` is the count-avoiding fetch: it
asks for one row more than the page size, and whether that extra row came
back is how `hasMore` is answered without a second query.

```ts
import {
  clampPageSize,
  createKeysetCursorCodec,
  fetchKeysetPage,
  keysetOrderBy,
  keysetSeek,
  toListEnvelope,
} from "@anbase/db";
import { db } from "./client";
import { widgets } from "./schema";

const cursorCodec = createKeysetCursorCodec(process.env.CURSOR_KEY!);
const cursor = cursorCodec.decode(rawCursor, Number);

const page = await fetchKeysetPage(
  (limit) =>
    db
      .select()
      .from(widgets)
      .where(cursor ? keysetSeek(widgets.rank, widgets.id, cursor, "asc") : undefined)
      .orderBy(...keysetOrderBy(widgets.rank, widgets.id, "asc"))
      .limit(limit),
  clampPageSize(requestedLimit),
  (lastItem) =>
    cursorCodec.encode({ sortValue: lastItem.rank, id: lastItem.id }),
);

const envelope = toListEnvelope(page); // { object: "list", data, hasMore, nextCursor }
```

A numeric sort column parses with `Number`; a timestamp sort column parses
with its ISO string form (`(iso) => iso`, compared as text) rather than a
`Date` - `TSortValue` is constrained to `string | number` to keep the codec
simple. A malformed cursor decodes to `null`, never throws - treat it as "no
cursor" (start from the beginning), not a hard error.

**`keysetSeek`/`keysetOrderBy`, not a hand-written predicate.** `keysetSeek`
emits `(sort, id) > (cursor.sortValue, cursor.id)` as one row-value
comparison - the OR-expanded equivalent (`sort > $1 OR (sort = $1 AND id >
$2)`) returns the same rows but can't be satisfied as an index condition
against a `(sort, id)` composite index; measured on a 400k-row table, the OR
form fell back to a full-index scan (2263 buffers, 22ms) where the row-value
form used the index directly (4 buffers, 0.1ms). `keysetOrderBy` always
appends the id column in the same direction, which is what makes the sort
stable enough for `keysetSeek`'s comparison to be correct in the first place.

**`keyBase64` is a caller-supplied 32-byte AES-256 key, base64-encoded** (the
same shape `@anbase/crypto`'s `createSecretCipher` already requires - this
codec is built on it). Rotating the key invalidates every outstanding
cursor: they decode to `null`, the same path a tampered cursor already takes,
so callers don't need special handling for it.

**Before 0.7.0** the cursor was `base64url(JSON.stringify({s, i}))` - decodable
in a browser console, and carrying no authentication of its own, both of
which [AIP-158](https://google.aip.dev/158) calls out as insufficient for a
page token ("must not be user-parseable... base-64 encoding an otherwise-
transparent page token is not a sufficient obfuscation mechanism"). Cursors
issued before 0.7.0 fail closed and decode to `null` under the new codec,
rather than being misread - the same property the 0.4.x → 0.5.0 cursor-format
change already relied on.

`timestamps` and `softDelete` declare `timestamp(3)`. Postgres would otherwise
store microseconds that `mode: "date"` can never read back, and feeding a
truncated boundary into a keyset predicate drops rows silently. Upgrading from
0.4.x emits one `ALTER` migration from `drizzle-kit generate`.

### Metadata filtering

```ts
import { metadataContains } from "@anbase/db";

db.select()
  .from(widgets)
  .where(metadataContains(widgets.metadata, { plan: "pro" }));
```

### SQLSTATE checks

```ts
import { isUniqueViolation } from "@anbase/db";

try {
  await db.insert(widgets).values(row);
} catch (err) {
  if (isUniqueViolation(err)) throw new ConflictError("widget already exists");
  throw err;
}
```

### Lazy client

```ts
import { createLazySingleton } from "@anbase/db";

export const db = createLazySingleton(() => drizzle(connect()));
```

Importing this module never opens a connection - only the first property
access on `db` calls the factory, and every access after that reuses the same
instance.

Methods read off the proxy always run with the real instance as `this`. A
callable property that carries its own properties (postgres.js's `Sql`
client) comes back as a forwarding wrapper, so `drizzle(database.queryClient)`,
tagged-template calls, `.unsafe()`, `.options` and `.end()` all reach the real
client. The wrapper is not the client object itself: for an identity check use
`database.db.$client`.

### Postgres client

`createPostgresDb({ url, schema, options?, onNotice? })` builds a `{ db, queryClient }`
pair from a connection string, a Drizzle schema, and postgres.js
connection options - the one piece actually duplicated between a Bun/Docker
deployment and a Cloudflare Workers one. It has no notion of "runtime"
itself; how often it's called is the caller's decision, and that decision
genuinely differs by deploy target:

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
```

Read `database.db`/`database.queryClient` at the call site: destructuring the
proxy reads both properties at import time and builds the client there.

`options` has no defaults from this package except `onnotice` - `prepare`
in particular needs to match what's actually on the other end of the
connection (a direct Postgres connection vs. a transaction-mode pooler like
PgBouncer accept prepared statements differently), which varies by backend,
not by runtime.

### Postgres NOTICE messages

postgres.js prints every server NOTICE with `console.log` unless `onnotice`
is set (and `onnotice: false` does not stop it). Every client this package
builds drops notices by default; pass `onNotice` to `createPostgresDb` (or to
`createRequestScopedPostgresDb`, for every client it builds) to receive them.
`logPostgresNotice(logger, { level?, toLogFields?, message? })` logs them
through an `@anbase/logger` logger, at `debug` by default, as their
`severity`, `code` and `message` only:

```ts
createPostgresDb({
  url: process.env.DATABASE_URL!,
  schema,
  onNotice: logPostgresNotice(logger, { level: "debug" }),
});
```

### Request-scoped Postgres client (Cloudflare Workers)

A binding like Hyperdrive's connection string only exists inside
`fetch(request, env)`, never at module scope, so the client can't be built
once and reused the way Bun's can - it has to be built fresh per request.
`createRequestScopedPostgresDb` is the Workers counterpart to
`createLazySingleton`: it exports `db`/`queryClient` proxies that read
whichever client is active for the *current* request (via
`node:async_hooks`' `AsyncLocalStorage`), and a `runWithPostgresDb` to scope
one:

```ts
// db.ts - shared between the Bun and Workers entry points
import { createRequestScopedPostgresDb } from "@anbase/db";
import * as schema from "./schema";

export const { db, queryClient, runWithPostgresDb } =
  createRequestScopedPostgresDb({
    // Optional: only needed if this same module is also used on Bun/Docker,
    // where there's never a request scope and this fallback is used instead
    // (built lazily, once, like createLazySingleton).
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
      () => appFetch(request), // db/queryClient resolve to this request's client anywhere downstream
    );
  },
};
```

Accessing `db`/`queryClient` outside of `runWithPostgresDb` and with no
`fallback` configured throws - there is no client to resolve to.

### Migration guard

```ts
import { countPendingMigrations, refuseIfDatabaseBehind } from "@anbase/db";

await refuseIfDatabaseBehind({
  pending: countPendingMigrations({
    client: queryClient,
    migrationsFolder: "drizzle",
  }),
  logger,
  exit: process.exit,
});
```

Refuses to continue (logs an error naming the pending count, then
`exit(1)`) when the database is behind the migrations on disk, but tolerates
an unreachable database - `pending()` throwing logs a warning and lets the
caller continue, since an unreachable database is not evidence of drift.

`countPendingMigrations` reimplements Drizzle's own pending rule
(`PgDialect.migrate`) as a read-only count, since Drizzle exposes no
equivalent itself - it is postgres+drizzle-specific, matching this package's
peer dependencies. `migrationsSchema`/`migrationsTable` default to
Drizzle's own defaults (`"drizzle"` / `"__drizzle_migrations"`) and only need
overriding if `drizzle-kit migrate` was configured with different ones.
