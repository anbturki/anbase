---
name: anbase-resource
description: Use `@anbase/resource` to serve CRUD for one drizzle table from an Elysia backend - a repository port with a drizzle Postgres adapter (scope filter, soft delete, keyset pages), a service with before/after hooks and overrides, Elysia routes behind `sessionGuard`, and create/update body schemas from `drizzle-zod`. Load when asked to "add a CRUD endpoint", "add a resource", "list/get/create/update/delete <thing>", "scope rows to the account", "paginate a list with a cursor", "soft delete", or before hand-writing a repository, service and routes for a table; `anbase generate resource` writes them. These factories should be imported, never hand-rolled in a product repo.
---

# @anbase/resource

CRUD for one drizzle table, as four small factories a project wires
together: a repository (the table), a service (the use cases, with hooks),
routes (Elysia, guarded by the session guard) and body schemas (Standard
Schema, from `drizzle-zod`). `anbase generate resource <name>` writes the
thin files that call them (see the `anbase-cli` skill's "Generating a
resource"); fixes reach every resource through a package update.

See the `anbase` skill for how to install it and how to propose changes.

Use it for a table a session reads and writes through the API: notes,
projects, tags. Write a route by hand for anything that is not one row in
one table (a report across tables, a bulk import, a state machine with
its own endpoints), calling the service or the repository from it.

## Entries

| Entry | Exports | Imports |
|---|---|---|
| `@anbase/resource` | `createResourceService`, `ResourceRepository` (port), `ResourceErrorPort` + `anbaseResourceErrors`, `ResourceConflictError`, `ResourceScopeMissingError` and `ResourceWriteLostError` (500s with the codes in `RESOURCE_ERROR_CODES`), `RESOURCE_EXTENSION_POINTS`, `StandardSchemaV1` (from `@standard-schema/spec`), `ResourceSchemas` | `@anbase/extend`, `@anbase/errors`, `@standard-schema/spec` (types only) |
| `@anbase/resource/constants` | `RESOURCE_OPERATIONS` (`list`, `get`, `create`, `update`, `delete`), `ROUTE_GUARDS` (`session`, `public`), `RESOURCE_PAGE_SIZE` (`{ default: 20, max: 100 }`), `RESOURCE_REPOSITORY_DEFAULTS` (`direction: "desc"`, that page size), `RESOURCE_HTTP_DEFAULTS` (`status`, `paths`, `listParams`, `guard`), `RESOURCE_ID_PARAM` (`id`) | nothing (the root re-exports them) |
| `@anbase/resource/drizzle` | `createDrizzleRepository`, `plainCursorCodec`, `DRIZZLE_RESOURCE_DEFAULTS` (the repository defaults) | `@anbase/db`, `drizzle-orm` |
| `@anbase/resource/elysia` | `createResourceRoutes`, `RESOURCE_ROUTES_DEFAULTS` (the HTTP defaults plus `guardName`, `scopeKey`, `idParams`) | `elysia`, `@anbase/elysia`, `@anbase/db` |
| `@anbase/resource/zod` | `createResourceSchemas`, `RESOURCE_SCHEMA_COERCE` | `drizzle-zod` |

Peers: `@anbase/errors` and `@anbase/extend` always; `drizzle-orm`
(`^0.45.2`), `elysia`, `@anbase/elysia`, `drizzle-zod` (`^0.8.3`) and `zod`
(`^4`) only for the entry that imports them.

## Usage

```ts
// packages/db/src/schemas/note.ts
import { primaryId, softDelete, timestamps } from "@anbase/db";
import { index, pgTable, text } from "drizzle-orm/pg-core";

export const notes = pgTable(
  "notes",
  {
    id: primaryId(),
    accountId: text("account_id").notNull(),
    title: text("title").notNull(),
    body: text("body"),
    ...timestamps,
    ...softDelete,
  },
  (table) => [index("notes_keyset_idx").on(table.accountId, table.createdAt, table.id)],
);
```

```ts
// apps/backend/src/features/note/*.ts
import { createResourceService } from "@anbase/resource";
import { createDrizzleRepository } from "@anbase/resource/drizzle";
import { createResourceRoutes } from "@anbase/resource/elysia";
import { createResourceSchemas } from "@anbase/resource/zod";
import { database, notes } from "@acme/db";
import { resourceSession } from "../session"; // a sessionGuard(...) plugin

export const noteSchemas = createResourceSchemas(notes, {
  managed: { id: true, accountId: true, createdAt: true, updatedAt: true, deletedAt: true },
});

export const noteRepository = createDrizzleRepository(() => database.db, notes, {
  name: "note",
  id: "id",
  scope: "accountId",
  sort: "createdAt",
  softDelete: "deletedAt",
  pageSize: { default: 20, max: 100 },
});

export const noteService = createResourceService(noteRepository, { name: "note" });

export const noteRoutes = createResourceRoutes({
  prefix: "/api/notes",
  service: noteService,
  schemas: noteSchemas,
  scoped: true,
  session: resourceSession,
});
```

Mount `noteRoutes` on the routes barrel (`.use(noteRoutes)`), with
`errorPlugin` from `@anbase/elysia` on the app so refusals answer with the
anbase error body.

| Request | Answer |
|---|---|
| `GET /api/notes?limit=&cursor=` | 200 `{ object: "list", data, hasMore, nextCursor }` (`@anbase/db`'s list envelope), newest first |
| `GET /api/notes/:id` | 200 the row |
| `POST /api/notes` | 201 the row |
| `PATCH /api/notes/:id` | 200 the row; only the fields sent change |
| `DELETE /api/notes/:id` | 204, no body |
| no session | 401 `unauthenticated` (the session guard) |
| a scoped route, session with no scope | 403 `scope_required` |
| a missing row, or one in another scope | 404 `note_not_found` (never 403, so an id never reveals a row exists elsewhere) |
| a create or update that breaks a unique index | 409 `note_conflict` |
| a body the schema refuses, an id that is not a UUID, a `limit` that is not a number | 422 with `issues` |

Checked end to end: a project made with `anbase init --preset api`, two
resources generated (one scoped and soft-deleted, one shared with public
reads), `db:generate` + `db:migrate`, and the generated route and service
tests run against Postgres (18 pass).

## The repository: `createDrizzleRepository(executor, table, options)`

| Option | Type | Default | Effect |
|---|---|---|---|
| `name` | string | required | the singular, for error messages |
| `id` | column key | required | the primary key: `uuid`, `text`, `varchar`, `smallint`, `integer`, `bigint` or a `serial` kind |
| `scope` | column key | none | every query adds `scope = <session scope>`; `create` sets it from the session, never from the body; a call with `scopeId: null` throws `ResourceScopeMissingError` before any query |
| `sort` | column key | none | lists order by `(sort, id)`; without it, by `id` alone. Any id type, `timestamp` (either mode), `real` or `doublePrecision` |
| `softDelete` | column key (nullable timestamp) | none | `delete` sets it; a row with it set is never listed or read again |
| `direction` | `asc` \| `desc` | `desc` | list order |
| `pageSize` | `{ default, max }` | `RESOURCE_PAGE_SIZE` (`20`, `100`) | a request's `limit` is clamped to `max`; a missing or invalid one (below 1, not whole) gets `default` |
| `cursorCodec` | `KeysetCursorCodec` | `plainCursorCodec` | how `nextCursor` is encoded; `createKeysetCursorCodec(key)` from `@anbase/db` for an encrypted one |
| `isConflict` | `(error) => boolean` | `isUniqueViolation` from `@anbase/db` | which write failures become `ResourceConflictError` (409); add a check or foreign-key SQLSTATE through `hasSqlState` |
| `now` | `() => Date` | `new Date()` | the clock a soft delete stamps |

`executor` is a function returning a drizzle Postgres database or
transaction (`() => database.db`), so nothing connects at import time and a
Worker request's own client is used. Columns are named by the table's
property keys, checked when the repository is built
(`ResourceConfigError: note: the id column "x" is not a column of the
table.`). Create and update write only the table's own columns minus `id`,
`scope` and `softDelete`, whatever the input holds. A write Postgres
refuses as a unique violation (SQLSTATE 23505, through `@anbase/db`'s
`isUniqueViolation`) throws `ResourceConflictError`, which the service turns
into `errors.conflict`.

A request that reaches a scoped repository with no scope (a route mounted
without `{ scope: true }`) throws `ResourceScopeMissingError`, a 500 with
the code `resource_scope_missing` in the log; an insert that returns no row
throws `ResourceWriteLostError` (`resource_write_lost`).

The default cursor is base64url JSON of the last row's sort value and id:
values the caller already received, and the next page is still filtered by
the scope, so a forged cursor reaches nothing more. An unreadable cursor,
or one holding a value its column cannot hold, starts from the first page
instead of failing the query: a date-mode timestamp that is not the exact
ISO instant it encodes (`12`, `0`), a string-mode one with a field out of
range, an id that is not a UUID for a uuid column, a whole number outside
`smallint`, `integer` or `bigint` range for that column, and a `real` or
`double precision` value that overflows or rounds to zero (`NaN` and
`Infinity` are values those columns hold, so they page). Any other id or
sort column type (`numeric`, `date`, `boolean`, `jsonb`, ...) is refused
with `ResourceConfigError` when the repository is built, before any query:
a cursor over it could not be checked.

An unscoped resource is shared: every caller a route admits (any
signed-in caller on a `session` route, anyone on a `public` one) can read,
change and delete every row it serves. Give it a `scope`, or refuse in a
`beforeUpdate`/`beforeDelete` hook, when rows belong to someone. Text and
`jsonb` columns have no length limit in the generated schemas; add one
with `.extend()` (`title: z.string().max(200)`) where it matters.

Any object with `list`, `get`, `create`, `update` and `delete` taking a
`ResourceScope` (`{ scopeId: string | null }`) is a `ResourceRepository`:
another store is an adapter, not a fork.

## The service: `createResourceService(repository, options, extensions?)`

| Option | Type | Default | Effect |
|---|---|---|---|
| `name` | snake_case string | required | names the not-found code `<name>_not_found`; `ResourceConfigError` otherwise |
| `errors` | `ResourceErrorPort` (`notFound(resource): Error`, `conflict(resource): Error`) | `anbaseResourceErrors` (`NotFoundError` 404 `<name>_not_found`, `ConflictError` 409 `<name>_conflict`) | what a missing row, and a write the repository refuses with `ResourceConflictError`, throw |

Each method takes the scope first: `list(scope, { cursor, limit })`,
`get(scope, id)`, `create(scope, input)`, `update(scope, id, input)`,
`delete(scope, id)`. `get`, `update` and `delete` throw `errors.notFound`
for a row outside the scope.

## The routes: `createResourceRoutes(options)`

| Option | Type | Default | Effect |
|---|---|---|---|
| `prefix` | string | required | where the collection is mounted |
| `service`, `schemas` | the two above | required | `schemas.create` and `schemas.update` validate the bodies |
| `scoped` | boolean | required | true: every guarded route asks the guard for `{ scope: true }` and the handler passes the guard's scope |
| `operations` | `ResourceOperation[]` | all five | only these routes are served |
| `guards` | `Partial<Record<ResourceOperation, "session" \| "public">>` | `session` for each | `public` serves the route without the guard |
| `session` | the `sessionGuard(...)` plugin | none | required when a served operation is `session` |
| `guardName` | string | `session` | the guard's route option: a `namedSessionGuard(name, ...)`'s name |
| `scopeKey` | string | `scopeId` | where that guard puts the scope (its `contextKeys.scopeId`) |
| `idParams` | an Elysia or Standard Schema of `{ id }` | `t.Object({ id: t.String({ format: "uuid" }) })` | validates and coerces the item id: `t.Object({ id: t.Numeric() })` for an integer key, a pattern for a slug, with the repository and service typed to the same `Id` |
| `status` | `{ created, deleted }` | `{ created: 201, deleted: 204 }` | what a create and a delete answer with |
| `paths` | `{ collection, item }` | `{ collection: "", item: "/:id" }` | the routes under `prefix`; `item` must hold `:id` |
| `listParams` | `{ cursor, limit }` | `{ cursor: "cursor", limit: "limit" }` | the query parameter names a list reads |
| `listResponse` | `(page) => unknown` | `toListEnvelope` from `@anbase/db` | what a list answers with |

Refused at startup with `ResourceConfigError`: a `public` operation on a
scoped resource (its rows are filtered by the session's scope); a
`session` operation with no `session` plugin; a `session` plugin that
registers no route option named `guardName` (Elysia ignores an option no
macro claims, so the routes would be public: `namedSessionGuard("apiKey",
...)` needs `guardName: "apiKey"`); and an item path without `:id`.

## The schemas: `createResourceSchemas(table, { managed })`

`managed` names the columns no body may set (`{ id: true, accountId: true,
createdAt: true, updatedAt: true, deletedAt: true }`). The result holds
`create` (drizzle-zod's insert schema minus those) and `update` (its update
schema minus those, every field optional). Both are zod objects, so unknown
keys are stripped and a project can `.extend()` or `.refine()` them; dates
are coerced from ISO strings. Any Standard Schema validator works in their
place (`ResourceSchemas<Create, Update>`).

## Extension points

Change what the service does without forking the package. Reach for the
lowest rung that works (the contract is in the `anbase-extend` skill):

| Need | Rung | Use |
|---|---|---|
| Another store | adapter | any `ResourceRepository` |
| Another error class | adapter | `errors: ResourceErrorPort` |
| Another validator | adapter | any Standard Schema in `schemas` |
| Another cursor encoding | adapter | `cursorCodec: KeysetCursorCodec` |
| Other ids, statuses, paths, list shape | option | `idParams`, `status`, `paths`, `listParams`, `listResponse` |
| Normalise input, check a rule, log, audit | hook | `before<Op>`, `after<Op>`, `onError` |
| Replace or wrap a call | override | `list`, `get`, `create`, `update`, `delete`, each gets `next` |
| Ship a reusable bundle of the above | plugin | `plugins: [...]` |
| Anything else | eject | the `anbase-eject` skill |

`createResourceService(repository, options, extensions)` takes them as its
third argument (default `{}`: no hooks, overrides or plugins).

```ts
export const noteService = createResourceService(noteRepository, { name: "note" }, {
  hooks: {
    beforeCreate: (call) => ({ ...call, input: { ...call.input, title: call.input.title.trim() } }),
    afterCreate: (row, event) => logger.info({ resource: event.resource, id: row.id }, "created"),
  },
  overrides: {
    delete: async (call, next) => {
      await archive(call.scope, call.id);
      return next(call);
    },
  },
});
```

| Point | Kind | Input | Default | Effect |
|---|---|---|---|---|
| `beforeList`, `afterList` | hook | `{ scope, query }` | none | before: replace the input or throw to refuse; after: observe the page |
| `beforeGet`, `afterGet` | hook | `{ scope, id }` | none | as above; after sees the row |
| `beforeCreate`, `afterCreate` | hook | `{ scope, input }` | none | as above |
| `beforeUpdate`, `afterUpdate` | hook | `{ scope, id, input }` | none | as above |
| `beforeDelete`, `afterDelete` | hook | `{ scope, id }` | none | as above |
| `onError` | hook | `(error, { op, phase, input, resource })` | none | sees every failure, a 404 included; the error is rethrown after it |
| `list`, `get`, `create`, `update`, `delete` | override | the operation's input, and `next` | the repository call | replaces the call; `next(input)` runs the default |

Hooks get `{ resource }` as their context; the scope travels in the input.
A hook point the service does not have is refused when it is built
(`UNKNOWN_EXTENSION_POINT`). Plugins (`ResourcePlugin`: `id`, optional
`requires`, `hooks`, `overrides`) run in list order before the caller's own.

## Common mistakes

| Mistake | Fix |
|---|---|
| A `scope` column filled from the request body | The repository sets it from the session's scope; leave it out of the body (`managed`) |
| A scoped resource with a `public` route | Refused at startup: an unscoped resource, or keep the route `session` |
| A filter by `id` alone in a hand-written route | Call the service or repository with the scope; they filter by id and scope |
| Answering 403 for another scope's row | The service answers 404, so ids never reveal rows elsewhere |
| `t.Numeric({ minimum })` on a query in your own routes | Elysia reports that bound as a "property" validation, which `errorPlugin` answers with 500; clamp in code |
| Mounting the routes without `errorPlugin` | Refusals then answer with Elysia's own body instead of the anbase error |
| Expecting the `guardName` check to survive any Elysia upgrade | It reads Elysia's internal `extender.macro`; if that moves, every `session` route is refused at startup (fails closed), never served public |

## Don't hand-roll this

A repository, service and routes for a table are the same code in every
project: generate them (`anbase generate resource`) or wire these
factories, and change behaviour through options, hooks, overrides or an
adapter.
