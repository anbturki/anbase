---
name: anbase-reverse-proxy
description: 'Use `@anbase/reverse-proxy` whenever a service forwards an inbound request to a separate backend under the same origin (to keep an auth session cookie same-origin, to hide a backend''s own hostname, to avoid CORS) - `createFetchReverseProxy` for Bun/Node/Deno, `createNodeHttpReverseProxy` (`@anbase/reverse-proxy/node`) when browser navigations are forwarded on Node, `createServiceBindingReverseProxy` for a Cloudflare Workers service binding. Handles RFC 9110 hop-by-hop header stripping, manual redirect handling, streaming request bodies, and the Cloudflare service-binding "Invalid URL: [object Request]" trap - never hand-roll a `fetch(request)` passthrough for this.'
---

# @anbase/reverse-proxy

A generic, hexagonal reverse-proxy port: one `forward(request): Promise<Response>`
contract, three adapters. No product vocabulary anywhere - pure HTTP forwarding, usable
in any project.

See the `anbase` skill for how to install it and how to propose changes.

## What it exports

- `createFetchReverseProxy(target: string | URL, options?): ReverseProxyPort` - works
  anywhere with a global `fetch` (Bun, Node, Deno). `target`'s **origin** is used; any
  path component on `target` itself is ignored - the inbound request's own path and
  query always win. Mount under a base path via `resolveUrl` instead.
- `createNodeHttpReverseProxy(target: string | URL, options?): ReverseProxyPort`, from
  the `@anbase/reverse-proxy/node` subpath (the root entry stays free of `node:`
  imports) - forwards over `node:http`/`node:https`, which send the request's
  headers as given. Use it on Node when the forwarded request is a browser
  navigation: Node's global `fetch` (undici) overwrites `sec-fetch-mode` with `cors`
  on every request (`appendFetchMetadata` in undici's `lib/web/fetch/util.js`), so
  the backend sees a script call. better-auth then answers JSON
  (`{"redirect":true,"url":...}`) where it would redirect. Bun's `fetch` and Workers
  pass the header through, so `createFetchReverseProxy` is fine there. It never
  follows redirects: `redirectMode: "follow"` throws at construction. Options add
  `timeoutMs` (default 30000, `NODE_HTTP_REVERSE_PROXY_DEFAULTS.timeoutMs`), a
  time-to-first-response limit: the request is aborted when the backend has not
  started answering by then. A body the backend is still streaming is not cut off;
  the inbound request's own signal aborts it at any time. The request body is streamed with backpressure, the
  response body is pulled as it is read, and a backend that closes the connection
  before answering, or answers with a status or header a `Response` cannot hold,
  rejects the forward instead of hanging or throwing. The response
  body streams as received (still compressed when the backend compressed it), every
  `Set-Cookie` is kept, and a 204/304/HEAD response has no body. On Workers,
  `node:http` is a wrapper around `fetch` (needs `nodejs_compat` with a compatibility
  date of 2025-08-15 or later, developers.cloudflare.com/workers/runtime-apis/nodejs/http/).
- `createServiceBindingReverseProxy(binding: ServiceBindingFetcher, options?):
  ReverseProxyPort` - Cloudflare Workers only. No `target` parameter: a service binding
  is already bound to a specific Worker, so the forwarded URL defaults to the inbound
  request's own URL unchanged (the binding routes by binding, not by hostname).
  `ServiceBindingFetcher` is a **structural** type (`{ fetch(input, init): Promise<Response>
  }`) - a real Workers binding, or `@cloudflare/workers-types`' own `Fetcher`, satisfies
  it without this package depending on that types-only package.
- `REVERSE_PROXY_ADAPTERS` (`["fetch", "node-http", "service-binding"]`, type
  `ReverseProxyAdapter`) - the adapters this package ships, for a project that
  picks one from config; `REVERSE_PROXY_DEFAULTS` holds `redirectMode: "manual"`.
- `ReverseProxyOptions` - `redirectMode?: "manual" | "follow"` (default `"manual"`),
  `resolveUrl?: (request: Request) => string`, `additionalStrippedHeaders?: readonly
  string[]`.
- `stripHopByHopHeaders(headers, additionalStrippedHeaders?): Headers` - exported
  standalone; useful outside a full proxy. Both adapters apply it symmetrically -
  once to the outgoing request, once to the backend's response before it's returned
  (`stripResponseHopByHopHeaders(response, additionalStrippedHeaders?): Response`,
  also exported standalone) - since RFC 9110 §7.6.1/§5.1 apply to "a message," not
  just a request.
- `serviceBindingFetch(binding: ServiceBindingFetcher): BindingFetch` - a drop-in
  `fetch` (`(input, init?) => Promise<Response>`) that sends every call through a
  Cloudflare service binding. The binding receives a URL string plus a plain init,
  never a `Request`:

  | `init` field | What reaches the binding |
  |---|---|
  | `method`, `body` (streamed, `duplex: "half"`), `signal` | passed on |
  | `headers` | passed on without `Host` and the RFC 9110 hop-by-hop headers, so the bound Worker sees its own host |
  | `redirect` | passed on; `"manual"` when the call sets none |
  | `cache`, Next's `next`, and every other field | dropped, and never handed to a `Request` either: workerd throws `Unsupported cache mode` for `cache: "force-cache"` or `"default"`, so a call written for Next's fetch cache still works, uncached |

  A followed redirect is re-dispatched to the bound Worker, not the network, so a
  redirect to another origin would reach the wrong Worker; that is why the default is
  `"manual"`. Pass `redirect: "follow"` only for redirects that stay on the bound
  Worker.
- `buildForwardRequestInit`/`resolveForwardUrl` - the two shared helpers both adapters
  compose; exported for a consumer writing a third adapter (a queue worker, a test
  double) on the same correctness rules.

## Usage

```ts
import { createFetchReverseProxy } from "@anbase/reverse-proxy";

const proxy = createFetchReverseProxy("https://api.internal.example");

export async function GET(request: Request) {
  return proxy.forward(request); // same-origin from the caller's point of view
}
```

```ts
// A Next.js route handler on Node forwarding sign-in links the browser navigates to.
import { createNodeHttpReverseProxy } from "@anbase/reverse-proxy/node";

const proxy = createNodeHttpReverseProxy(process.env.API_ORIGIN ?? "http://localhost:8080");

export const GET = (request: Request) => proxy.forward(request);
```

```ts
import { createServiceBindingReverseProxy } from "@anbase/reverse-proxy";

export default {
  async fetch(request: Request, env: Env) {
    const proxy = createServiceBindingReverseProxy(env.API_SERVICE);
    return proxy.forward(request);
  },
};
```

```ts
import { serviceBindingFetch } from "@anbase/reverse-proxy";

// Server code on Workers calling another Worker bound as API: same URL as over
// the network, no public hop. Works as a library's fetcher option too.
const apiFetch = serviceBindingFetch(env.API);
const response = await apiFetch("https://api.example.com/api/me", {
  headers: { cookie: request.headers.get("cookie") ?? "" },
});
```

Forward the headers the API needs (the `cookie`), not the whole inbound
`headers()`: the rest describe the browser's request to the web Worker, not this
call.

Use `serviceBindingFetch` when your own code makes the call (SSR data reads, a
typed client's `fetcher`); use `createServiceBindingReverseProxy` when an inbound
request is forwarded as is. The CLI's `cloudflare-workers.apiBinding` answer
generates an `apiFetch` on it for a Next.js app on Workers (see `anbase-cli`,
"Service bindings between Workers").

## Extension points

Change what a forward does without forking the package or writing an
adapter. Reach for the lowest rung that works (the contract every package
follows is in the `anbase-extend` skill):

| Need | Rung | Use |
|---|---|---|
| Another transport (a queue, a test double) | adapter | any object with `forward(request)` is a `ReverseProxyPort` |
| Add or drop a header, refuse a path, log status codes | hook | `beforeForward`, `afterForward`, `onError` |
| Replace or wrap the forward (answer one path locally, retry once) | override | `forward`, which gets `next` |
| Ship a reusable bundle of the above | plugin | `plugins: [...]` |
| Anything else | eject | the `anbase-eject` skill |

`extendReverseProxyPort(port, extensions)` adds them around any
`ReverseProxyPort`, a project's own included. With no `extensions`, or ones
that add nothing, it returns `port` itself.

```ts
import { createFetchReverseProxy, extendReverseProxyPort } from "@anbase/reverse-proxy";

class ForwardRefusedError extends Error {
  readonly code = "FORWARD_REFUSED";
}

// A raw `pathname.startsWith(...)` check is bypassed by percent-encoding
// (/%69nternal/), case, or a doubled leading slash (//internal/) - normalize
// first, and fail closed on an undecodable path, for any refuse-by-path hook.
function isInternalPath(url: string): boolean {
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(url).pathname);
  } catch {
    return true;
  }
  return pathname.toLowerCase().replace(/\/+/g, "/").startsWith("/internal/");
}

const proxy = extendReverseProxyPort(createFetchReverseProxy(apiOrigin), {
  hooks: {
    beforeForward: (request) => {
      if (isInternalPath(request.url)) throw new ForwardRefusedError();
      const headers = new Headers(request.headers);
      headers.set("x-forwarded-by", "web");
      return new Request(request, { headers });
    },
    afterForward: (response, { input }) => metrics.status(new URL(input.url).pathname, response.status),
  },
});
```

| Point | Kind | Signature | Default | Effect |
|---|---|---|---|---|
| `beforeForward` | hook | `(request: Request, context) => Request \| void` | none | runs before the forward; return a replacement request, nothing to keep it, or throw a coded error to refuse |
| `afterForward` | hook | `(response: Response, event: { input: Request }) => void` | none | runs after the backend answered; observes only, its return is ignored |
| `onError` | hook | `(error, event: { op: "forward", phase: "before" \| "operation", input }) => void` | none | sees every failed forward, a refusing `beforeForward` included; the original error is rethrown after it |
| `forward` | override | `(request, next) => Response` | the adapter's `forward` | replaces the forward; `next(request)` runs the adapter (or the override before this one) |

The hook context is empty: hooks see the request and response, never the
adapter's settings. Plugins (`ReverseProxyPlugin`: `id`, optional
`requires`, `hooks`, `overrides`) run in list order before the caller's own
hooks; the caller's own `forward` override is outermost. Errors carry a
stable `code` (`HOOK_FAILED`, with `operationCompleted: true` when an
`afterForward` hook threw after the backend answered; `PLUGIN_DUPLICATE`,
`PLUGIN_REQUIRES`, `INVALID_PLUGIN_ID` and `UNKNOWN_EXTENSION_POINT` when
the port is built). Exported for listing them: `REVERSE_PROXY_HOOK_POINTS`,
`REVERSE_PROXY_OVERRIDE_POINTS`, `REVERSE_PROXY_OPERATIONS` and
`REVERSE_PROXY_EXTENSION_POINTS`.

Adopting it: `bun update @anbase/reverse-proxy`; `@anbase/extend` comes with
it as a peer dependency. Nothing changes until something passes extensions.

Gotchas:

- The adapter still strips `Host` and the hop-by-hop headers from whatever
  request `beforeForward` returns, so a hook cannot smuggle `connection` or
  `transfer-encoding` through.
- Never read `request.body` or `response.body` in a hook: each is a stream
  read once, and the forward (or the caller) needs it. Build a new
  `Request` with the same body instead, as above.
- `resolveUrl` (an option of every adapter) predates this contract and stays.
- `REVERSE_PROXY_EXTENSION_POINTS`'s `options.defaults` names only
  `REVERSE_PROXY_DEFAULTS`: `check:extensions` reads only the root
  `dist/index.js`, and `createNodeHttpReverseProxy`'s own
  `NODE_HTTP_REVERSE_PROXY_DEFAULTS` (`timeoutMs`) is exported only from
  `@anbase/reverse-proxy/node` to keep `node:http` out of the root bundle.
  It exists and is overridable the same way; look there, not in the root
  declaration, for that adapter's defaults.

## Why `redirect: "manual"` is the default

A `fetch()`-style call defaults to `redirect: "follow"`, which resolves any 3xx the
backend returns *inside* the proxy call and forwards every header - credentials
included - to the redirect target, even cross-origin
(developers.cloudflare.com/workers/runtime-apis/request/). The original caller never
sees the real 3xx and can't act on it, which is wrong for a transparent proxy. Pass
`redirectMode: "follow"` only when the proxy itself, not the original caller, should
resolve the redirect.

## `Trailer` is deliberately NOT stripped - a real footgun

Several secondary sources (including MDN's own "Connection" header page, which cites
the wrong RFC number for it) list `Trailer` as a hop-by-hop header. It is not, per RFC
9110 §7.6.1's own removal list (`Proxy-Connection`, `Keep-Alive`, `TE`,
`Transfer-Encoding`, `Upgrade` - verified directly against the RFC's current text, not
a secondary summary) - `Trailer` (§6.6.2) is end-to-end metadata describing trailer
fields still to come. `stripHopByHopHeaders` does not strip it. If you're re-deriving
this list from a blog post or an old "hop-by-hop headers" reference table, check it
against RFC 9110 directly - the RFC 2616-era convention several of them repeat is
outdated here.

## The `duplex: "half"` gap

Streaming a request body (`body: ReadableStream`) is a WHATWG Fetch spec requirement
to also set `duplex: "half"` - not a Cloudflare/undici-specific quirk, though runtimes
enforce it with different strictness. As of this writing, `duplex` is absent from both
the installed TypeScript's `lib.dom.d.ts` `RequestInit` and from `bun-types`' own
`RequestInit`/`BunFetchRequestInit` - `buildForwardRequestInit` returns
`RequestInit & { duplex?: "half" }` to cover the gap; don't strip that
intersection type when you consume it.

## Never pass the original `Request` object to a service binding

A framework-wrapped `Request` (a `Proxy`, not a native same-realm `Request`) passed
directly to a Cloudflare service binding's `fetch()` throws `"Invalid URL: [object
Request]"` - open upstream, `cloudflare/workerd#6700`, unresolved as of this writing
(the maintainers disagree on whether it's inherent to native `fetch()` or a bug).
`resolveForwardUrl`/`buildForwardRequestInit` always produce a URL string plus a plain
`RequestInit`, never the original request - this sidesteps it regardless of how that
thread settles. Don't reach past this package's adapters to call `binding.fetch(request)`
directly.

## `@anbase/egress` is a different concern - pair, don't duplicate

`@anbase/egress` (SSRF-safe address resolution) doesn't overlap with this package - it
classifies and resolves an address, it doesn't wrap `fetch` or open a socket. This
port's own `target`/binding is a fixed, operator-configured backend, so there's no SSRF
surface here by default. Reach for `@anbase/egress` only if a consumer's own `resolveUrl`
computes the forward target from request-controlled data - that's the one shape where
an attacker could steer the destination, and it's the consumer's `resolveUrl` closure
that would need the guard, not this package.

## Out of scope

- The OpenNext-on-Cloudflare-Workers URL-rewrite quirk (a route handler's `request.url`
  can read back as the bare origin for some requests; recoverable from an
  `x-opennext-initial-url` header when present). Belongs in `@anbase/next`, composed in
  via `resolveUrl` - not built here, and `@anbase/next` doesn't have it yet either.
- `X-Forwarded-*`/`Forwarded` (RFC 7239) header injection - a caller decision informed by
  what's downstream (better-auth, for one, only consults these under specific opt-in
  conditions), not this port's to make unilaterally.
- Device/target selection logic, load balancing, circuit breaking - this is one binding
  or one target, forwarded correctly. A router in front of several is a different
  package.

## Common mistakes

| Mistake | Fix |
|---|---|
| Hand-rolling `new Request(url, { method, headers, body })` for a proxy | Silently drops `signal` if not threaded through explicitly, and buffers the whole body via `.arrayBuffer()` if not careful - use `buildForwardRequestInit`, which threads `signal` and streams `body` |
| Constructing a request with a body for GET/HEAD | Invalid per the Fetch spec. `buildForwardRequestInit` already omits `body`/`duplex` for both methods |
| Assuming `redirect: "follow"` is safe for a transparent proxy | It resolves the 3xx and forwards credentials to the redirect target inside the proxy call - the original caller never sees the real redirect. `"manual"` (the default here) is correct for a transparent proxy |
| Passing `env.MY_BINDING.fetch(request)` directly on Cloudflare | Throws `"Invalid URL: [object Request]"` when the framework's `Request` is a `Proxy`. Use `createServiceBindingReverseProxy`, which never passes the original request object |
| Stripping `Trailer` alongside the real hop-by-hop set | It's end-to-end metadata, not hop-by-hop - see the dedicated section above |
| Forwarding a browser navigation with `createFetchReverseProxy` on Node | Node's `fetch` sends `sec-fetch-mode: cors` whatever the inbound request had, so a backend that branches on it (better-auth's redirects) answers as to a script. Use `createNodeHttpReverseProxy` from `@anbase/reverse-proxy/node` there |
| Assuming hop-by-hop stripping only matters on the way in | RFC 9110 §7.6.1/§5.1 apply to "a message," not just a request - a backend's `Connection`/`Keep-Alive` response headers leak straight through `fetch()`/a service binding otherwise. Both adapters already strip the response too |

## Don't hand-roll this

Don't write a per-project `fetch(request)` passthrough for a reverse proxy - it looks
like a five-line wrapper and is actually RFC-correct header stripping, spec-correct
redirect/streaming handling, and a Cloudflare-specific object-identity trap, all
checked against the RFCs and Cloudflare's docs here.
