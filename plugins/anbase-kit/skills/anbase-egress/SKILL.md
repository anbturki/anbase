---
name: anbase-egress
description: SSRF (Server-Side Request Forgery) prevention primitive - classify and resolve an outbound network address before a service dials it. Reach for this any time a service makes an outbound HTTP request to a URL or hostname supplied, directly or indirectly, by a user or an external system - a webhook target, a user-configured integration URL, a callback URL, a "fetch this image/link" feature, an outbound proxy. Covers assertAllowedScheme (rejects file:/gopher:/etc, only http/https), classifyAddress (loopback/private/link_local incl. cloud metadata 169.254.169.254/shared_address_space/unique_local/multicast/reserved/public, with IPv4-mapped and NAT64 IPv6 unwrapping), isAllowedByPolicy (public_only vs any), and resolveEgressAddress (DNS-resolves a hostname and returns one policy-approved, pinned address). This package only classifies and resolves - it does NOT proxy, does NOT wrap fetch, and enforces nothing at the network layer; the caller MUST connect to the exact resolved address it returns, never re-resolve the hostname, or the DNS-rebinding race this package exists to close reopens.
---

# @anbase/egress

An SSRF-safe outbound-address guard: classify an IP, resolve a hostname to
a policy-approved address, pinned against DNS-rebinding.

See the `anbase` skill for how to install it and how to propose changes.

## What this defends against

Server-Side Request Forgery: a service that accepts a URL or hostname from
outside (a webhook target, a fetched image, an outbound integration call)
and dials it on the service's own network, where internal admin panels,
databases, and cloud metadata endpoints (`169.254.169.254`) are reachable
but the outside world was never meant to reach them. `resolveEgressAddress`
classifies every candidate address before a caller connects to it, and
returns the address to connect to directly so a second DNS lookup can't
answer differently than the one that was checked (DNS rebinding).

## What this does NOT do - read before wiring it in

**This package is the classification/resolution primitive only.** It does
not open a socket, does not wrap `fetch`, and is not a network-level
enforcement point. A caller must use the returned `address` to connect
directly. **Calling this package for a "check" and then handing the
original hostname to a normal HTTP client (which re-resolves DNS on its
own) defeats the entire purpose** - that re-resolution is exactly the
DNS-rebinding race this package exists to close: the name can legitimately
answer with a public IP on the check and a private/metadata IP a moment
later. Keep `hostname` only for TLS SNI / the `Host` header after
resolving; never re-resolve it.

## What it exports (`src/index.ts`)

- `url-scheme.ts` - `ALLOWED_URL_SCHEMES` (`["http", "https"]` as const),
  `AllowedUrlScheme`, `assertAllowedScheme(url)`
- `classify-address.ts` - `ADDRESS_CLASSES` (as const array, see table
  below), `AddressClass`, `classifyAddress(ip)`, `InvalidAddressError`
- `address-policy.ts` - `ADDRESS_POLICIES` (`["public_only", "any"]` as
  const), `AddressPolicy`, `isAllowedByPolicy(addressClass, policy)`
- `resolve-address.ts` - `EgressBlockedError`, `ResolvedAddress`
  (`{ address, addressClass }`), `Lookup` type (injectable DNS lookup for
  tests), `RESOLUTION_MODES` (`["first_allowed", "all_allowed"]` as const),
  `ResolveEgressOptions` (`{ lookup?, mode? }`), and
  `resolveEgressAddress(hostname, policy, options?)`. Lookup entries that are
  not IP addresses are skipped - workerd's resolver lists a CNAME's target
  name among the addresses (cloudflare/workerd#6886) - and a hostname left
  with none is blocked. `first_allowed` (default) returns the first allowed
  address for a caller that pins it; `all_allowed` blocks the hostname if
  any answer is disallowed and is **required when the caller cannot pin the
  address**: a Cloudflare Workers `fetch` only accepts URLs, so the real
  connection may resolve to any answer. Pair it there with
  `redirect: "manual"` and a re-check per hop, and the
  `global_fetch_strictly_public` compatibility flag.

One file per concern; `resolveEgressAddress` composes the other three.

### Address classes

| Class | Meaning |
|---|---|
| `loopback` | `127.0.0.0/8`, `::1` |
| `private` | RFC 1918 (`10/8`, `172.16/12`, `192.168/16`) |
| `link_local` | RFC 3927 `169.254.0.0/16`, RFC 4291 `fe80::/10` - includes the cloud metadata address `169.254.169.254` |
| `shared_address_space` | RFC 6598 `100.64.0.0/10` (carrier-grade NAT) |
| `unique_local` | RFC 4193 `fc00::/7` |
| `multicast` | `224.0.0.0/4`, `ff00::/8` |
| `reserved` | Not globally routable but not covered above: `0.0.0.0/8`, RFC 5737/3849 documentation ranges, RFC 2544 benchmarking, RFC 1112 `240.0.0.0/4`, the unspecified address |
| `public` | Everything else |

An IPv4 address embedded in an IPv6 literal (IPv4-mapped, RFC 4291; NAT64,
RFC 6052) is classified as the embedded IPv4 address, not as `public` - an
attacker can hide a private address behind an otherwise-ordinary-looking
IPv6 literal.

`public_only` (deny-by-default) allows only `public`. `any` is an explicit
opt-out for a caller that legitimately needs to reach internal
infrastructure.

## Usage

```ts
import { resolveEgressAddress, assertAllowedScheme, EgressBlockedError } from "@anbase/egress";

const url = new URL(userSuppliedUrl);
assertAllowedScheme(url); // rejects file:, gopher:, etc.

const resolved = await resolveEgressAddress(url.hostname, "public_only");
// connect to `resolved.address` directly; keep url.hostname only for
// TLS SNI / the Host header - never re-resolve the hostname again.
```

`resolveEgressAddress` skips DNS entirely when `hostname` is already an IP
literal - it classifies and checks the literal directly. When it's a
hostname, it calls `lookup` (defaults to `dns.lookup(hostname, { all:
true })`) and returns the first result whose class is allowed by policy,
or throws `EgressBlockedError` if every result is blocked (or DNS returned
zero results).

`classifyAddress` and `isAllowedByPolicy` are exported separately for
callers that already have an address in hand and don't need DNS
resolution, e.g.:

```ts
import { classifyAddress, isAllowedByPolicy } from "@anbase/egress";

const addressClass = classifyAddress("169.254.169.254"); // "link_local"
isAllowedByPolicy(addressClass, "public_only"); // false
```

Tests inject a fake `Lookup` (from `resolve-address.ts`) instead of hitting
real DNS - see `tests/resolve-address.test.ts` for the pattern, e.g. a
lookup returning a mix of `10.0.0.1` and `8.8.8.8` where
`resolveEgressAddress` correctly picks the public one under `public_only`.

## Common mistakes

| Mistake | Why it's wrong |
|---|---|
| Calling `resolveEgressAddress` then passing the original `hostname` (not `resolved.address`) to `fetch`/your HTTP client | Reopens the DNS-rebinding race - the client's own DNS resolution can return a different, unchecked address. Connect to `resolved.address`; use `hostname` only for SNI/Host header |
| Treating this package as a proxy or a `fetch` replacement | It does no networking at all - it's a pure classify+resolve function. The actual outbound connection, timeout, redirect handling, etc. is entirely the caller's responsibility |
| Skipping `assertAllowedScheme` because "the hostname check covers it" | A `file:`/`gopher:` URL has no meaningful hostname resolution to block - scheme and address checks are independent layers, both required |
| Not re-validating on every redirect a fetched response returns | `resolveEgressAddress` only validates the address you pass it once - if the caller's HTTP client follows redirects, each redirect target is a fresh, unvalidated URL that needs its own `assertAllowedScheme` + `resolveEgressAddress` pass |
| Using `"any"` policy by default "to be safe during development" | `"any"` is the explicit SSRF-prevention opt-out, not a permissive default - `"public_only"` is the deny-by-default policy for anything touching an externally-supplied URL |
| Assuming an IPv6 literal that isn't obviously `10.x`/`192.168.x` is safe | Check `classifyAddress` on it - IPv4-mapped (`::ffff:10.0.0.1`) and NAT64 literals can smuggle a private/metadata address inside a public-looking IPv6 string |

## Don't hand-roll this

Replaces a hand-written CIDR/private-range check (the RFC 1918 / RFC 3927 /
RFC 6598 / cloud-metadata-address blocklist, plus the IPv4-in-IPv6
unwrapping attackers rely on to bypass a naive check) and a hand-rolled
"resolve once, connect once" DNS-rebinding guard - both easy to get
subtly wrong (missing a reserved range, forgetting the IPv6-embedded-IPv4
case, or re-resolving DNS after the check).
