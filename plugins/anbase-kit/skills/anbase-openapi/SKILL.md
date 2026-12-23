---
name: anbase-openapi
description: Use when a project's Elysia backend should describe its own API in a machine-readable OpenAPI 3.1 document - for coding agents, API clients in other languages, Scalar or Swagger UI, or an SDK generator - generated from the routes' own TypeBox and zod schemas rather than written by hand. Trigger phrases - "openapi", "swagger", "scalar", "API reference page", "API docs for the backend", "describe the API to agents", "openapi.json", "anbase add openapi". The `openapi` module of @anbase/cli wires @elysia/openapi into the backend; it should be added with `anbase add openapi` and changed through its answers, never hand-wired or re-typed in a project.
---

# openapi (an `anbase` CLI module)

`anbase add openapi` serves an OpenAPI 3.1 document of the backend's own
routes, generated at request time by Elysia's official OpenAPI plugin
(`@elysia/openapi`) from each route's `params`, `query`, `body`, `headers` and
`response` schemas, TypeBox (`t`) and zod alike. Next to it the plugin serves a
reference page (Scalar by default). Both are served only where
`OPENAPI_ENABLED=true` (which `.env.example` sets for local runs) or under a
test runner, so a deploy that sets neither serves nothing, unless you turn
them on everywhere.

See the `anbase` skill for how to install anbase and how to propose changes.

## When to use it, and when not

| Use it when | Use something else when |
|---|---|
| An agent, a non-TypeScript client or an SDK generator needs the API's contract | The only client is the project's own Next.js app: the `eden` module types it from `App` with no document at all |
| You want a browsable reference page during development | You need better-auth's own endpoints described: add better-auth's `openAPI()` plugin in the auth extension file (its catch-all is left out of this document, below) |

The AGENTS.md block the `anbase` module keeps (see the `anbase-cli` skill,
"Agent files") lists the document's URL once this module is applied, so an
agent opening the project finds it without being told.

## Adding it

Needs `backend` (and `base`, `shared`):

```sh
anbase add openapi --dry-run      # files, the bun add, the answers it records
anbase add openapi --yes
cp .env.example .env              # once: holds OPENAPI_ENABLED=true for local runs
cd apps/backend && bun run dev    # then GET http://localhost:<api port>/openapi/json
```

What lands on disk:

| File | Owner | Content |
|---|---|---|
| `apps/backend/src/lib/openapi.ts` | anbase, rewritten while unedited when an answer changes | `openapiRoutes = openapi({ enabled, path, specPath, provider, documentation: { info }, exclude, mapJsonSchema: { zod: z.toJSONSchema }, ...options })` |
| `apps/backend/src/lib/openapi-app.ts` | the project, seeded once (`extensionFile`) | `appOpenapi`, more `@elysia/openapi` options, spread last |
| `apps/backend/src/routes/index.ts` | the routes barrel | gains `.use(openapiRoutes)` first in the chain |
| `apps/backend/package.json` | - | `@elysia/openapi` (`^1.4.16`) and `zod` |
| `.env.example` | anbase's key | `OPENAPI_ENABLED=true` (`enableEnv`), not written with `production=true`; a renamed or no longer used key is commented out |

The generated file with the default answers, in a project with the `auth`
module:

```ts
import { openapi } from "@elysia/openapi";
import { z } from "zod";
import { appOpenapi } from "./openapi-app";

const EXCLUDED_PATHS: string[] = ["/api/auth/*"];

const { documentation, exclude, ...options } = appOpenapi;

// Served only where OPENAPI_ENABLED is "true" or under a test runner, so a deploy
// that sets neither serves nothing.
// zod route schemas need mapJsonSchema; TypeBox (t) schemas are read as they are.
export const openapiRoutes = openapi({
  enabled: process.env.OPENAPI_ENABLED === "true" || process.env.NODE_ENV === "test",
  path: "/openapi",
  specPath: "/openapi/json",
  provider: "scalar",
  documentation: {
    ...documentation,
    info: {
      title: "acme",
      version: "1.0.0",
      description: "",
      ...documentation?.info,
    },
  },
  exclude: { ...exclude, paths: [...EXCLUDED_PATHS, ...[exclude?.paths ?? []].flat()] },
  mapJsonSchema: { zod: z.toJSONSchema },
  ...options,
});
```

Where the document is served:

| Where | `OPENAPI_ENABLED` | `NODE_ENV` | Served |
|---|---|---|---|
| `bun run dev` with the root `.env` copied from `.env.example` | `true` | unset | yes |
| `bun test` | any | `test` (bun test sets it) | yes |
| a deploy that sets neither (a container, a Worker, a PaaS) | unset | unset, `development` or `production` | no, 404 |
| a deploy that sets `OPENAPI_ENABLED=true` | `true` | any | yes |
| `production=true` | any | any | yes |

The gate does not read the shared config's `NODE_ENV`, which defaults to
`development` when unset: a deploy that never sets it would otherwise serve
the document.

## Describing a route

The plugin reads what the route already validates; `detail` adds the rest
(an OpenAPI Operation Object, plus `hide: true` to leave a route out):

```ts
// apps/backend/src/routes/app.ts
import { Elysia, t } from "elysia";
import { z } from "zod";

export const appRoutes = new Elysia({ name: "appRoutes" })
  .get("/items/:id", ({ params }) => ({ id: params.id }), {
    params: t.Object({ id: t.String() }),
    response: t.Object({ id: t.String() }),
    detail: { summary: "Get one item", tags: ["items"] },
  })
  .post("/notes", ({ body }) => body, {
    body: z.object({ text: z.string().min(1) }),
    response: z.object({ text: z.string() }),
  });
```

`GET /openapi/json` then lists `/items/{id}` with its path parameter and
response schema, and `/notes` with its zod request body as JSON Schema
2020-12 (`$schema`, `minLength`, `required`).

## Answers

| Answer | Type | Default | Effect |
|---|---|---|---|
| `openapi.path` | lowercase path | `/openapi` | the reference page; not under `/api/auth`, `/api/webhooks`, `/auth` or `auth.publishedPrefix` |
| `openapi.specPath` | lowercase path, or empty | empty: `<path>/json` | the JSON document; must differ from `path` |
| `openapi.ui` | `scalar`, `swagger-ui`, `none` | `scalar` | the page next to the document (`provider`); `none` serves the document alone |
| `openapi.title` | letters, digits, spaces and `. , : ; ( ) _ / + -`, at most 120 | empty: the app name | `info.title` |
| `openapi.version` | letters, digits, `. + -`, at most 40 | `1.0.0` | `info.version`, the version of the API |
| `openapi.description` | as `title`, at most 300 | empty | `info.description` |
| `openapi.production` | boolean | `false` | `true`: `enabled: true`, served in every environment, and no `.env.example` key. `false`: the gate above |
| `openapi.enableEnv` | an environment variable name (uppercase letters, digits, underscores) | `OPENAPI_ENABLED` | the variable whose value `true` serves the document |
| `openapi.excludeAuthCatchAll` | boolean | `true` | while the `auth` module is applied, leave `/api/auth/*` out; adding or removing `auth` later rewrites an unedited `openapi.ts` to match. Without `auth` nothing is left out for it |
| `openapi.excludePaths` | comma-separated route paths as Elysia declares them (`/items/:id`), or empty | empty | routes left out, after the auth catch-all |
| `openapi.extensionFile` | lowercase file name, or empty | `openapi-app` | the seeded options file in `apps/backend/src/lib`; empty: none, and `openapi.ts` spreads nothing |
| `openapi.extensionExport` | camelCase identifier | `appOpenapi` | the object that file exports |

```sh
anbase add openapi --answer openapi.ui=none --answer openapi.title='Billing API' --yes
```

## Your own options

`openapi-app.ts` is yours: whatever it sets is spread into `openapi()` last,
so it wins over the generated options. `documentation` merges instead: its
`info` keys win one by one and the rest (`servers`, `tags`, `components`)
pass through.

```ts
// apps/backend/src/lib/openapi-app.ts
import type { ElysiaOpenAPIConfig } from "@elysia/openapi";

export const appOpenapi: Partial<ElysiaOpenAPIConfig<boolean, string>> = {
  documentation: {
    servers: [{ url: "https://api.example.com" }],
    components: {
      securitySchemes: { bearer: { type: "http", scheme: "bearer" } },
    },
  },
  scalar: { version: "1.40.0" },
};
```

A route then names its scheme in `detail: { security: [{ bearer: [] }] }`.
`exclude` merges too: its `paths` (a string, a RegExp or a list) join the
generated ones, so `/api/auth/*` and `excludePaths` stay left out, and its
other keys (`methods`, `tags`, `staticFile`) pass through. `enabled` set
there replaces the gate.

## Changing it later

- Create-once project (every project `anbase init` makes):
  `anbase add openapi --force --answer openapi.<key>=<value> --yes`
  rewrites `openapi.ts` while it is still as generated; an edited one is
  kept with an `EDIT_KEPT` warning, and you change it by hand.
- Managed project: `anbase upgrade openapi --answer openapi.<key>=<value> --apply`.
- Renaming `extensionFile` seeds the new file and keeps the old one
  (`REMOVED_FILE_KEPT`): move its options, then delete it.
- `anbase remove openapi` deletes the unedited `openapi.ts`, takes the mount
  out of the routes barrel and uninstalls `@elysia/openapi` once nothing
  imports it; the seeded `openapi-app.ts` imports its type, so delete that
  file too (or remove with `--seeded delete`).

## Gotchas

- **The page loads a script from a CDN.** Scalar comes from
  `cdn.jsdelivr.net` at `latest` and Swagger UI from `unpkg.com`, as the
  plugin builds them. Pin it (`scalar: { version }`, or `cdn` for a bundle
  you host) in `openapi-app.ts`, or use `ui=none` and read the JSON. With
  `production=true`, serve the page only where that is acceptable.
- **zod needs `mapJsonSchema`, which the generated file sets.** A route whose
  zod schema `z.toJSONSchema` cannot express (a transform, `z.void()`, some
  unions) is listed without that schema rather than failing. Check
  `GET /openapi/json` after adding such a route.
- **A route with no schema is listed with no parameters or body**: the
  plugin only knows what the route validates. Add `params`/`body`/`response`
  schemas to the routes agents should call.
- **better-auth's `/api/auth/*` is left out while `auth` is applied**: it is
  one catch-all handler with no schema, which would list eight methods named
  `allApiAuth*`. `excludeAuthCatchAll=false` lists it.
- **A deploy serves nothing until it sets `OPENAPI_ENABLED=true`** (in the
  Worker's `vars`, the container's environment). The root `.env` is for
  local runs; setting `NODE_ENV=development` in a deploy does not turn it
  on.
- **The document lists the backend's own paths.** On a deploy that routes
  only `/api/*` to the backend, set `openapi.path=/api/openapi` so the page
  is reachable.
- **A response type the route does not declare is not in the document.**
  The plugin's `fromTypes()` can read them from TypeScript, but needs a
  `.d.ts` in production and `projectRoot` in a monorepo; it is not wired.

## Don't hand-roll this

Never write an OpenAPI document by hand or wire `@elysia/openapi` yourself
in a project that anbase generated: `anbase add openapi` writes it from the
routes' own schemas, so the document cannot drift from the code, and its
answers cover the options.
