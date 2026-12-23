---
name: anbase-next
description: Use when scaffolding or reviewing `next.config.js`/`next.config.ts` in any Next.js project (React strict mode, powered-by header, source maps in production), or when adding HTTP security headers (X-Content-Type-Options, X-Frame-Options, Referrer-Policy, HSTS/Strict-Transport-Security) to a Next.js app - @anbase/next is the shared Next.js config preset and security-header list and should be imported, never re-typed by hand into each project's config. Also load when deploying a Next.js app to Cloudflare Workers via OpenNext ("deploy Next.js to Cloudflare Workers", "opennextjs-cloudflare", "open-next.config.ts", "wrangler.jsonc for Next.js"), debugging a `workerd` crash-loop in a Next.js dev container, deciding between `middleware.ts` and `proxy.ts` on Next 16, building session-based route protection in a Next.js `middleware.ts` ("protect routes with auth", "redirect unauthenticated users", "auth middleware", "open redirect"), or reading the authoritative signed-in session in a Server Component/layout/Server Action against a cross-origin API ("who is the current user", "getSession", "server-side session check").
---

# @anbase/next

Next.js configuration presets and RSC boundary helpers: one function that applies standard `next.config` defaults and denies framing, one constant with the standard security header set, and an auth-agnostic middleware factory for route protection.

See the `anbase` skill for how to install it and how to propose changes.

## What it exports

From `src/index.ts`:

- `NEXT_CONFIG_PRESET` - `as const` object: `{ reactStrictMode: true, poweredByHeader: false, productionBrowserSourceMaps: false }`.
- `withPreset<TConfig extends NextConfigLike>(config: TConfig, options?: PresetOptions): PresetConfig<TConfig>` - spreads the preset first, then the caller's own config, so the caller's keys override the preset (`{ ...NEXT_CONFIG_PRESET, ...config }`); it does not mutate `NEXT_CONFIG_PRESET`. Unless `options.framing` is `false`, it also adds a `headers()` that denies framing (see "Frame headers" below) and returns the project's own `headers()` rules after it.
- `PresetOptions` - `{ framing?: FramingOptions }`. `PresetConfig<TConfig>` - the config `withPreset` returns: the caller's keys, the preset, and `headers()`.
- `framingRules(settings?)`, `framingHeaders(ancestors)` - the `headers()` entries and the header pairs `withPreset` sends, for a config that builds its own `headers()`.
- `FRAMING_DEFAULTS` (`{ sources: ["/:path*"], ancestors: ["'none'"] }`), `FRAME_ANCESTOR` (`none`, `self`), `FRAME_HEADER`, `X_FRAME_OPTIONS`, and the types `FramingOptions`, `FramingSettings`, `FramingRule`, `FramingHeaderBuilder`, `HeaderRule`.
- `FramingConfigError` - thrown when `withPreset` is called with a bad framing setting; its `code` is one of `FRAMING_ERROR_CODE` (`FRAMING_INVALID_SOURCE`, `FRAMING_INVALID_ANCESTOR`, `FRAMING_NONE_NOT_ALONE`, `FRAMING_EMPTY_ANCESTORS`, `FRAMING_INVALID_HEADER`), listed in `FRAMING_ERROR_CODES`.
- `NextConfigLike` - `Record<string, unknown>`, the loose type `withPreset` accepts.
- `SECURITY_HEADERS: readonly SecurityHeader[]` - `{ key, value }` pairs: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`.
- `SecurityHeader` - the `{ key: string; value: string }` type.
- `createAuthMiddleware(config: AuthMiddlewareConfig): (request: Request) => Response | undefined` - an auth-library-agnostic Next.js middleware factory: optimistic session-cookie check, route classification, redirect with an open-redirect-safe preserved destination. Uses plain `Request`/`Response` only, never `next/server` - `@anbase/next` has zero runtime dependency on `next`. See "Auth middleware" below.
- `AuthMiddlewareConfig` - `{ hasSessionCookie, isPublicRoute, isAuthEntryRoute, signInPath, destinationAfterAuth, nextParam? }`, every field a caller-supplied callback or string.
- `createSessionReader<TSession>(config: SessionReaderConfig<TSession>): () => Promise<TSession | null>` - the authoritative counterpart to `createAuthMiddleware`'s optimistic cookie check: re-validates against a session endpoint on every call. See "Session reader" below.
- `SessionReaderConfig<TSession>` - `{ sessionUrl: string; readCookieHeader: () => Promise<string>; parse: (body: unknown) => TSession | null; fetcher?: SessionFetcher }`. `SessionFetcher` is `(input, init?) => Promise<Response>`, defaulting to the global `fetch`.

## Usage

Applying the config preset (mirrors `packages/next/tests/next.test.ts`):

```ts
// next.config.ts
import { withPreset } from "@anbase/next";

export default withPreset({
  basePath: "/app",
});
// -> { reactStrictMode: true, poweredByHeader: false, productionBrowserSourceMaps: false, basePath: "/app" }
```

Wiring `SECURITY_HEADERS` into Next.js's own `headers()` config function - each entry is already shaped as Next.js's `{ key, value }` header pair, so it drops straight into the `headers` array of a route rule:

```ts
// next.config.ts
import { SECURITY_HEADERS, withPreset } from "@anbase/next";

export default withPreset({
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [...SECURITY_HEADERS],
      },
    ];
  },
});
```

## Frame headers

`withPreset()` sends `Content-Security-Policy: frame-ancestors 'none'` and
`X-Frame-Options: DENY` on every path by default, so another site cannot
frame a page (a sign-in link page, an OAuth consent page) to trick a click.
OWASP's Clickjacking Defense Cheat Sheet recommends `frame-ancestors 'none'`
"unless a specific need has been identified for framing". Turn it off or
narrow it when the app is meant to be embedded.

| Option (`withPreset(config, { framing })`) | Type | Default | Effect |
|---|---|---|---|
| `framing` | `false` or an object | `{}` | `false` adds no `headers()` at all: the config is exactly `{ ...NEXT_CONFIG_PRESET, ...config }`. A config with `output: "export"` gets none either: a static export has no server to send headers, and Next.js warns about any `headers()` it is given (static exports guide, "Unsupported Features") |
| `framing.sources` | `string[]` of Next.js `source` patterns | `["/:path*"]` | the paths the default `ancestors` apply to |
| `framing.ancestors` | `string[]` of CSP sources: `'none'`, `'self'`, a scheme (`https:`) or a host (`https://partner.example`) | `["'none'"]` | the `frame-ancestors` list. `X-Frame-Options` is sent as `DENY` for `['none']`, `SAMEORIGIN` for `['self']`, and left out for any other list (it has no allow-list value) |
| `framing.rules` | `{ source, ancestors }[]` | none | per-path ancestors, sent after the defaults, so they win on a path both match |
| `framing.headers` | `(ancestors) => { key, value }[]` | `framingHeaders` | replaces how a list of ancestors becomes response headers |

```ts
// next.config.ts: deny framing everywhere except /embed, which one partner may frame
import { withPreset } from "@anbase/next";
import type { NextConfig } from "next";

const nextConfig = {
  reactCompiler: true,
} satisfies NextConfig;

export default withPreset(nextConfig, {
  framing: {
    rules: [{ source: "/embed/:path*", ancestors: ["https://partner.example"] }],
  },
});
```

```sh
$ curl -sI http://localhost:<web port>/auth/sign-in-link | grep -iE 'frame|content-security'
content-security-policy: frame-ancestors 'none'
x-frame-options: DENY
```

The project's own `headers()` is kept: `withPreset` returns its rules after
the preset's, and Next.js applies "the last header key" when two rules set
the same key on a path (Next.js `headers` docs, "Header Overriding
Behavior"), so a project rule wins. A synchronous `headers()` works too.

Adopting it in an existing project: `bun update @anbase/next` (or `anbase
upgrade`, which raises the range). A `next.config.ts` that already calls
`withPreset(nextConfig)` sends the headers with no edit. A project that
frames its own pages (an editor inside a host site) passes `framing: false`
or a `framing.rules` entry before updating.

Gotchas:

- `frame-ancestors` and `X-Frame-Options` do nothing in a `<meta>` tag (CSP
  Level 3, section 3.3); they must be response headers, which is why this is
  in `next.config.ts`.
- A `Content-Security-Policy` the project sets on the same path replaces the
  preset's, whether from its own `headers()` (Next.js applies every matching
  rule and the last one setting a key wins) or from `proxy.ts`/`middleware.ts`
  (the nonce pattern): Next.js writes each into one response header map,
  last write wins, so the response carries one policy. That policy must
  include `frame-ancestors` itself. With `framing.ancestors` set to an
  allow-list no `X-Frame-Options` is sent, so a proxy policy without
  `frame-ancestors` leaves those paths with no framing protection at all.
  Only a separate hop (a CDN, a reverse proxy) adding its own header yields
  two policies, which browsers both enforce.
- `headers()` does not apply to static files (`public/`, `_next/static`) on
  OpenNext Cloudflare (opennext.js.org/cloudflare/caching); those are not
  framable pages, so it does not matter.
- `basePath` and i18n locales are prefixed onto `source` by Next.js: write a
  custom `source` without them.
- A bad setting throws `FramingConfigError` when `next.config.ts` loads, for
  example `framing ancestor "'none'; script-src *" is not a CSP source`
  (`FRAMING_INVALID_ANCESTOR`), or `'none'` next to other sources
  (`FRAMING_NONE_NOT_ALONE`, browsers ignore it there).
- `ALLOW-FROM` is never sent: browsers drop the whole `X-Frame-Options`
  header when they see it.
- A `framing.rules` entry with an allow-list (`["https://host.example"]`)
  sends only `frame-ancestors`, but the default rule's `X-Frame-Options:
  DENY` still matches that path (a later rule cannot remove a header).
  Browsers that understand `frame-ancestors` ignore `X-Frame-Options` when
  both are present (HTML Standard, "The X-Frame-Options header"), so they
  allow the host; a browser that reads only `X-Frame-Options` keeps denying.
  To drop it there, narrow `framing.sources` so the default does not cover
  that path.
- `ancestors: ["*"]` lets any site frame the page: it is accepted, but it
  turns the protection off for those paths. Prefer listing hosts.
- A custom `framing.headers` builder may return only header names and values
  with no line break; anything else throws `FramingConfigError`
  (`FRAMING_INVALID_HEADER`), as does a `source` with whitespace
  (`FRAMING_INVALID_SOURCE`).
- `SECURITY_HEADERS` also carries `X-Frame-Options: DENY`; spreading it into
  a project rule as well is harmless, but with `framing.ancestors` set to an
  allow-list it would still deny framing in browsers that only read
  `X-Frame-Options`. Leave `X-Frame-Options` out of a project rule then.

## Deploy targets

`withPreset()` doesn't branch per deploy target - the difference between
self-hosted Bun/Docker (`next build && next start`, no extra config) and
Cloudflare Workers lives entirely in files the project owns, not in
`next.config.ts`: `open-next.config.ts` (`export default defineCloudflareConfig()`
from `@opennextjs/cloudflare`), `wrangler.jsonc`, and `deploy`/`preview`/`upload`
`package.json` scripts each running `opennextjs-cloudflare build && opennextjs-cloudflare <verb>`.
No code-level port exists here on purpose - neither target changes what this
package's own functions produce, so a port would have only one real
implementation. See `packages/next/README.md`'s "Deploy targets" section for
the exact `wrangler.jsonc` shape.

Gotchas:
- OpenNext's own `compatibility_date` minimum (`2024-09-23`) is **not** the
  same minimum Elysia's Cloudflare adapter needs (`2025-06-01`, see
  `anbase-elysia`) - a project deploying both to Workers needs both satisfied.
- Don't call `initOpenNextCloudflareForDev()` unless the project declares a
  real Cloudflare binding - it spawns `workerd`, which has no `arm64` Linux
  binary, and crash-loops an `arm64` dev container.
- **Keep the `middleware.ts` filename - don't rename it to `proxy.ts`.** Next
  16 renamed `middleware.ts` to `proxy.ts`, and `proxy.ts` always runs the
  Node.js runtime and rejects a `runtime` config override (verbatim from
  [Next's own proxy.js docs](https://nextjs.org/docs/app/api-reference/file-conventions/proxy#runtime):
  "Proxy defaults to using the Node.js runtime. The `runtime` config option
  is not available in Proxy files. Setting the `runtime` config option in
  Proxy will throw an error."). `@opennextjs/cloudflare` does not support
  Node middleware/`proxy.ts` - its build script exits on detecting one, and
  the maintainer confirmed it stays that way
  ([opennextjs-cloudflare#1213](https://github.com/opennextjs/opennextjs-cloudflare/issues/1213):
  "proxy (formerly Node middleware) will not be supported on this repo. We
  will support them with the adapters API"), still true as of
  `@opennextjs/cloudflare@1.20.2` (latest as of this writing). Fix: keep the
  file named `middleware.ts` with an explicit `runtime: "experimental-edge"`
  in its exported `config` - there is no documented implicit Edge default for
  the legacy filename, so set it rather than assume it.

  This is a Cloudflare-Workers-specific constraint, not general advice - a
  project deploying to self-hosted Bun/Docker or plain Node has no reason to
  keep `middleware.ts`. Doing so anyway costs a standing build warning
  (`The "middleware" file convention is deprecated. Please use "proxy"
  instead.`) for no benefit; renaming to `proxy.ts` on those targets is free
  (verified: route protection, tests, typecheck and build all stayed green).

## Auth middleware

`createAuthMiddleware` builds a Next.js middleware function from injected
config - no auth library coupling, matching `@anbase/auth`'s own boundary
(see `anbase-auth`).

```ts
// middleware.ts if deploying to Cloudflare Workers via OpenNext (see the
// gotcha above); proxy.ts otherwise - Next 16 deprecated middleware.ts for
// every other target and a build on it prints a standing warning.
import { createAuthMiddleware } from "@anbase/next";
import { getSessionCookie } from "better-auth/cookies";

export const proxy = createAuthMiddleware({
  hasSessionCookie: (request) => getSessionCookie(request) !== null,
  isPublicRoute: (pathname) => pathname === "/" || pathname === "/pricing",
  isAuthEntryRoute: (pathname) => pathname === "/sign-in",
  signInPath: () => "/sign-in",
  destinationAfterAuth: (next) => next ?? "/dashboard",
});
export default proxy;

export const config = {
  matcher: "/((?!_next/static|_next/image|favicon.ico).*)",
};
```

`config.runtime: "experimental-edge"` only applies to the `middleware.ts`
(Cloudflare) form above - `proxy.ts` rejects a `runtime` config outright (same
citation as the Deploy targets gotcha), so drop the key entirely when renaming.

Next's own migration codemod (`npx @next/codemod@canary
middleware-to-proxy .`) does **not** handle this shape safely: against
`export const middleware = createAuthMiddleware(...); export default
middleware;` it renamed the `const` to `proxy` but left `export default
middleware` pointing at a name that no longer exists, reporting `0 errors / 0
ok` while leaving the file uncompilable. Rename the default export by hand;
don't trust the codemod's summary for this shape.

No `next/server` import anywhere - `hasSessionCookie` takes a plain
`Request`, the returned function returns `Response | undefined`. Both are
valid per `next/server`'s own `NextMiddlewareResult` type, so `@anbase/next`
has zero runtime dependency on `next`. This isn't cosmetic: an earlier
0.2.0 build that imported `NextResponse` from `next/server` broke a real
consumer's `next.config.ts` build entirely (peer-dependency resolution
failure inside the compiled `dist/index.js`) - fixed in 0.2.1 by dropping
the import.

Behavior: no session cookie on a non-public route redirects to
`signInPath(pathname, search)` with the original path preserved in a `next`
query param (`nextParam` to rename it). A session cookie on an auth-entry
route redirects to `destinationAfterAuth(next)` - `next` is only honored if
re-parsing it against the request's own origin still resolves there.
**Don't validate this by enumerating bypass characters** (absolute URLs,
`//evil.com`, backslashes) - `new URL()` strips raw tab/LF/CR before
parsing, so a blacklist misses `/\t/evil.com` (fixed in
0.2.1: `new URL("/\t/evil.com", base).origin` is
`https://evil.com`, off-origin, despite passing every character check).
Re-parse and compare `.origin` instead - correct by construction, since
it's the same parser the redirect itself uses. `destinationAfterAuth`'s
return value is *not* re-validated - it's caller code, not request input,
so an intentional cross-origin post-auth destination (e.g. SSO to a
different subdomain) is supported. If `null` (no valid `next`), the
caller's own fallback decides.

## Session reader

`createAuthMiddleware` is deliberately optimistic: `hasSessionCookie` only
sees that a cookie is present, and a stale, revoked or expired cookie
satisfies that check too - it's a routing decision, not proof of identity.
`createSessionReader` is the authoritative counterpart, for the App Router
pages/layouts/Server Actions that actually need to know *who*, not just
*whether to redirect*: it re-validates against a session endpoint on every
call.

```ts
// lib/session.ts
import { cache } from "react";
import { cookies } from "next/headers";
import { createSessionReader } from "@anbase/next";
import { isActiveSession, type SessionLike } from "@anbase/auth";

function parseSession(body: unknown): SessionLike | null {
  const result = sessionResponseSchema.safeParse(body); // your own zod schema
  const session = result.success ? result.data.session : null;
  return isActiveSession(session) ? session : null;
}

export const getSession = cache(
  createSessionReader({
    sessionUrl: `${process.env.API_ORIGIN}/session`,
    readCookieHeader: async () => (await cookies()).toString(),
    parse: parseSession,
  }),
);
```

Four properties, each one a real defect this package has seen a hand-rolled
version get wrong:

- **Empty cookie header short-circuits before any fetch** - otherwise every
  signed-out page view pays a network round trip for a response already
  known.
- **A non-`ok` response is `null`, never thrown** - a `401` is the normal
  signed-out answer from a session endpoint, not an exceptional one.
- **`ok` is not `"has a session"`.** better-auth answers `200` with a `null`
  body when signed out. `parse` receives the raw parsed JSON and decides -
  a `200` with no session still comes out `null`.
- **The expiry/activity gate lives in the caller's `parse`, not in this
  package.** It's the one check that catches a cookie
  `createAuthMiddleware` already waved through - `isActiveSession` (or
  whatever the caller's auth library provides) runs *inside* `parse`,
  keeping `@anbase/auth`'s session shape out of `@anbase/next`'s own API the
  same way `hasSessionCookie` keeps the auth library out of the middleware
  above.
- **On Cloudflare Workers, pass a service binding as `fetcher`** -
  `fetcher: (input, init) => env.API.fetch(input, init)` - so the web
  Worker reaches the API Worker without going through its public hostname
  (and at all, when the API sits behind a same-zone Route, which a plain
  `fetch` cannot target). `@anbase/next` stays free of any Cloudflare import.

`react`'s `cache()` wraps the returned function at the call site, not inside
`createSessionReader` - `@anbase/next` has no runtime dependency on `react`
any more than it does on `next`. Without it, a layout and its page each
trigger their own network call for the same request.

## Common mistakes

| Mistake | Fix |
|---|---|
| Setting `reactStrictMode`/`poweredByHeader`/`productionBrowserSourceMaps` by hand in each project's `next.config` | Call `withPreset(config)` instead so every project stays in sync when the preset changes |
| Assuming `withPreset` merges deeply | It's a shallow spread (`{ ...NEXT_CONFIG_PRESET, ...config }`) - a caller-supplied key fully overrides the matching preset key, it does not merge nested objects. `headers()` is the one exception: the project's rules are appended to the preset's frame-header rule |
| Hand-writing `frame-ancestors`/`X-Frame-Options` rules in every app | `withPreset` sends them by default; change them with `framing`, or turn them off with `framing: false` |
| Retyping the security header list by hand in each project | Import `SECURITY_HEADERS` and spread it into the `headers` array - retyping risks a stale HSTS max-age or a dropped header |
| Passing `SECURITY_HEADERS` directly where a mutable array is expected | It's typed `readonly SecurityHeader[]`; spread it (`[...SECURITY_HEADERS]`) if the consumer (e.g. Next's `headers()` return type) needs a mutable array |
| Renaming `middleware.ts` to `proxy.ts` on a project deployed to Cloudflare Workers via `@opennextjs/cloudflare` | Keep the legacy `middleware.ts` filename with an explicit `runtime: "experimental-edge"` - `proxy.ts` forces Node runtime, which the adapter's build step rejects outright |
| Trusting `next` from the query string as a redirect destination without validation | `createAuthMiddleware` already guards this - don't bypass it by reading `nextParam` directly and redirecting without the same safe-relative-path check |
| Validating a redirect target by blacklisting bypass characters (`//`, `\`) | Re-parse with `new URL(next, base)` and compare `.origin` instead - `new URL()` strips raw tab/LF/CR before parsing, so a character blacklist misses `/\t/evil.com` even though the origin check catches it for free |
| Importing anything from `next/server` inside `@anbase/next`'s own source | Plain `Request`/`Response` cover everything the middleware factory needs (confirmed against `next/server`'s own `NextMiddlewareResult` type) - a real `next/server` import breaks a project's `next.config.ts` build via peer-dependency resolution failure in `dist/index.js` |
| Treating `createAuthMiddleware`'s pass as proof of a valid session | It only checks a cookie is present - stale, revoked and expired cookies all pass too. Pair it with `createSessionReader` wherever the app needs to know who is signed in, not just whether to redirect |
| Wrapping `createSessionReader`'s result in `cache()` inside a custom helper that itself lives in `@anbase/next` | `cache()` is React-specific and belongs at the call site - keeps this package's zero-`react`-dependency stance intact, same reasoning as its zero-`next` dependency |

## Don't hand-roll this

Don't hand-write `next.config` boilerplate or a fresh security-header list per Next.js project - `@anbase/next` is the single source for both so config and header hardening stay identical across every Next.js app. Same for route-protection middleware: use `createAuthMiddleware` instead of hand-rolling the cookie-check/redirect logic per project, and `createSessionReader` instead of hand-writing the authoritative session fetch - the four failure modes above are exactly what a fresh implementation gets wrong.
