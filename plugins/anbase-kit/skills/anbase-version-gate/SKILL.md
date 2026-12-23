---
name: anbase-version-gate
description: Use `@anbase/version-gate` to compare `major.minor.patch` client versions and represent a per-platform minimum/recommended-version requirement, in any Bun/TypeScript service. Load when asked to "block an old app version", "minimum supported client version", "version gate", "compare app versions", "force update", or before hand-writing a version comparator or a "which client is too old" check - pairs with `@anbase/elysia`'s `versionGateGuard` for the actual server-side enforcement (see the `anbase-elysia` skill's "Version gating" section for that half).
---

# @anbase/version-gate

Semver-shaped version comparison, plus a caller-keyed minimum/recommended-version
requirement type - for telling a stale client to upgrade, gated server-side.
Zero business logic - see the `anbase` skill for install/proposal process.

## What it exports

From `src/index.ts`:

- `parseVersion(raw: string): ParsedVersion | null` - `ParsedVersion = {
  major, minor, patch }` (all `number`). Deliberately narrow to plain
  `major.minor.patch` - no semver ranges, no pre-release/build metadata
  (`1.2.3-beta.1` and `1.2.3+build.5` both return `null`). Every mobile app
  store version checked against this shape ships exactly this format.
- `compareVersions(a: string, b: string): number | null` - the usual
  negative/zero/positive ordering, but `null` when either side fails to
  parse - distinct from `0`, since "not comparable" and "equal" call for
  opposite responses (pass through vs. block).
- `VersionRequirement = { minimumVersion?: string; recommendedVersion?:
  string; meta?: Readonly<Record<string, JsonValue>> }` - resolved per a
  **caller-supplied key** (a platform string, a client id - this package has
  no opinion on what the key is or where it comes from). `meta` is a
  deliberately opaque JSON bag for a caller's own update link (an App Store
  URL, a download page, a `Linking.openURL` target).
- `checkVersion(clientVersion: string, requirement: VersionRequirement):
  VersionCheckResult` - `VersionCheckResult = { belowMinimum: boolean;
  belowRecommended: boolean }`. Fails open: an unparseable `clientVersion`
  yields `{ false, false }`, never a thrown error.

## Fails open, never closed - this is load-bearing

`checkVersion`/`compareVersions` never throw on a malformed version string.
A version-gating check that crashes a request over a header it doesn't like
the shape of turns a client bug into an outage for that client - the
package's whole job is to make the *safe* answer ("don't block") the default
one whenever it cannot resolve with confidence. `@anbase/elysia`'s
`versionGateGuard` relies on exactly this: no platform/version header
present, an unrecognized platform key, or an unparseable version string all
pass a request through untouched, and only a version `checkVersion` confirms
is `belowMinimum` gets blocked.

## Usage

From the package's own `README.md` and tests:

```ts
import { checkVersion, compareVersions, parseVersion } from "@anbase/version-gate";

parseVersion("1.4.2"); // { major: 1, minor: 4, patch: 2 }
parseVersion("1.4.2-beta.1"); // null

compareVersions("1.4.2", "1.5.0"); // negative
compareVersions("1.4.2", "not-a-version"); // null

checkVersion("1.4.2", { minimumVersion: "1.5.0", recommendedVersion: "1.6.0" });
// { belowMinimum: true, belowRecommended: true }
```

For the actual server-side enforcement over Elysia, see `@anbase/elysia`'s
`versionGateGuard` (the `anbase-elysia` skill's "Version gating" section) -
this package only supplies the comparator and the requirement type it reads.

## Common mistakes

| Mistake | Fix |
|---|---|
| Treating `compareVersions(a, b) === 0` as "not comparable" | `0` means genuinely equal; `null` means one side failed to parse. Check `=== null` explicitly before trusting the ordering |
| Hand-rolling a semver range parser here | This package is deliberately narrow to `major.minor.patch` - if a project needs real ranges/pre-release tags, that's a different, heavier dependency, not an extension of this one |
| Hardcoding platform keys (`"ios" \| "android"`) as a closed set inside a shared lookup helper | `VersionRequirement` is resolved per a caller-supplied key with no assumed set - naming a product's own platform list in a shared package is how a framework starts leaking product vocabulary |
| Expecting `checkVersion` to throw on a garbage `clientVersion` | It fails open on purpose (`{ belowMinimum: false, belowRecommended: false }`) - a malformed version header must never crash a request |
| Building a version-gate HTTP guard from scratch instead of pairing this with `@anbase/elysia`'s `versionGateGuard` | The Elysia wiring (headers, the macro opt-in, the `ForbiddenError` mapping) already exists - see the `anbase-elysia` skill |

## Don't hand-roll this

Skip writing your own `major.minor.patch` comparator or a bespoke
"is this client too old" check - `parseVersion`/`compareVersions` already
handle the parsing and ordering, and fail open the same way every time,
which a one-off version-string split usually doesn't bother to get right.
