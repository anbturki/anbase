---
name: anbase-query
description: Use `@anbase/query` to wrap `@tanstack/react-query` - useApiQuery/useApiMutation hook factories, an SSR-safe getQueryClient() singleton, a query-key factory, a server-side `Prefetched` component (`@anbase/query/server`) that prefetches in parallel and hydrates the browser hooks, and a ResponseUnwrapPort (eden-treaty/passthrough adapters) for unwrapping a backend response shape. Load when adding data-fetching to a React app, wiring an Eden Treaty client's `{data,error}` response into React Query, or building a QueryClientProvider, or prefetching queries in a Next.js Server Component - this package already solves unwrapping a `{data,error}` response.
---

# @anbase/query

A hexagonal `@tanstack/react-query` wrapper. The one piece worth knowing:
unwrapping a backend response into the shape React Query wants is a real
port (`ResponseUnwrapPort`), not hardcoded to one backend's response
envelope, so the `{data, error}` unwrap logic is written once and every hook
uses it.

See the `anbase` skill for how to install it and how to propose changes.

## Port and adapters

- Port: `ResponseUnwrapPort` (`src/response-unwrap-port.ts`) - one method,
  `unwrap<TData>(response: unknown): TData`. Generic on the *method*, not the
  interface, so one selected port instance is configured once by the app and
  reused across every call site, each with its own `TData`.
- `ApiError` (same file) - `{ message, status?, code? }`, thrown by adapters
  on a backend error, surfaced as the query/mutation's typed error.
- Adapters (`src/adapters/`):
  - `edenTreatyUnwrapAdapter()` - unwraps an Elysia Eden Treaty response
    (`{ data, error: { status, value } }` on failure, per Eden Treaty's own
    documented shape) - throws `ApiError` when `error` is set.
  - `passthroughUnwrapAdapter()` - for a fetch function that already resolves
    to the data directly, no wrapper envelope.
- Selection: `createResponseUnwrapPort(provider)` in
  `src/select-response-unwrap-port.ts` - `RESPONSE_UNWRAP_PROVIDERS` is
  `["eden-treaty", "passthrough"] as const`.

## Hooks and query client

- `createApiHooks(unwrapPort)` returns `{ useApiQuery, useApiMutation }`,
  both built from the one port passed in - the composition-root shortcut for
  the one-backend case, and structurally closes the mismatch the two
  separate factories otherwise allow (`createUseApiQuery(portA)` beside
  `createUseApiMutation(portB)` typechecks on its own and would only surface
  as mis-shaped responses at runtime). Reach for `createUseApiQuery`/
  `createUseApiMutation` directly only when an app genuinely talks to two
  backends with different response shapes and needs two different ports.
- `createUseApiQuery(unwrapPort)` returns a `useApiQuery` hook, pre-wired to
  that port - the app resolves its unwrap adapter once, not per call site.
- `createUseApiMutation(unwrapPort)` returns a `useApiMutation` hook with an
  `invalidateKeys?: readonly QueryKey[]` option that invalidates those keys
  on success. The query client is read via `useQueryClient()` **inside**
  the returned hook, per render, never accepted as a factory argument - a
  composition file that threads `getQueryClient()` in at module scope
  instead would capture whichever client existed when the module first
  evaluated, which is a throwaway per-request client if that happens to be
  a server render. Every later browser call would then invalidate an
  orphaned client nothing is subscribed to, not the real one the app's
  `QueryClientProvider` renders from. `useMutation` already requires a
  `QueryClientProvider` ancestor, so this adds no new constraint. No
  toast/notification library is baked in - wire `onSuccess`/`onError` at the
  call site for that.
- `getQueryClient()` - SSR-safe singleton: a fresh `QueryClient` per call on
  the server (`typeof window === "undefined"` - server requests must never
  share a cache across users), one lazily-created instance in the browser.
  Defaults: 30s `staleTime`, 1 retry.
- `createQueryKeyFactory(scope)` - returns `{ all, list(filters?), detail(id) }`
  hierarchical query keys for one `scope` string.

## Server prefetching: `@anbase/query/server`

TanStack Query's "Advanced Server Rendering" pattern, server half: a
Server Component makes a per-request client, prefetches queries, dehydrates
them into a `<HydrationBoundary>`, and the browser hooks under it start
with the data instead of a loading state. `Prefetched` does that in one
component. Use it in place of a hand-written page that awaits each fetch in
turn, lets one failed fetch throw (an error page instead of a client-side
retry), or spells its query keys differently from the browser hooks. Skip
it for a page whose data is all client-side, and for streaming partial
results per query (not supported: the component waits for every prefetch).

Import it only from server code (a Server Component, a route's `page.tsx`);
it is a separate entry so the root entry stays free of it.

```tsx
// app/projects/page.tsx (a Server Component)
import { cookies } from "next/headers";
import { createQueryKeyFactory, passthroughUnwrapAdapter } from "@anbase/query";
import { cookieForwardingFetcher, Prefetched } from "@anbase/query/server";
import { ProjectList } from "./project-list"; // "use client", calls useApiQuery({ queryKey: projectKeys.list(), ... })

const projectKeys = createQueryKeyFactory("projects");
const apiUrl = process.env.NEXT_PUBLIC_API_URL; // the API origin, as the generated client sets it

export default async function Page() {
  if (apiUrl === undefined) throw new Error("NEXT_PUBLIC_API_URL is not set");
  const fetcher = cookieForwardingFetcher({
    origin: apiUrl,
    readCookieHeader: async () => (await cookies()).toString(), // "a=1; b=2"
  });
  return (
    <Prefetched
      fetcher={fetcher}
      unwrap={passthroughUnwrapAdapter()}
      queries={[
        { queryKey: projectKeys.list(), path: "/api/projects" },
        { queryKey: ["me"], path: "/api/me" },
      ]}
    >
      <ProjectList />
    </Prefetched>
  );
}
```

What it does, in order:

1. Calls `createQueryClient()` (default `getQueryClient()`, which builds a
   fresh client per call on the server).
2. Starts every query at once and waits for all of them. Each runs
   `fetcher.fetch(path)` then `unwrap.unwrap(response)`. A query that
   rejects, or whose fetcher throws, never stops the others and never
   throws out of the component.
3. Renders `<HydrationBoundary state={dehydrate(client)}>{children}</HydrationBoundary>`.
   Only successful queries are dehydrated (TanStack's default), so a failed
   one is simply absent and the browser hook fetches it itself.

The browser hook finds the data only under the same query key: build both
sides from one `createQueryKeyFactory` (or one shared constant), never two
literals. The `QueryClientProvider` above the page must be the browser's
`getQueryClient()` (the `query` CLI module's `QueryProvider` is).

`Prefetched` props:

| Prop | Type | Default | Effect |
|---|---|---|---|
| `fetcher` | `ServerFetchPort` | required | fetches one path; `cookieForwardingFetcher` below, or your own (a service binding, an SDK) |
| `unwrap` | `ResponseUnwrapPort` | required | the same port the browser hooks use: `passthroughUnwrapAdapter()` for a fetcher that resolves to the body |
| `queries` | `readonly { queryKey, path, retry? }[]` | required | what to prefetch; `retry` overrides the prop below for one query |
| `children` | `ReactNode` | required | the client components that read the data |
| `retry` | TanStack `retry` (`boolean`, number, or function) | `false` (`PREFETCH_DEFAULTS.retry`) | retries of a failed prefetch on the server. Off by default, so a failing API does not hold the render through the client's retry delay (1s first, with `getQueryClient()`'s 1 retry); the browser hook retries anyway |
| `createQueryClient` | `() => QueryClient` | `getQueryClient` (`PREFETCH_DEFAULTS.createQueryClient`) | the per-request client; pass your own for other default options. Must return a new client per request on the server |
| `onPrefetchError` | `(error, spec) => void \| Promise<void>` | none | called once per failed query after all settle (awaited before `Prefetched` returns, so throwing - e.g. Next's `redirect()`/`notFound()` - works), e.g. to log `spec.path` and the error's `status` through your logger. Failures are otherwise silent |
| `dehydrateOptions` | TanStack `DehydrateOptions` | none | passed through to `dehydrate()`: `shouldDehydrateQuery`, `shouldRedactErrors`, `serializeData` |

`ServerFetchPort` is one method, `fetch(path: string): Promise<unknown>`,
resolving to what `unwrap` reads. Two `queries` entries with the same
`queryKey` throw (`fetchQuery` would dedupe them to one path and silently
drop the other).

### `cookieForwardingFetcher`

A `ServerFetchPort` that GETs `path` on `origin` with the incoming
request's `Cookie` header, so the API sees the signed-in user. It reads no
framework global: you pass `readCookieHeader`, so it has no dependency on
Next.js.

| Option | Type | Default | Effect |
|---|---|---|---|
| `origin` | string | required | the API origin, e.g. `https://example.com`; refused at construction (`SERVER_FETCH_INVALID_ORIGIN`) unless it is a bare `http`/`https` origin with no path, query, hash or embedded credentials |
| `readCookieHeader` | `() => string \| undefined` or a promise of one | required | the `Cookie` header to forward; empty or `undefined` sends none |
| `cache` | `RequestCache` | `"no-store"` (`COOKIE_FORWARDING_FETCHER_DEFAULTS.cache`) | the `fetch` cache mode; per-user data must not be cached |
| `timeoutMs` | number | unset: wait as long as `fetch` does | aborts the request after that long (`AbortSignal.timeout`); the query then fails and the browser fetches it |
| `fetch` | `typeof fetch` | the global `fetch` | the function that sends it, e.g. a Workers service-binding fetch - pass it bound (`env.API.fetch.bind(env.API)`), since it is called detached |
| `headers` | `HeadersInit` or a function (sync or async) returning one | none | extra request headers (a correlation id, a bearer token, an account id); the forwarded cookie header always wins over a `cookie` entry here |
| `parse` | `(response: Response) => Promise<unknown>` | `(response) => response.json()` | reads the response body; override for a non-JSON API or to handle an empty (204) body yourself |
| `cookieNames` | `readonly string[]` | unset: forwards the whole `Cookie` header | forwards only these cookies by name - set this when `origin` is a different registrable domain than the web app, so unrelated cookies never reach the API |

Behaviour: `accept: application/json` (unless `headers` sets its own),
method `GET`, `redirect: "manual"` (so a redirect never carries cookies to
another host). It throws `ApiError` (from `@anbase/query`) with a stable
`code` in `SERVER_FETCH_ERROR_CODES` - narrow with the exported
`isServerFetchErrorCode` guard:

| `code` | When |
|---|---|
| `SERVER_FETCH_CROSS_ORIGIN` | `path` resolves to another origin (`//host/x`, `https://other/x`, another scheme); nothing is sent |
| `SERVER_FETCH_STATUS` | the API answered anything but 2xx, a redirect included; `status` holds it |
| `SERVER_FETCH_INVALID_ORIGIN` | `origin` fails to parse as a URL, is not `http`/`https`, carries a path/query/hash, or embeds a username/password |
| `SERVER_FETCH_TIMEOUT` | the request was aborted by `timeoutMs` |
| `SERVER_FETCH_NETWORK` | `fetch` itself rejected (DNS, connection refused, and the like) |
| `SERVER_FETCH_INVALID_BODY` | `parse` (or the default `response.json()`) threw, e.g. an empty 204 body |

Adopting it in an existing project: `bun update @anbase/query` (the release
that adds `@anbase/query/server`), then replace the page's hand-written
`new QueryClient()` + awaited fetches + `HydrationBoundary` with
`<Prefetched>`. No env var, secret or migration; `origin` is whatever your
page already fetches the API on.

Gotchas:

- `cookies()` in a page makes it dynamic (rendered per request), which is
  what per-user data needs. A page with no per-request input would be
  prerendered at build time, where there are no cookies and possibly no
  API: keep `readCookieHeader` reading `cookies()`, or call `connection()`
  from `next/server` first.
- An Eden Treaty response (`{ data, error }`) comes from the Treaty client,
  not from `cookieForwardingFetcher`, which resolves to the raw JSON body:
  pair it with `passthroughUnwrapAdapter()`, or write a `ServerFetchPort`
  around your Treaty client and keep `edenTreatyUnwrapAdapter()`.
- A path with a query string keeps it (`/api/projects?page=2`); a relative
  path without a leading `/` resolves from the origin's root.
- Mutations, invalidation and choosing which routes prefetch stay in the
  app.

## Usage

Composition root, once per app - `getQueryClient()` sets up the
`QueryClientProvider` elsewhere in the tree, it does not feed into either
hook factory:

```ts
import { createApiHooks, createResponseUnwrapPort } from "@anbase/query";

const unwrapPort = createResponseUnwrapPort("eden-treaty"); // or "passthrough"
export const { useApiQuery, useApiMutation } = createApiHooks(unwrapPort);
```

Call sites:

```ts
import { createQueryKeyFactory } from "@anbase/query";

const userKeys = createQueryKeyFactory("users");

const { data } = useApiQuery({
  queryKey: userKeys.detail(id),
  queryFn: () => api.users({ id }).get(), // an Eden Treaty call - returns { data, error }
});

const { mutate } = useApiMutation({
  mutationFn: (input) => api.users.post(input),
  invalidateKeys: [userKeys.list()],
  onSuccess: () => toast.success("Saved"), // toast wiring stays app-level
});
```

## Common mistakes

| Mistake | Fix |
|---|---|
| Hand-writing `if (response.error) throw ...` at every call site | Resolve a `ResponseUnwrapPort` once via `createResponseUnwrapPort`, then `createUseApiQuery`/`createUseApiMutation` handle it for every call |
| Baking a toast/notification call into a shared mutation wrapper | Out of scope by design - `onSuccess`/`onError` are plain passthrough options, wire notifications at the call site |
| Sharing one `QueryClient` instance between server-rendered requests | `getQueryClient()` already branches on `typeof window` - always call it, never construct `new QueryClient()` directly in server code |
| A Server Component that `await`s each fetch in turn and throws on a failed one before rendering `HydrationBoundary` | `<Prefetched>` from `@anbase/query/server`: parallel, a failed query is left for the browser hook |
| Importing `@anbase/query/server` from a `"use client"` file | It is server-only: the browser side uses the hooks from `@anbase/query` under the same query keys |
| Writing ad hoc array literals as query keys (`["users", id]`) scattered across a codebase | Use `createQueryKeyFactory(scope)` so `list`/`detail` stay consistent and invalidation targets the right key shape |
| Capturing `getQueryClient()` at module scope to feed `createUseApiMutation` | `createUseApiMutation(unwrapPort)` reads the client via `useQueryClient()` itself, per render - a module-scope capture can freeze in a throwaway server-only client if that module's first evaluation happens during a server render, orphaning every later browser-side invalidation |
| Calling `createUseApiQuery`/`createUseApiMutation` separately with two different port instances for one backend | Use `createApiHooks(unwrapPort)` instead - one port builds both hooks, so there's nothing left to mismatch |

## Don't hand-roll this

Don't write a fresh Eden-Treaty-response-unwrapping `useQuery`/`useMutation`
wrapper per project - `@anbase/query` is the single, port-based version, with
`eden-treaty` and `passthrough` adapters.
