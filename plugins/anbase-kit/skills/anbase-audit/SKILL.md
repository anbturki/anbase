---
name: anbase-audit
description: Use when a Bun/TypeScript project must record who did what to which record - an audit log, activity history, "every write writes an audit row", compliance or security event trail - from HTTP routes, MCP tools, bots or workers, when listing a tenant's or account's audit history with cursor pagination, when redacting secrets or capping the size of audit metadata, or when defining the audit table in a drizzle schema. @anbase/audit is the shared AuditPort (append/list) with a drizzle-postgres adapter and a table factory, and should be imported, never hand-rolled as a bespoke audit table, insert helper or list endpoint in a project.
---

# @anbase/audit

An append-only audit log behind a port: `append` one event (inside the
caller's transaction when given one), `list` a scope's events newest first
with an opaque keyset cursor. Events follow the WorkOS/Retraced shape
(`action`, `actor`, `targets[]`, `version`, `occurredAt`, `metadata`), and
every value the package writes is redacted, line-break-free and size-capped
before it reaches the database. The vocabulary (actions, actor kinds, target
kinds, surfaces) is the consumer's: all of them are plain strings.

See the `anbase` skill for how to install it and how to propose changes.

## What it exports (`src/index.ts`)

- **Port** - `AuditPort<TExecutor>` (`append(event, { executor? })`, `list(query, { executor? })`), `AuditAppendOptions`, `AuditListOptions`.
- **Extensions** - `extendAuditPort(port, extensions, policy?)`, `AUDIT_EXTENSION_POINTS`, `AUDIT_HOOK_POINTS`, `AUDIT_OVERRIDE_POINTS`, `AUDIT_OPERATIONS`, `AuditExtensions`, `AuditPlugin`, `AuditHookContext` (see "Extension points").
- **Factory** - `createAuditPort(config, extensions?)`, `AUDIT_ADAPTERS` (`["drizzle-postgres"]`), `type AuditAdapter`, `type AuditConfig`.
- **Adapter** - `drizzlePostgresAuditAdapter(options, policy)`, `DrizzlePostgresAuditOptions`, `DrizzlePostgresAuditExecutor` (a drizzle Postgres database or transaction), `DEFAULT_AUDIT_LIST_ORDER` (`"desc"`).
- **Table** - `createAuditTable(options?)`, `DEFAULT_AUDIT_TABLE`, `type AuditTable`, `AuditTableOptions`.
- **Policy** - `resolveAuditPolicy(options?)`, `DEFAULT_AUDIT_POLICY`, `AuditPolicy`, `AuditPolicyOptions`; `prepareAuditEvent(event, policy, { scopeRequired? })`, `PrepareAuditEventOptions` and `PreparedAuditEvent` for a second adapter to reuse.
- **Redaction** - `DEFAULT_AUDIT_REDACT_KEYS`, `DEFAULT_AUDIT_REDACTION_CENSOR` (`"[redacted]"`).
- **Types** - `AuditEventInput`, `AuditEvent`, `AuditActor`, `AuditTarget`, `AuditListQuery`, `AuditListFilter`, `AuditMetadata`, `AuditJsonValue`.

## The table

`createAuditTable()` returns a drizzle `pgTable` to export from the project's
schema, so `drizzle-kit generate` writes its migration:

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid` primary key | `gen_random_uuid()` |
| `occurred_at` | `timestamp(3) with time zone` | the event's time; defaults to `now()` |
| `recorded_at` | `timestamp(3) with time zone` | insert time, always `now()` |
| `scope_id` | `text`, nullable (`not null` with `scopeRequired`) | the partition the log is listed by; `null` for events outside any scope |
| `action`, `actor_kind`, `actor_id`, `surface`, `request_id` | `text not null` | |
| `targets` | `jsonb not null default '[]'` | `[{ kind, id }]` |
| `version` | `integer not null` | the event schema version |
| `metadata` | `jsonb not null default '{}'` | redacted, capped |
| `idempotency_key` | `text`, nullable | |

Indexes: `<table>_scope_keyset_idx` on `(scope_id, occurred_at desc, id desc)`
for listing, and two partial unique indexes making an idempotency key unique
per scope (`<table>_scope_idempotency_idx`) and among unscoped events
(`<table>_unscoped_idempotency_idx`).

No foreign keys, on purpose: an audit row must outlive the user, account or
record it names, and an `ON DELETE` would rewrite history.

| Option | Default | Effect |
|---|---|---|
| `tableName` | `"audit_events"` | table name, and the prefix of every index name |
| `scopeColumn` | `"scope_id"` | the scope column's name, e.g. `"organization_id"` |
| `schema` | none (search path) | a Postgres schema, e.g. `"audit"`; the project creates the schema itself |
| `scopeRequired` | `false` | marks the scope column `not null`, for a log where every event belongs to a tenant; the indexes stay the same |

```ts
import { createAuditTable } from "@anbase/audit";

export const auditEvents = createAuditTable({
  tableName: "events",
  schema: "audit",
  scopeColumn: "account_id",
  scopeRequired: true,
});
```

### Requiring a scope

Use `scopeRequired: true` when every audited action belongs to a tenant
(organization, account, project) and an unscoped row would be a bug. Leave it
off when some events are system-wide (a sign-in before an account is chosen,
a scheduled job): those need `scopeId: null`.

- The database refuses a null scope (`not null`, SQLSTATE `23502`), and the
  drizzle adapter refuses it first: `append({ ..., scopeId: null })` throws
  `UnprocessableError` with the issue `{ path: "scopeId", message: "Must not
  be null." }` before anything is written.
- The column keeps one TypeScript type, `string | null`, whichever way the
  option goes, so `AuditEventInput.scopeId` still accepts `null`. Narrow it in
  your own event type (`AuditEventInput & { scopeId: string }`) so the
  compiler catches a missing scope; the CLI's generated `AppAuditEvent` does
  this for you.
- The `<table>_unscoped_idempotency_idx` partial index (`scope_id is null`)
  stays and simply holds no rows, so turning the option on or off is one
  `SET NOT NULL` or `DROP NOT NULL` and never an index change.
- The column still has no foreign key; add one yourself only if deleting the
  tenant should be impossible while its audit rows exist.
- Turning it on for an existing table: `drizzle-kit generate` writes
  `ALTER TABLE "audit_events" ALTER COLUMN "scope_id" SET NOT NULL;`, which
  Postgres refuses while any row has a null scope. See "Turning scopeRequired
  on later" below.

## Creating the port

`createAuditPort` takes the adapter's options plus the policy options, all
explicit - the package never reads `process.env`.

```ts
import { createAuditPort } from "@anbase/audit";
import { createKeysetCursorCodec } from "@anbase/db";

const audit = createAuditPort({
  adapter: "drizzle-postgres",
  options: {
    db,                                    // drizzle(postgres(url))
    table: auditEvents,
    cursorCodec: createKeysetCursorCodec(env.AUDIT_CURSOR_KEY), // 32-byte base64 key
    maxPageSize: 50,
  },
  metadataMaxBytes: 8_192,
  redactKeys: ["ssn"],
});
```

| Option | Default | Effect |
|---|---|---|
| `options.db` | required | the drizzle database `list` reads and `append` writes with |
| `options.table` | required | the table from `createAuditTable` |
| `options.cursorCodec` | required | `@anbase/db`'s encrypted cursor codec; rotating its key sends every open cursor back to page one |
| `options.maxPageSize` | `@anbase/db`'s `MAX_PAGE_SIZE` (100) | lowers the page cap (positive integer; it cannot raise it) |
| `metadataMaxBytes` | `16384` | UTF-8 size of the serialized metadata, measured after redaction |
| `metadataMaxDepth` | `32` | deepest nesting of metadata objects and arrays |
| `redactKeys` | none | keys added to `DEFAULT_AUDIT_REDACT_KEYS`; the defaults always apply |
| `redactionCensor` | `"[redacted]"` | the value a redacted key is stored as |
| `maxFieldLength` | `512` | longest `action`, `surface`, `requestId`, `scopeId`, actor/target `kind`/`id` and `idempotencyKey` |
| `defaultVersion` | `1` | `version` written when an event names none |

A limit that is not a positive integer throws a `RangeError` at construction.

## Appending

```ts
await db.transaction(async (tx) => {
  await updateDocument(tx, input);
  await audit.append(
    {
      action: "document.updated",
      actor: { kind: "user", id: session.userId },
      targets: [{ kind: "document", id: input.id }],
      scopeId: session.accountId,
      surface: "http",
      requestId,
      metadata: { fields: ["title"], token: "..." }, // token is stored as "[redacted]"
      idempotencyKey: input.clientMutationId,
    },
    { executor: tx },
  );
});
```

- `executor` writes in the caller's transaction, so the audit row commits or
  rolls back with the change it records. Without it the port's `db` is used.
- `occurredAt` defaults to the database clock; `targets` to `[]`; `version`
  to `defaultVersion`.
- A repeated `idempotencyKey` within the same scope writes nothing (the first
  event wins; a retry with different content is not compared). Keys never
  collide across scopes.
- Redaction: `DEFAULT_AUDIT_REDACT_KEYS` is `@anbase/logger`'s redacted leaf
  keys (`authorization`, `cookie`, `set-cookie`, `password`, `secret`,
  `token`, `apiKey`, `api_key`, `accessToken`, `refreshToken`, `privateKey`),
  matched case-insensitively at any depth, plus `redactKeys`. Keys match
  exactly: `tokenCount` is kept.
- CR and LF are stripped from every metadata key and string (log injection).
  In the identifying fields they are rejected instead, since stripping could
  make two ids collide.
- Metadata follows `JSON.stringify` (dates become ISO strings, `undefined`
  keys drop), except values it would mangle silently: a `bigint`, function,
  `Map`, cycle, non-finite number or invalid date is rejected.
- Anything invalid throws `@anbase/errors`' `UnprocessableError` (422) with
  one issue per problem, by path (`metadata`, `actor.id`, `targets[0].id`),
  before anything is written. Messages never echo the rejected value.

## Listing

```ts
const page = await audit.list({
  scopeId: session.accountId,           // required; null lists unscoped events
  limit: 50,                            // clamped with @anbase/db's clampPageSize
  cursor: request.query.cursor,         // the previous page's nextCursor
  order: "desc",                        // default; "asc" for oldest first
  filter: {
    action: "document.updated",
    actorKind: "api_key",
    actorId: "key_9",
    target: { kind: "document", id: "doc_1" },
    surface: "mcp",
    occurredAtOrAfter: new Date("2026-02-01T00:00:00Z"),
    occurredBefore: new Date("2026-03-01T00:00:00Z"),
  },
});
// { items: AuditEvent[], hasMore, nextCursor }
```

- The scope filter is always applied: there is no call that lists across
  scopes. Authorise the caller for `scopeId` before calling `list`.
- Keyset order is `(occurred_at, id)`, so events sharing a timestamp are never
  skipped or repeated across pages. An unreadable or tampered cursor starts
  from page one.
- `page` is a `KeysetPage`; wrap it with `@anbase/db`'s `toListEnvelope` for
  the wire shape.
- `list(query, { executor: tx })` reads in the caller's transaction (from
  0.3.0), so a route that appends and then lists before committing sees its
  own rows, and a test that rolls back leaves nothing behind:

  ```ts
  await db.transaction(async (tx) => {
    await audit.append(event, { executor: tx });
    const page = await audit.list({ scopeId }, { executor: tx }); // sees event
    tx.rollback();
  });
  ```

## Append-only in the database

The package only ever inserts and selects. Making UPDATE, DELETE and TRUNCATE
impossible for the application's role is the database's job: triggers and
grants (INSERT and SELECT only) in a custom migration next to the table's.

## Extension points

Change what `append` and `list` do without forking the package. Reach for
the lowest rung that works (the contract every package follows is in the
`anbase-extend` skill):

| Need | Rung | Use |
|---|---|---|
| Another store | adapter | any object with `append` and `list` is an `AuditPort` |
| Add fields every event needs (a request origin), refuse an event, pin the scope a caller may list | hook | `beforeAppend`, `beforeList` |
| Observe what was written (metrics, a mirror) | hook | `afterAppend`, `onError` |
| Mask or drop metadata before it is stored (hash an email address) | override | `redact`, which gets `next` |
| Ship a reusable bundle of the above | plugin | `plugins: [...]` |
| Anything else | eject | the `anbase-eject` skill |

`extendAuditPort(port, extensions, policy?)` adds them around any
`AuditPort` (`policy` is the port's own `AuditPolicyOptions`, so hooks see
events redacted the way the port stores them; default: the default policy);
`createAuditPort(config, extensions?)` does the same for the drizzle-postgres
adapter and passes its config as the policy. With no `extensions`, or ones
that add nothing, both return the adapter itself.

```ts
import { createAuditPort, type AuditPlugin } from "@anbase/audit";

const requestOrigin: AuditPlugin = {
  id: "request-origin",
  hooks: {
    beforeAppend: (event) => ({ ...event, metadata: { ...event.metadata, origin: currentOrigin() } }),
  },
};

const audit = createAuditPort(config, {
  plugins: [requestOrigin],
  hooks: { beforeList: (query) => ({ ...query, scopeId: currentAccountId() }) },
  overrides: {
    redact: (metadata, next) => next({ ...metadata, email: maskEmail(metadata.email) }),
  },
});
```

| Point | Kind | Signature | Default | Effect |
|---|---|---|---|---|
| `beforeAppend` | hook | `(event: AuditEventInput, context: AuditHookContext) => AuditEventInput \| void` | none | runs before the write; return a replacement event, nothing to keep it, or throw a coded error to refuse |
| `afterAppend` | hook | `(result: void, event: AuditHookContext & { input }) => void` | none | runs after the row was written (or skipped as a duplicate idempotency key); observes only. `input` is the event as stored: after `redact` and the built-in redaction, so a mirror never sees a password |
| `beforeList` | hook | `(query: AuditListQuery, context: AuditHookContext) => AuditListQuery \| void` | none | runs before the read; return a replacement query (pin `scopeId`) or throw to refuse |
| `afterList` | hook | `(page: KeysetPage<AuditEvent>, event: AuditHookContext & { input }) => void` | none | runs after the read with the page returned; observes only |
| `onError` | hook | `(error, event: AuditHookContext & { op: "append" \| "list", phase, input }) => void` | none | sees every failed call, a refusing before hook included (`phase: "before"`), with an append's event redacted; the original error is rethrown after it |
| `redact` | override | `(metadata: Record<string, unknown>, next) => Record<string, unknown>` | returns the metadata unchanged | rewrites an event's metadata before the built-in redaction; `DEFAULT_AUDIT_REDACT_KEYS` and `redactKeys` still apply to whatever it returns |

`AuditHookContext` is `{ executor }`: the transaction the caller passed to
`append`/`list`, or `undefined`, so a hook can write in the same
transaction. Every hook takes one function or an array; plugins
(`AuditPlugin`: `id`, optional `requires`, `hooks`, `overrides`) run in list
order before the caller's own, and the caller's `redact` wraps the
plugins'. Errors carry a stable `code` (`@anbase/extend`'s
`isExtensionFailure`): `HOOK_FAILED` (an `afterAppend` throw sets
`operationCompleted: true`: the row is stored, so do not append again),
`PLUGIN_DUPLICATE`, `PLUGIN_REQUIRES`, `INVALID_PLUGIN_ID` and
`UNKNOWN_EXTENSION_POINT`, the last four when the port is built.

Adopting it in an existing project: `bun update @anbase/audit`, then pass
the extensions where the project builds its port (the generated
`apps/backend/src/lib/audit.ts`, which is the project's own file).
`@anbase/extend` installs with it as a peer dependency.

Gotchas:

- What a hook or `redact` adds is still validated, sanitised and size-capped
  like the caller's own metadata: a line break is stripped, a secret-named
  key is censored, and an event over `metadataMaxBytes` is refused.
- `redact` cannot bring a default-redacted key back: returning
  `{ password: "x" }` stores `{ password: "[redacted]" }`.
- Plugins cannot add columns yet: a field a plugin adds goes in `metadata`.
- `beforeAppend` and `redact` see the caller's event as given (they are where
  it is rewritten); `afterAppend` and `onError` only ever see it after your
  `redact` and the built-in redaction, a refused or failed append included.
  When `redact` itself throws, they are shown `metadata: {}`, never the raw
  values. `redact` runs once per append call, shared by the write and the
  hooks; a retry, even with the same event object, runs it again. If the
  event cannot be read at all (a getter that throws), `onError` still runs,
  shown `input: undefined`.
- There is no override of `append` or `list` as a whole: to change how
  events are stored or read, pass your own `AuditPort` (an adapter) to
  `extendAuditPort`, and keep the hooks.
- Every `afterAppend`, `afterList` and `onError` hook runs even when an
  earlier one throws; `HOOK_FAILED` then follows, with `operationCompleted`
  set after an `after` hook.

## Getting it through the CLI

In a project scaffolded with `@anbase/cli` (a `db` and a `backend`), the
`audit` module does all of the above: the table, the port, and the
append-only migration.

```sh
anbase add audit --answer audit.scopeColumn=account_id
# set AUDIT_CURSOR_KEY in .env: openssl rand -base64 32
cd packages/db && bun run db:migrate
```

With the `turborepo` module applied, `AUDIT_CURSOR_KEY` (or the
`audit.cursorKeyEnv` name) is declared on turbo's `test` task, so a CI job
that sets it reaches `turbo run test`; set it in CI's secrets as well as
`.env`.

- `packages/db/src/schemas/audit.ts` declares the table with
  `createAuditTable` from the `tableName`, `scopeColumn` and `schema` answers.
- `apps/backend/src/lib/audit.ts` exports `auditLog(executor?)` (the
  `AuditPort` on the project's database, or on the drizzle transaction you
  pass, with `metadataMaxBytes`, `redactKeys` and `maxPageSize` from the
  answers) and `auditedTransaction(work)`, which hands `work` the
  transaction and a `record(event)` that appends on it. `auditLog(tx)`
  appends and lists inside a transaction the project opened itself, so a
  service with its own unit of work (or a test that rolls back) uses the
  generated port rather than a copy of it. Projects generated before `audit`
  0.3.0 get it through `anbase upgrade audit --apply` (a merge of
  `audit.ts`). It also exports the closed sets `AUDIT_SURFACES` and
  `AUDIT_ACTOR_KINDS`, their types `AuditSurface` and `AuditActorKind`, and
  `AppAuditEvent`, the event type `record` takes.
- Two migrations through the project's drizzle-kit: the table, then triggers
  refusing `UPDATE`, `DELETE` and `TRUNCATE` for every role, unless the
  table's owner disables them (`ALTER TABLE ... DISABLE TRIGGER`) or a
  superuser sets `session_replication_role = replica`, and with the CLI's
  `db.appRole` answer, `INSERT` and `SELECT` only for the runtime role. See
  the owner gotcha in the `anbase-cli` skill's "Audit log" section.

| Answer | Kind | Default | Effect |
|---|---|---|---|
| `audit.setsFrom` | text `<module>#<surfaces export>,<actor kinds export>` | empty | `audit.ts` imports the project's own sets and re-exports them as `AUDIT_SURFACES` and `AUDIT_ACTOR_KINDS` instead of declaring its own; `surfaces` and `actorKinds` are then ignored |
| `audit.scopeRequired` | boolean | `false` | the schema file passes `scopeRequired: true` to `createAuditTable` (scope column `NOT NULL`), and `AppAuditEvent` requires `scopeId: string` |

Every other answer (`tableName`, `scopeColumn`, `schema`, `surfaces`,
`actorKinds`, `sessionActorKind`, `metadataMaxBytes`, `maxPageSize`,
`redactKeys`, `cursorKeyEnv`), what each change to it writes, and the gotchas
are in the `anbase-cli` skill's "Audit log" section.

### Reusing the project's own surfaces and actor kinds (`setsFrom`)

Use it when the project already defines its surfaces and actor kinds once (in
a shared constants package its schema, use cases and tools import), so the
audit log uses the same closed sets instead of a second copy that drifts.
Without it the module generates the sets from `surfaces` and `actorKinds`.

```ts
// packages/shared/src/host/constants.ts, in the project
export const HOST_SURFACES = ["web", "mcp", "telegram", "api", "job"] as const;
export const HOST_ACTOR_KINDS = ["user", "system", "mcp_client", "telegram", "job"] as const;
```

```sh
anbase add audit --answer 'audit.setsFrom=@acme/shared/host/constants#HOST_SURFACES,HOST_ACTOR_KINDS'
```

`apps/backend/src/lib/audit.ts` then holds:

```ts
import {
  HOST_ACTOR_KINDS as AUDIT_ACTOR_KINDS,
  HOST_SURFACES as AUDIT_SURFACES,
} from "@acme/shared/host/constants";

export { AUDIT_ACTOR_KINDS, AUDIT_SURFACES };
export type AuditSurface = (typeof AUDIT_SURFACES)[number];
export type AuditActorKind = (typeof AUDIT_ACTOR_KINDS)[number];
```

- `<module>` is one of: a package specifier (`@acme/shared`,
  `@acme/shared/host/constants`, `shared`), a relative path resolved from
  `apps/backend/src/lib/audit.ts` (`./constants`, `../../../../packages/shared/src/host`),
  or a `#imports` specifier (`#shared/constants`; no escaping needed, the last
  `#` splits). Each export is a JavaScript identifier, and the two must
  differ. Anything else fails before a file is written:
  `--answer audit.setsFrom takes empty (generate the sets) or <module>#<surfaces export>,<actor kinds export>, ... not "..."`.
- Both exports must be readonly string arrays (`as const`), so
  `(typeof X)[number]` is a union of the values. A `type` alone does not work.
- The backend must be able to import the module: add the shared package to
  `apps/backend`'s dependencies (`bun add '@acme/shared@workspace:*'` in
  `apps/backend`) if it is not there yet.
- `surfaces` and `actorKinds` are ignored while `setsFrom` is set (they stay
  recorded and apply again if `setsFrom` is emptied). `sessionActorKind` is
  still used, but the CLI cannot see the project's set, so the generated
  `sessionActor` checks it with TypeScript instead: it writes
  `kind: "user" satisfies AuditActorKind`, and a kind outside the set fails
  `tsc` with `Type '"robot"' does not satisfy the expected type ...`.

Existing project: `anbase upgrade audit --answer 'audit.setsFrom=<module>#<A>,<B>' --apply`
rewrites `audit.ts` (and `audit-actor.ts` when auth is applied) through the
upgrade's three-way merge; no migration. Delete any project code that still
imports a second copy of the sets.

### Turning scopeRequired on later

`anbase upgrade audit --answer audit.scopeRequired=true --apply` updates the
schema file and runs `db:generate`, which writes
`packages/db/drizzle/<n>_audit_scope_required.sql` holding
`ALTER TABLE ... ALTER COLUMN "<scope column>" SET NOT NULL;`. Postgres
refuses that statement while any existing row has a null scope, and the
append-only triggers refuse the `UPDATE` that would fill one, so check first:

1. Run the upgrade without `--apply`. It lists the migration it will generate
   and warns: `audit: bun run db:migrate fails if any row of audit_events has
   a null scope_id. Check with SELECT count(*) FROM audit_events WHERE
   scope_id IS NULL before migrating; ...`
2. Run that `SELECT` against every environment's database.
3. If every count is 0: `anbase upgrade audit --answer audit.scopeRequired=true --apply`,
   then `cd packages/db && bun run db:migrate`.
4. If rows are found, either keep `scopeRequired` off, or backfill them first
   in a custom migration run by the table's owner (the role that runs
   `db:migrate`), then do step 3:

   ```sh
   cd packages/db && bun run db:generate --custom --name=audit_scope_backfill
   ```

   ```sql
   ALTER TABLE "audit_events" DISABLE TRIGGER "audit_events_no_update_delete";
   --> statement-breakpoint
   UPDATE "audit_events" SET "scope_id" = '<scope>' WHERE "scope_id" IS NULL;
   --> statement-breakpoint
   ALTER TABLE "audit_events" ENABLE TRIGGER "audit_events_no_update_delete";
   ```

   This rewrites history on purpose; decide the scope per row, and record why.
5. If `--apply` already generated the `SET NOT NULL` migration and
   `db:migrate` then failed on null rows: remove that migration with
   `bunx drizzle-kit drop` in `packages/db` (pick
   the `audit_scope_required` entry; it deletes the file, its snapshot and
   its journal entry), run
   `anbase upgrade audit --answer audit.scopeRequired=false --apply`, backfill
   as in step 4, and start again from step 3.

Turning it off (`--answer audit.scopeRequired=false --apply`) generates
`<n>_audit_scope_optional.sql` with `DROP NOT NULL`, which always succeeds.
If the schema file was edited so it no longer matches the answer, `--apply`
generates nothing and warns: `audit: scopeRequired is true, but db:generate
found nothing to migrate: packages/db/src/schemas/audit.ts does not declare
it yet. ...`: set `scopeRequired` in its `createAuditTable` options and run
`bun run db:generate`.

`scopeRequired` needs `@anbase/audit` 0.2.0 or later. `anbase add audit`
installs it, and `anbase upgrade --apply` raises an older `@anbase/audit`
range in `packages/db` and `apps/backend` and installs it before it runs
`db:generate`, so the flip above needs no separate step. Only with
`--no-bump` run `bun add '@anbase/audit@^0.2.0'` in both workspaces yourself
first (`^0.1.0` does not reach 0.2.0, so `bun update` alone leaves it).

## Common mistakes

| Mistake | Fix |
|---|---|
| Calling `append` after the transaction commits, with the port's own `db` | Pass `{ executor: tx }` so a rolled-back change leaves no audit row, and a committed one always has one |
| Putting a request body or headers into `metadata` wholesale | Name the fields; redaction is a backstop for the known secret keys, not a filter for PII |
| Listing with a `scopeId` taken from the request without an authorisation check | The port scopes the query, it does not decide who may read the scope |
| Adding a foreign key from the audit table to users or accounts | Keep it keyless; deleting the referenced row must not delete or null out history |
| Expecting a retried `append` with the same `idempotencyKey` but different content to update the row | The first write wins; use a new key for a new event |
| Declaring the table by hand to rename a column | Pass `tableName`, `scopeColumn` or `schema` to `createAuditTable` |
| Editing the generated `AUDIT_SURFACES`/`AUDIT_ACTOR_KINDS` to match the project's own constants | Set `audit.setsFrom` so `audit.ts` imports them |
| Relying on `scopeRequired` alone to make TypeScript require a scope | The table type stays `string \| null`; narrow the event type (`AppAuditEvent` does) |
| Flipping `scopeRequired` on with unscoped rows in the table | `db:migrate` fails on `SET NOT NULL`; count and backfill first ("Turning scopeRequired on later") |
| Catching the 422 and retrying | An invalid event is a programming error; fix the call |

## Don't hand-roll this

Don't write a project's own audit table, insert helper, metadata scrubber or
paginated audit endpoint query - `@anbase/audit` already covers them, tested
against a real Postgres 17.
