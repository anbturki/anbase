# @anbase/version-gate

Semver-shaped version comparison, plus a caller-keyed
minimum/recommended-version requirement type - for telling a stale client to
upgrade, gated server-side. Pairs with `@anbase/elysia`'s `versionGateGuard`
for the actual enforcement; this package is the portable primitive underneath
it.

Part of [anbase](../../README.md). Zero business logic: see the boundary check
at `tools/boundary/`.

## Usage

```ts
import { checkVersion, compareVersions, parseVersion } from "@anbase/version-gate";

parseVersion("1.4.2"); // { major: 1, minor: 4, patch: 2 }
parseVersion("1.4.2-beta.1"); // null - pre-release/build metadata isn't this shape

compareVersions("1.4.2", "1.5.0"); // -1
compareVersions("1.4.2", "not-a-version"); // null - not "equal", "not comparable"

checkVersion("1.4.2", { minimumVersion: "1.5.0", recommendedVersion: "1.6.0" });
// { belowMinimum: true, belowRecommended: true }
```

Deliberately narrow to `major.minor.patch` - no semver ranges, pre-release, or
build-metadata tags. Every mobile app store version this was checked against
ships that exact shape.

## `VersionRequirement`

```ts
interface VersionRequirement {
  minimumVersion?: string;
  recommendedVersion?: string;
  meta?: Readonly<Record<string, JsonValue>>;
}
```

Resolved per a **caller-supplied key** - a platform string, a client id,
whatever the consumer's own topology is. This package has no opinion on what
that key looks like or where it comes from; `@anbase/elysia`'s guard reads it
from a request header. `meta` is a deliberately opaque JSON bag: put an update
link (an App Store URL, a download page, a `Linking.openURL` target) in it,
since that's always product-specific.

## Fails open, never closed

`checkVersion` reports `false` for both flags when the client version string
doesn't parse, rather than throwing - a malformed version header is exactly
the input a gate must not crash a request over. `compareVersions` returns
`null` in the same situation, distinct from `0`/`-1`/`1`, so a caller can tell
"not comparable" apart from a real ordering.

## What this package does not do

- Read the client's own installed version - that's always consumer-side
  (`react-native-device-info` or equivalent).
- Render any UI or banner.
- Enforce anything itself - see `@anbase/elysia`'s `versionGateGuard` for the
  actual server-side block.
