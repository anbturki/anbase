# @anbase/egress

An SSRF-safe outbound-address guard: classify an IP, resolve a hostname to a
policy-approved address, pinned against DNS-rebinding.

Part of [anbase](../../README.md). Zero business logic: see the boundary
check at `tools/boundary/`.

## What this defends against

Server-Side Request Forgery: a service that accepts a URL or hostname from
outside (a webhook target, a fetched image, an outbound integration call) and
dials it on the service's own network, where internal admin panels, databases,
and cloud metadata endpoints (`169.254.169.254`) are reachable but the outside
world was never meant to reach them. `resolveEgressAddress` classifies every
candidate address before a caller connects to it, and returns the address to
connect to directly so a second DNS lookup can't answer differently than the
one that was checked (DNS rebinding).

## What this does NOT do

This package is the classification/resolution primitive only - it does not
open a socket, does not wrap `fetch`, and is not a network-level enforcement
point. A caller still has to use the returned `address` to connect. A full
outbound-proxy enforcement layer built on this primitive is a documented
follow-up, not part of this package.

## Usage

```ts
import { resolveEgressAddress, assertAllowedScheme, EgressBlockedError } from "@anbase/egress";

const url = new URL(userSuppliedUrl);
assertAllowedScheme(url); // rejects file:, gopher:, etc.

const resolved = await resolveEgressAddress(url.hostname, "public_only");
// connect to `resolved.address` directly; keep url.hostname only for
// TLS SNI / the Host header - never re-resolve the hostname again.
```

`classifyAddress` and `isAllowedByPolicy` are exported separately for callers
that already have an address in hand and don't need DNS resolution.

## Address classes

| Class | Meaning |
|---|---|
| `loopback` | `127.0.0.0/8`, `::1` |
| `private` | RFC 1918 (`10/8`, `172.16/12`, `192.168/16`) |
| `link_local` | RFC 3927 `169.254.0.0/16`, RFC 4291 `fe80::/10` - includes the cloud metadata address `169.254.169.254` |
| `shared_address_space` | RFC 6598 `100.64.0.0/10` (carrier-grade NAT) |
| `unique_local` | RFC 4193 `fc00::/7` |
| `multicast` | `224.0.0.0/4`, `ff00::/8` |
| `reserved` | Not globally routable but not covered above: `0.0.0.0/8`, the RFC 5737/3849 documentation ranges, RFC 2544 benchmarking, RFC 1112 `240.0.0.0/4`, the unspecified address |
| `public` | Everything else |

An IPv4 address embedded in an IPv6 literal (IPv4-mapped, RFC 4291; NAT64,
RFC 6052) is classified as the embedded IPv4 address, not as `public` - an
attacker can hide a private address behind an otherwise-ordinary-looking IPv6
literal.

## Policies

`public_only` (deny-by-default) allows only `public`. `any` is an explicit
opt-out for a caller that legitimately needs to reach internal
infrastructure.
