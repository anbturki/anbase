# @anbase/next

Next.js configuration presets and RSC boundary helpers.

Part of [anbase](../../README.md). Zero business logic: see the boundary check
at `tools/boundary/`.

## Frame headers

`withPreset(config, { framing })` sends `Content-Security-Policy:
frame-ancestors 'none'` and `X-Frame-Options: DENY` on every path by default,
and keeps the project's own `headers()` rules after its own, so a project rule
for the same key wins. `framing: false` turns it off; `framing.sources`,
`framing.ancestors`, `framing.rules` (per path) and `framing.headers` (a
builder) change it. A static export (`output: "export"`) gets no
`headers()`. A bad value throws `FramingConfigError` with a stable `code`. Every option, with its default, is in the `anbase-next` skill.

## Deploy targets

`next.config.ts` and `withPreset()` don't branch per deploy target - the
difference between self-hosted Bun/Docker and Cloudflare Workers lives
entirely outside this package, in files the consuming project owns. There is
no code-level port here on purpose: a port needs a real second
implementation inside `@anbase/next`'s own API, and neither target changes
what `withPreset()`/`SECURITY_HEADERS` produce.

**Self-hosted Bun/Docker** - `next build` then `next start`, same as any
other Bun process. No extra config beyond `withPreset()`.

**Cloudflare Workers, via OpenNext** - three files the project adds itself
(not shipped by this package, same as this repo never ships Dockerfiles):

```ts
// open-next.config.ts
import { defineCloudflareConfig } from "@opennextjs/cloudflare";

export default defineCloudflareConfig();
```

```jsonc
// wrangler.jsonc
{
  "name": "<app-name>",
  "main": ".open-next/worker.js",
  // OpenNext's own minimum is 2024-09-23 - NOT the same date Elysia's
  // Cloudflare adapter requires (2025-06-01, see @anbase/elysia). Deploying
  // both to Workers in one project needs both minimums satisfied, not just one.
  "compatibility_date": "2025-03-25",
  // nodejs_compat: Next's server code is Node-shaped, not Workers-shaped.
  // global_fetch_strictly_public: required by OpenNext so fetch() to your
  // own hostname leaves the Worker and comes back through the public edge.
  "compatibility_flags": ["nodejs_compat", "global_fetch_strictly_public"],
  "assets": { "directory": ".open-next/assets", "binding": "ASSETS" },
}
```

```jsonc
// package.json scripts
"preview": "opennextjs-cloudflare build && opennextjs-cloudflare preview",
"deploy": "opennextjs-cloudflare build && opennextjs-cloudflare deploy",
"upload": "opennextjs-cloudflare build && opennextjs-cloudflare upload",
```

**Don't call `initOpenNextCloudflareForDev()` unless you actually declare a
Cloudflare binding.** Its only job is making bindings resolve under
`next dev`; the side effect is spawning `workerd`, which has no `arm64`
Linux binary - inside an `arm64` dev container this crash-loops the
container (`ENOENT ... /workerd-linux-arm64/bin/workerd`). The deployed
Worker is unaffected either way, since `opennextjs-cloudflare build` never
runs this function.

**Keep the `middleware.ts` filename - don't rename it to `proxy.ts`.** Next
16 renamed the `middleware.ts` convention to `proxy.ts`, and `proxy.ts`
always runs the Node.js runtime: "Proxy defaults to using the Node.js
runtime. The `runtime` config option is not available in Proxy files.
Setting the `runtime` config option in Proxy will throw an error."
([Next.js docs](https://nextjs.org/docs/app/api-reference/file-conventions/proxy#runtime)).
`@opennextjs/cloudflare` does not support Node middleware/`proxy.ts` at all -
its build script exits on detecting one, and the maintainer has confirmed it
won't be supported on that adapter ("proxy (formerly Node middleware) will
not be supported on this repo. We will support them with the adapters API",
[opennextjs-cloudflare#1213](https://github.com/opennextjs/opennextjs-cloudflare/issues/1213),
still the case as of `@opennextjs/cloudflare@1.20.2`, latest at the time of
writing). The fix: keep the file named `middleware.ts` and keep an explicit
`runtime: "experimental-edge"` in its exported `config` - Next.js does not
document an implicit Edge default for the legacy filename, so don't rely on
one:

```ts
// middleware.ts - NOT proxy.ts
export const config = {
  matcher: "/dashboard/:path*",
  runtime: "experimental-edge",
};
```

This is a Cloudflare-Workers-specific constraint, not general advice - a
project deploying to self-hosted Bun/Docker or plain Node has no reason to
keep `middleware.ts`. Doing so anyway costs a standing build warning
(`The "middleware" file convention is deprecated. Please use "proxy" instead.`)
for no benefit; renaming to `proxy.ts` on those targets is free (verified:
route protection, tests, typecheck and build all stayed green).

## Auth middleware

`createAuthMiddleware` turns route-protection config into a working Next.js
middleware function: an optimistic session-cookie check, route
classification, and a redirect with an open-redirect-safe preserved
destination. `@anbase/next` never imports an auth library - every check is a
callback the caller supplies, the same library-agnostic boundary
[`@anbase/auth`](../auth/README.md) holds.

It also never imports `next/server` - `hasSessionCookie` receives a plain
standard `Request`, and the returned middleware function returns a plain
`Response` (via `Response.redirect()`) or `undefined` to continue. Both are
valid per `next/server`'s own installed type -
`NextMiddlewareResult = NextResponse | Response | null | undefined | void` -
so nothing Next-specific is required on either side. This isn't a style
choice - `@anbase/next` has no runtime dependency on `next` at all as a
result, so there's nothing to version-match or peer-resolve.
`better-auth/cookies`' own `getSessionCookie` already takes
`Request | Headers`, not a Next-specific type, so this needs no cast:

```ts
// middleware.ts if deploying to Cloudflare Workers via OpenNext (see the
// gotcha above); proxy.ts otherwise.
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
  runtime: "experimental-edge", // middleware.ts (Cloudflare) only - proxy.ts rejects this key
};
```

Next's own migration codemod (`npx @next/codemod@canary middleware-to-proxy .`)
does not handle this shape safely: against `export const middleware =
createAuthMiddleware(...); export default middleware;` it renamed the `const`
to `proxy` but left `export default middleware` pointing at a name that no
longer exists, reporting `0 errors / 0 ok` while leaving the file
uncompilable. Rename the default export by hand; don't trust the codemod's
summary for this shape.

No session cookie on a non-public route redirects to `signInPath(pathname,
search)` with the original path preserved in the `next` query param (or a
custom name via `nextParam`). A session cookie on an auth-entry route (e.g.
`/sign-in`) redirects to `destinationAfterAuth(next)`; `next` is read back
from the query string only if, once resolved against the request's own
origin, it actually still resolves there - anything absolute, protocol-
relative (`//evil.com`), or smuggled past a naive check via a raw tab/LF/CR
(which `new URL()` strips before parsing) resolves off-origin and is
rejected in favor of `null`.

`destinationAfterAuth`'s return value itself is **not** re-validated - unlike
`next`, it never comes from request-controlled input, so a caller
intentionally sending users to a different origin post-auth (e.g. a
separate app subdomain after SSO) is a legitimate, supported use. If a
caller's own implementation threads untrusted input into it, validating
that is the caller's responsibility, same as `signInPath`.

## Session reader

`createAuthMiddleware` is deliberately **optimistic**: `hasSessionCookie`
only sees that a cookie is present, and a stale, revoked or expired cookie
satisfies that check too. `createSessionReader` is the authoritative
counterpart - it re-validates against a session endpoint on every call,
for the App Router pages/layouts/Server Actions that actually need to know
who is signed in, not just whether to redirect:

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

Four things `createSessionReader` gets right so every consumer of a
cross-origin API doesn't have to re-derive them:

- **An empty cookie header short-circuits** before any network call - every
  signed-out page view would otherwise pay a round trip for a response it
  already knows.
- **A non-`ok` response is `null`, not a thrown error.** A `401` is the
  normal signed-out answer from a session endpoint, not an exception.
- **The response body still needs validating.** better-auth answers `200`
  with a `null` body when there is no session - `"ok"` is not `"has a
  session"`. `parse` receives the raw parsed JSON and decides, so a `200`
  with no session still comes out `null`.
- **The expiry/activity gate lives in `parse`, not in this package.** This
  is the one check that catches a cookie `createAuthMiddleware` already
  waved through - `isActiveSession`'s job, invoked from inside the
  consumer's own `parse`, keeping `@anbase/auth`'s session shape out of
  `@anbase/next` the same way `hasSessionCookie` keeps the auth library out
  of the middleware above.

Wrapping the returned function in React's `cache()` is the caller's job, not
this package's - `@anbase/next` has no runtime dependency on `react` any
more than it does on `next`, and `cache()` is what makes a layout and its
page share one session read instead of two.
