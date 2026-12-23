---
name: anbase-sent-links
description: Use `@anbase/sent-links` for any link that leaves the product (a magic-link or verification email, an OAuth/SSO redirect URI, an invitation, an SMS or webhook link) so it carries a path published on the web origin instead of an internal mount such as `/api/auth/...` - `createSentLinks(table)` for typed `publishedUrl`/`pageUrl`/`internalUrlFor`/`publishedLocation` with open-redirect guards, and `createSentLinkForwarder` for the route handler that serves those paths through a `@anbase/reverse-proxy` port (Next.js route, Cloudflare Worker, service binding), relaying status and every Set-Cookie. Trigger phrases - "the email link shows /api", "publish the magic link on the web origin", "OAuth callback without /api", "forward a published path to better-auth", "SENT_LINKS". Should be imported, never hand-rolled or hand-copied from generated code in a project.
---

# @anbase/sent-links

A table of paths sent out of the product, each mapped to the internal endpoint
it stands for, plus the forwarder that serves them. The table is the
project's own data; the package ships the mapping, its checks and the relay.
Runtime-neutral: no `node:` imports, so it runs in Next.js (Node or Edge),
Bun and Cloudflare Workers.

See the `anbase` skill for how to install it and how to propose changes.

## When to use it

- A link a person receives (email, SMS, QR, push) or an OAuth redirect URI
  would otherwise show a framework mount (`/api/auth/magic-link/verify`,
  `/api/auth/callback/google`). Publish a path on the origin the recipient
  knows (`/auth/sign-in-link`) and forward it.
- The `auth` CLI module already generates all of this when
  `client.sameOriginApiProxy=true` (see `anbase-cli`, "Published auth
  links"). Use this skill directly when the project was not scaffolded by the
  CLI, or to add your own sent links to the generated table.
- Not for a same-origin API proxy in general: that is `@anbase/reverse-proxy`
  (or Next.js `rewrites()`) on its own. This package adds the published-path
  table on top of it.

## What it exports

| Export | What it does |
|---|---|
| `createSentLinks(table)` | Checks the table, then returns `{ table, publishedUrl, pageUrl, internalUrlFor, targetFor, publishedLocation }`, typed by the table's keys. Throws at creation on a bad table (below) |
| `targetFor(requestUrl, apiOrigin)` | `internalUrlFor` plus the entry's forward mode: `{ internalUrl, forward }`, or `null` |
| `SENT_LINK_FORWARD`, `SENT_LINK_FORWARDS`, `SentLinkForward`, `isSentLinkForward` | `{ asRequested: "as-requested", formAsQuery: "form-as-query" }` and the list of its values (see "Links a page must confirm") |
| `publishedUrl(key, internalUrl, origin)` | The published form of an internal URL on `origin`, query kept, each `:param` carried across. Only forwarded keys type-check. Throws `No published path for sent link "<key>".`, `<path> is not sent link "<key>" (<internal>).` or `Sent link "<key>" is a page; use pageUrl.` |
| `pageUrl(key, origin)` | The URL of a page entry (`internal: null`). Only page keys type-check. Throws `Sent link "<key>" is forwarded, not a page.` |
| `internalUrlFor(requestUrl, apiOrigin)` | The internal URL a published request forwards to, on `apiOrigin`; `null` when nothing is published there (pages included) |
| `publishedLocation(location, apiOrigins, webOrigin, base?)` | A redirect the api answered, as an absolute URL on `webOrigin`: a relative one, or one on `webOrigin` or any of `apiOrigins`, moves there with internal paths mapped to published ones; any other origin passes through. A relative one resolves against `base` (default `webOrigin`; the forwarder passes the internal URL the api answered, as HTTP specifies) |
| `createSentLinkForwarder(links, options)` | A `(request: Request) => Promise<Response>` route handler (below) |
| `SENT_LINK_LOCATION_MODE`, `SENT_LINK_LOCATION_MODES`, `SentLinkLocationMode`, `isSentLinkLocationMode` | `{ rewriteToWeb: "rewrite-to-web", passThrough: "pass-through" }` and the list of its values |
| `DEFAULT_SENT_LINK_FORWARDER_OPTIONS`, `DEFAULT_FORWARDED_METHODS`, `DEFAULT_PROBE_METHODS` | The forwarder's defaults |
| `UNMAPPED_REDIRECT`, `UNMAPPED_REDIRECTS`, `UnmappedRedirect`, `isUnmappedRedirect` | `{ keep: "keep", unmatched: "unmatched", refuse: "refuse" }`: what an api redirect to an unpublished internal path becomes (see "Redirects to unpublished internal paths") |
| `defaultInternalPathMatcher(table)`, `InternalPathMatcher` | The default rule for which api paths are internal: those under the mount every internal path in the table shares (`/api/auth`) |
| `CORS_ANY_ORIGIN`, `CORS_HEADER`, `DEFAULT_SENT_LINK_CORS`, `SentLinkCorsOptions`, `CorsOriginMatcher` | Cross-origin access for entries a browser app calls with `fetch()` (see "Cross-origin calls") |
| `NotAllowedHandler`, `RefusedRedirectHandler`, `RefusedFormHandler` | The `onNotAllowed`, `onRefusedRedirect` and `onRefusedForm` hook types |
| `FORM_REFUSAL`, `FORM_REFUSALS`, `FORM_REFUSAL_STATUS`, `FormRefusal` | `{ crossSite: "cross-site", unsupportedType: "unsupported-type", tooLarge: "too-large" }` and the default status of each (`403`, `415`, `413`) |
| `SentLinkConfigError`, `SENT_LINK_CONFIG_ERROR_CODE`, `SENT_LINK_CONFIG_ERROR_CODES`, `SentLinkConfigErrorCode` | What a bad `cors` or `unmappedRedirects` setting throws at creation; branch on `code` (`CORS_UNKNOWN_LINK`, `CORS_PAGE_LINK`, `CORS_ANY_ORIGIN_NOT_ALONE`, `CORS_INVALID_ORIGIN`, `CORS_INVALID_HEADER`, `CORS_INVALID_MAX_AGE`, `INVALID_UNMAPPED_REDIRECTS`) |
| `validateSentLinkTable(table)` | The check `createSentLinks` runs, for a table built at runtime |
| `SentLink`, `SentLinkTable`, `SentLinks`, `ForwardedKey`, `PageKey`, `SentLinkForwarderOptions` | Types |

`DEFAULT_FORWARDED_METHODS` and `DEFAULT_PROBE_METHODS` are also importable
alone from `@anbase/sent-links/forwarded-methods`, which loads nothing else
(not even `@anbase/reverse-proxy`, still a real dependency of the root
entry). Use the subpath when code only needs to name the forwarder's default
methods and never builds a forwarder itself - a generated route, a config or
answer schema. The subpath resolves through `exports` with TypeScript's
`bundler`, `node16` and `nodenext` resolution; under the legacy `node10`
resolution (`"moduleResolution": "node"`) TypeScript ignores `exports` and
reports `TS2307` for it, so import from the root entry there instead.

A table entry:

| Field | Type | Meaning |
|---|---|---|
| `published` | `string`, starts with `/` | The path the recipient sees. Permanent once sent |
| `internal` | `string` starting with `/`, or `null` | The endpoint it forwards to; `null` for a page the web app renders itself (never forwarded) |
| `query` | `string`, optional | The query parameter a page reads its id from; data for your own code, the package does not read it |
| `forward` | `SentLinkForward`, optional | How a forwarded entry reaches `internal`: `as-requested` (default) or `form-as-query`. Refused on a page entry, and any other value is refused |

`createSentLinks` refuses, naming the key:

- a path not starting with `/`;
- two entries whose published paths some request could match both (same
  segment count, and every segment equal or a `:param` on either side):
  `/auth/error` and `/auth/:step`, or `/cb/:provider/x` and `/cb/google/:y`;
- a forwarded entry whose two sides name different `:param` segments
  (`/cb/:provider` with `/api/cb/google`);
- a path naming one `:param` twice (`/o/:id/i/:id`).

## Usage

The table, in a module both the sender and the web app import:

```ts
// sent-links.ts
import { createSentLinks } from "@anbase/sent-links";

// A published path is permanent once sent: add an entry, never edit one.
export const SENT_LINKS = {
  magicLinkVerify: {
    published: "/auth/sign-in-link",
    internal: "/api/auth/magic-link/verify",
  },
  oauthCallback: {
    published: "/auth/callback/:provider",
    internal: "/api/auth/callback/:provider",
  },
  errorPage: { published: "/auth/error", internal: null },
} as const;

export const { publishedUrl, pageUrl } = createSentLinks(SENT_LINKS);
```

Sending (better-auth's `sendMagicLink` hands you the internal URL):

```ts
const link = publishedUrl("magicLinkVerify", url, env.WEB_APP_URL);
// <web origin>/auth/sign-in-link?token=...&callbackURL=...
const redirectURI = publishedUrl("oauthCallback", "/api/auth/callback/google", env.WEB_APP_URL);
// <web origin>/auth/callback/google
const errorURL = pageUrl("errorPage", env.WEB_APP_URL);
```

Serving, in Next.js (one catch-all under the published prefix):

```ts
// lib/sent-link-proxy.ts
import { createFetchReverseProxy } from "@anbase/reverse-proxy";
// On Node, use createNodeHttpReverseProxy from "@anbase/reverse-proxy/node"
// instead: Node's fetch sends every request as sec-fetch-mode: cors.
import { createSentLinkForwarder, createSentLinks } from "@anbase/sent-links";
import { SENT_LINKS } from "./sent-links";

const apiOrigin = process.env.NEXT_PUBLIC_API_URL ?? "<api origin>";

// better-auth builds its redirects on BETTER_AUTH_URL, which can be a
// different URL of the same backend than the one this app calls.
function extraApiOrigins(): string[] {
  const betterAuthUrl = process.env.BETTER_AUTH_URL;
  if (betterAuthUrl === undefined || betterAuthUrl === "") return [];
  return [betterAuthUrl];
}

export const forwardSentLink = createSentLinkForwarder(
  createSentLinks(SENT_LINKS),
  {
    proxy: createFetchReverseProxy(apiOrigin),
    apiOrigin,
    extraApiOrigins: extraApiOrigins(),
  },
);
```

```ts
// app/auth/[...link]/route.ts
import { forwardSentLink } from "@/lib/sent-link-proxy";

export const GET = forwardSentLink;
export const POST = forwardSentLink; // form_post OAuth callbacks
```

Serving from a Cloudflare Worker (or OpenNext) through a service binding to
the api Worker:

```ts
import { createServiceBindingReverseProxy } from "@anbase/reverse-proxy";
import { createSentLinkForwarder, createSentLinks } from "@anbase/sent-links";
import { SENT_LINKS } from "./sent-links";

interface Env {
  API: Fetcher;
  ASSETS: Fetcher;
  WEB_APP_URL: string;
}

type Forward = (request: Request) => Promise<Response>;

const links = createSentLinks(SENT_LINKS);
// One forwarder per env object, not one per request.
const forwarders = new WeakMap<Env, Forward>();

function forwarderFor(env: Env): Forward {
  const built = forwarders.get(env);
  if (built !== undefined) return built;
  const forward = createSentLinkForwarder(links, {
    proxy: createServiceBindingReverseProxy(env.API),
    apiOrigin: "https://api.internal",
    webOrigin: env.WEB_APP_URL,
    onUnmatched: (unmatched) => env.ASSETS.fetch(unmatched),
  });
  forwarders.set(env, forward);
  return forward;
}

export default {
  fetch(request: Request, env: Env) {
    return forwarderFor(env)(request);
  },
};
```

A service binding routes by binding, not hostname, so `apiOrigin` only names
the URL the binding receives (`https://api.internal/api/auth/...`); keep it
equal to the origin the api builds its redirects on, or list that one in
`extraApiOrigins`.

## Forwarder options

| Option | Type | Default | Effect |
|---|---|---|---|
| `proxy` | `ReverseProxyPort` | required | Carries the request to the internal endpoint: `createFetchReverseProxy(apiOrigin)`, `createNodeHttpReverseProxy(apiOrigin)` (Node: keeps a navigation's `sec-fetch-mode`, which Node's fetch rewrites to `cors`) or `createServiceBindingReverseProxy(binding)`. Keep its `redirectMode` at `"manual"` (its default): a followed redirect loses the Set-Cookie and Location the browser needs |
| `apiOrigin` | `string` (a URL; only its origin is used) | required | The origin internal URLs are built on. Keep it equal to the origin the `proxy` targets: `createFetchReverseProxy` replaces it with its own target's origin, so a different value only changes which redirects count as the api's |
| `extraApiOrigins` | `string[]` | `[]` | More origins of the same api (its public URL) whose redirects move like `apiOrigin`'s |
| `location` | `"rewrite-to-web"` \| `"pass-through"` | `"rewrite-to-web"` | What happens to the upstream `Location` (below) |
| `relayedHeaders` | `string[]` | `["content-type", "cache-control"]` | Response headers relayed besides `Location` and every `Set-Cookie` (always relayed; listing either throws). Replaces the default list |
| `webOrigin` | `string` (a URL; only its origin is used) | the origin of `requestUrl` | Where `rewrite-to-web` moves redirects. Set it (to `WEB_APP_URL`) when the request's origin comes from a `Host` header you do not control, as on `next start` behind no proxy |
| `forwardedMethods` | `string[]` | `DEFAULT_FORWARDED_METHODS`: `["GET", "POST"]` | Methods sent to the internal endpoint; listed names are upper-cased and de-duplicated |
| `probeMethods` | `string[]` | `DEFAULT_PROBE_METHODS`: `["HEAD"]` | Methods answered by `onProbe` here and never forwarded; listed names are upper-cased. Move `HEAD` to `forwardedMethods` to forward it. A method in both lists throws at creation |
| `onProbe` | `(request) => Response \| Promise<Response>` | an empty `204` | Answers a `probeMethods` request, still without forwarding it: a `200` for a link checker that reads `204` as dead |
| `onNotAllowed` | `(request, allowed) => Response \| Promise<Response>` | an empty `405` with `Allow: <allowed>` | Answers a method the entry does not take; `allowed` is the forwarded and probe methods (`POST` and the probes for a `form-as-query` entry) |
| `unmappedRedirects` | `"keep"` \| `"unmatched"` \| `"refuse"` | `"keep"` | What an api redirect to an internal path the table does not publish becomes (below). Any other value throws at creation |
| `isInternalPath` | `(pathname) => boolean` | `defaultInternalPathMatcher(table)` | Which paths on an api origin count as the api's own, for `unmappedRedirects` |
| `onRefusedRedirect` | `(request, location) => Response \| Promise<Response>` | an empty `502` | Answers a redirect `unmappedRedirects: "refuse"` refuses, and a `Location` that is not a URL at all (in every mode). `location` is the api's internal URL: log it, never put it in the answer |
| `onRefusedForm` | `(request, reason) => Response \| Promise<Response>` | an empty `403`, `415` or `413` by `reason` | Answers a refused `form-as-query` request; `reason` is one of `FORM_REFUSALS`. Never forwarded either way |
| `cors` | `SentLinkCorsOptions` | none | Lets browser apps on other origins call listed entries with `fetch()` (below) |
| `onUnmatched` | `(request) => Response \| Promise<Response>` | an empty `404` | Answers a path with no forwarded entry: fall through to another handler, or chain a second forwarder with another `location` mode |
| `maxFormBytes` | positive whole number | `8192` | The largest body a `form-as-query` entry reads; a larger one is `413`. The body is counted as it streams, not by `Content-Length`. Anything else throws at creation |
| `requestUrl` | `(request) => string` | `request.url` | The URL the browser asked for, when a platform rewrites `request.url` before the handler runs (OpenNext: `request.headers.get("x-opennext-initial-url") ?? request.url`). Its origin is where `rewrite-to-web` sends redirects, so read only a header the platform sets itself and never passes through from the client (OpenNext deletes every client-sent `x-opennext-*` header before routing) |

What every request gets:

| Request | Response |
|---|---|
| A path with no forwarded entry (a page included) | `onUnmatched` (default `404`), never forwarded |
| A `probeMethods` method (default `HEAD`) on a published path | `onProbe` (default `204`), never forwarded, so a mail scanner's `HEAD` probe does not spend a one-time token (Next.js answers `HEAD` with the `GET` handler) |
| Any method in neither list | `onNotAllowed` (default `405` with an `Allow` header listing both lists) |
| An `OPTIONS` preflight from an allowed origin to a `cors` entry | `204` with the CORS headers, never forwarded |
| A `:param` value holding an encoded `/` or `\` (`%2F`, `%5C`) | `404`: once decoded it would be another path segment on the internal router |
| `GET` (by default) | Forwarded without a body |
| `POST` (by default; a `form_post` callback) | Forwarded with its body streamed |
| Anything forwarded | The upstream status, every `Set-Cookie` unchanged, the `Location` per `location`, and `relayedHeaders`; nothing else |

## Links a page must confirm

A one-time link (a magic link) is spent by whoever opens it first, and mail
scanners open links before the recipient does. Publish the emailed path as a
page the web app renders, and let only that page's form spend the link:

```ts
import { createSentLinks, SENT_LINK_FORWARD } from "@anbase/sent-links";

export const SENT_LINKS = {
  magicLinkVerify: {
    published: "/auth/sign-in-link",
    internal: "/api/auth/magic-link/verify",
  },
  magicLinkConfirm: {
    published: "/auth/sign-in-link/confirm",
    internal: "/api/auth/magic-link/verify",
    forward: SENT_LINK_FORWARD.formAsQuery,
  },
} as const;
```

Give the page a `same-origin` (or `strict-origin-when-cross-origin`)
referrer policy, never `no-referrer`: a browser posts a form from a
`no-referrer` page with `Origin: null` (Fetch standard, "append a request
`Origin` header"), which the forwarder refuses. `same-origin` still sends no
`Referer`, and so no token, to other origins (W3C Referrer Policy, section
3.3). A form submitted from inside a frame is same-origin, so the check
passes; a Lax or Strict session cookie that response sets is still ignored
(RFC 6265bis-22 section 5.7, step 18.2.4). With a SameSite=None session
cookie, send `X-Frame-Options: DENY` and CSP `frame-ancestors 'none'` for
the page.

The link keeps pointing at `magicLinkVerify`'s path; a page there (in
Next.js, `app/auth/sign-in-link/page.tsx`, which wins over the catch-all
route for that exact path) renders `<form method="post"
action="/auth/sign-in-link/confirm">` with the link's query fields as hidden
inputs. For the `form-as-query` entry the forwarder:

| Request | Response |
|---|---|
| `POST` with `Sec-Fetch-Site: same-origin`, or with no `Sec-Fetch-Site` and an `Origin` equal to the web origin, and an `application/x-www-form-urlencoded` body | A `GET` of `internal` with the form fields added to the query, the request's cookies kept; then the status, `Set-Cookie` and `Location` as for any forward |
| `POST` with `Sec-Fetch-Site` other than `same-origin`, a foreign `Origin` (`null` included), or neither header | `onRefusedForm(request, "cross-site")`, default `403`, never forwarded (OWASP's CSRF cheat sheet: treat `same-origin` as allowed, block when neither header is present); another site posting its own token would sign the visitor in as someone else |
| `POST` with another content type | `onRefusedForm(request, "unsupported-type")`, default `415` |
| `POST` over `maxFormBytes` | `onRefusedForm(request, "too-large")`, default `413` |
| `HEAD` (a probe method) | `204` |
| Any other method | `405` with `Allow: POST, HEAD` |

The `auth` module generates exactly this with `auth.emailLinkMode=confirm`
(see the `anbase-auth` skill).

### `location`: rewrite-to-web or pass-through

- `rewrite-to-web` (default): a relative `Location`, or one on `apiOrigin`,
  an extra api origin or the web origin, becomes an absolute URL on the web
  origin (the browser's, or `webOrigin`), internal paths mapped to published
  ones (`/api/auth/callback/apple?code=..` becomes
  `/auth/callback/apple?code=..`). A relative one resolves against the
  internal URL the api answered, so `?error=x` from
  `/api/auth/magic-link/verify` lands on `/auth/sign-in-link?error=x`.
  Leading `//`, `/\` and `\/` are collapsed, so a `callbackURL` such as
  `/.//evil.com` cannot turn into a protocol-relative redirect, and the
  collapsed path is the one mapped, so `/.//api/auth/magic-link/verify`
  lands on its published path like `/api/auth/magic-link/verify`. Use it when
  the api builds redirects on its own origin (better-auth builds them on its
  `baseURL`), so a bad token or a failed state check stays on the web origin.
- `pass-through`: the `Location` is relayed exactly as the api sent it. Use it
  when the api already builds every redirect on the web origin. The open
  redirect guards above do not run: the api is trusted to validate its own
  redirect targets (better-auth checks `callbackURL` against
  `trustedOrigins`).

### Redirects to unpublished internal paths

An api redirect to one of its own paths the table does not publish (a
better-auth `/api/auth/error` with no `errorURL` set, say) is kept by default:
`rewrite-to-web` moves it onto the web origin with that path, which shows the
internal mount or 404s. `unmappedRedirects` decides instead:

| Value | The browser gets |
|---|---|
| `keep` (default) | The redirect, as before |
| `unmatched` | `onUnmatched(request)` in its place (a `404` by default, or your fall-through) |
| `refuse` | `onRefusedRedirect(request, location)` in its place (an empty `502` by default) |

A redirect counts when `rewrite-to-web` would move it onto the web origin
(relative, a protocol-relative `//host/...` included, or on the web origin,
`apiOrigin` or an `extraApiOrigins` origin), `isInternalPath` calls the path
it would land on internal (dot segments, encoded ones like `%2e%2e`
included, are resolved first), and no forwarded entry has it as its
`internal` path. A `Location` that is not a URL at all (`http://[bad`) goes
to `onRefusedRedirect` in every mode, `keep` included, instead of failing
with a `500`. The default `isInternalPath` takes the mount every internal
path in the table shares, so `/api/auth/error` counts and a `callbackURL` of
`/dashboard` never does; a table with no shared mount counts nothing, so pass
your own function then. The replaced response drops the api's `Set-Cookie`.

```ts
const forward = createSentLinkForwarder(links, {
  proxy,
  apiOrigin,
  unmappedRedirects: UNMAPPED_REDIRECT.refuse,
  onRefusedRedirect: () => Response.redirect(new URL("/auth/error", webOrigin), 302),
});
```

### Cross-origin calls

A browser app on another origin (a browser-based OAuth or MCP client) that
calls a published endpoint with `fetch()` needs CORS headers on it. `cors`
lists the entries that answer them; every other entry, and the default, sends
none.

| Field | Type | Default | Effect |
|---|---|---|---|
| `links` | table keys of forwarded entries | required | The entries that answer cross-origin calls; a page or an unknown key throws at creation |
| `origins` | `string[]` of origins, `["*"]`, or `(origin) => boolean` | required | Who may read the answers. An origin has no path or trailing slash; `*` must be alone and is sent as `*` |
| `allowedHeaders` | `string[]` | `["authorization", "content-type"]` | Request headers a preflight allows |
| `exposedHeaders` | `string[]` | none | Response headers the script may read beyond the safelisted ones |
| `maxAgeSeconds` | whole number, 0 or more | `600` | How long a browser caches a preflight answer |

- An `OPTIONS` request with `Access-Control-Request-Method` from an allowed
  origin, for a method in `forwardedMethods`, gets `204` with
  `Access-Control-Allow-Origin`, `-Methods`, `-Headers`, `-Max-Age` and
  `Vary: Origin`, and is never forwarded. Any other preflight is handled like
  any other request (`onNotAllowed`, a `405`), so the browser blocks the call.
- Every answer on a listed entry gets `Vary: Origin`, also to a request
  with no `Origin` (a same-origin call), so a shared cache never serves one
  origin's answer to another; an allowed origin also gets
  `Access-Control-Allow-Origin`.
- Origins match exactly as the browser serializes them: a suffix
  (`https://app.example.evil.com`), a prefix, `null`, another case or an
  explicit default port (`:443`) never matches `https://app.example`. Pass
  a function as `origins` for any other rule.
- A bad setting throws `SentLinkConfigError` at creation, for example
  `CORS_INVALID_ORIGIN` for `https://app.example/` or `ftp://app.example`.
- `Access-Control-Allow-Credentials` is never sent, so cookies never travel
  on these calls.
- On Next.js, the route serving the entry must export `OPTIONS` too
  (`export const OPTIONS = forwardSentLink;`); without it Next answers
  `OPTIONS` itself with a `204` and no CORS headers.

```ts
const forward = createSentLinkForwarder(links, {
  proxy,
  apiOrigin,
  cors: {
    links: ["oauthToken", "oauthRegister"],
    origins: ["https://inspector.example"],
  },
});
```

## Adopting it in an existing project

- Scaffolded by the CLI with published links (`auth` before 0.10.0 inlined
  these helpers): `anbase upgrade auth`, then `anbase upgrade auth --apply`.
  It rewrites `packages/shared/sent-links/index.ts` and
  `apps/client/src/lib/sent-link-proxy.ts` (merged if edited), installs
  `@anbase/sent-links` into `packages/shared` and it plus
  `@anbase/reverse-proxy` into `apps/client`. Nothing else: no env var,
  secret or migration. The two files need not move together: the new
  `sent-link-proxy.ts` imports only `SENT_LINKS`, which every table
  version exports, so a table you customised and kept still works. What is
  required: `SENT_LINKS` stays exported, and `@anbase/sent-links` and
  `@anbase/reverse-proxy` are installed in `apps/client`.
- What can now fail that did not before:
  - `createSentLinks` checks the table when the module loads: a path without
    a leading `/`, a duplicate published path, mismatched or repeated
    `:param`s now throw at startup, naming the key.
  - Keys are typed: `publishedUrl` takes only forwarded keys and `pageUrl`
    only page keys, so a variable typed as the wide `SentLinkKey` no longer
    type-checks there. Pass the literal key, or narrow the variable to
    `ForwardedKey<typeof SENT_LINKS>` / `PageKey<typeof SENT_LINKS>`.
  - Overlapping published patterns (above) throw at startup, naming both
    keys; so does a forwarder `apiOrigin`, `webOrigin` or `extraApiOrigins`
    entry that is not an http(s) URL.
  - Methods other than `GET`, `POST` and `HEAD` now get `405`.
  - A `:param` value holding an encoded `/` or `\` (`%2F`, `%5C`) now gets
    `404` instead of being forwarded.
  - A path-relative `Location` (`apple?code=..`, `?error=x`) now resolves
    against the internal URL the api answered (RFC 9110 section 10.2.2), not
    against the web root, before it is mapped: `?error=x` from
    `/api/auth/magic-link/verify` lands on `/auth/sign-in-link?error=x`.
- Not scaffolded by the CLI: `bun add @anbase/sent-links @anbase/reverse-proxy`
  in the web app (and `@anbase/sent-links` wherever the sender lives), move a
  hand-copied table into `createSentLinks`, replace any hand-written
  forwarder with `createSentLinkForwarder`, and delete the copied helpers.

## Common mistakes

| Mistake | What happens | Instead |
|---|---|---|
| Deriving the published path by string surgery (`url.replace("/api", "")`) | Every new internal endpoint is published by accident | One keyed table; an unmapped key throws |
| Editing a published path in place | Links already in inboxes 404 | Add a new entry, keep the old one served until those links expire. Redirects map an internal path through the first matching entry in table order, so put the new entry above the old one |
| An api redirect to an internal path the table does not list | `rewrite-to-web` keeps the path: it lands on the web origin as `/api/...`, which 404s or shows the internal mount | Add a table entry for it, have the web origin proxy that path (the generated `rewrites()` of `/api/*` does), or set `unmappedRedirects` to `unmatched` or `refuse` |
| Wrapping the forwarder to change the `204` probe or the `405` answer | The wrapper has to re-detect what the forwarder decided | `onProbe` and `onNotAllowed` |
| `cors.origins: ["*", "https://a.example"]` | Throws `SentLinkConfigError` (`CORS_ANY_ORIGIN_NOT_ALONE`) | `["*"]` alone, or list the origins |
| Counting on `refuse` to catch an internal path written in another case or percent-encoded (`/API/auth/x`, `/api/%61uth/x`) | URL paths are case-sensitive and `%61` is not decoded, so the default `isInternalPath` does not match them, and the redirect passes (moved onto the web origin with that path) | Pass an `isInternalPath` that lower-cases and decodes before matching, if your api can emit such paths |
| Setting `unmappedRedirects` with `location: "pass-through"` | Which redirects count is judged as `rewrite-to-web` would move them (relative, web origin or an api origin), not as `pass-through` relays them | Expect the same refusals in either mode; a redirect to another host is never counted |
| Echoing `location` from `onRefusedRedirect` into the answer | The api's internal URL (`/api/auth/...`) reaches the browser, which `refuse` exists to stop | Log it; answer with your own page or status |
| Forwarding a page entry (such as better-auth's error page) | better-auth's `/error` redirects to `errorURL`, so the forward loops | `internal: null`; the web app renders it |
| A proxy with `redirectMode: "follow"` | The proxy follows the api's 302 itself: the browser never sees its Set-Cookie or Location | Leave the port at its `"manual"` default |
| Relying on the `HEAD` answer to stop link scanners | It only stops `HEAD` probes; a scanner that sends `GET` still follows the link and can spend a one-time token | If scanners matter, have the link open a page that needs a click before it calls the endpoint |
| Expecting the forwarder to drop client `X-Forwarded-*` headers | Every request header except hop-by-hop ones and `Host` reaches the api; better-auth keys its rate limit and IP tracking on `x-forwarded-for` (its default `ipAddressHeaders`) | Have the edge in front of the web app overwrite `X-Forwarded-For`, or set better-auth's `advanced.ipAddress.trustedProxies` |
| Deriving the redirect origin from `Host` on a server anyone can reach directly | A forged `Host` picks where every redirect is moved to | Set `webOrigin` |
| `requestUrl` reading a header the client can set | A crafted header picks the origin every redirect is moved to: an open redirect | Read a header only your platform writes (and overwrites), else keep `request.url` |
| `relayedHeaders: ["set-cookie"]` | Throws at creation | Nothing to add: every Set-Cookie is always relayed, one header each |
| A service binding with `apiOrigin` differing from the api's own redirect origin, in `rewrite-to-web` | The api's absolute redirects pass through to its origin | Add that origin to `extraApiOrigins` |

## Don't hand-roll this

Never copy the table helpers or the forwarder out of generated code into a
project: import `@anbase/sent-links`, so a fix to the mapping or the redirect
guards reaches every project on a version bump.
