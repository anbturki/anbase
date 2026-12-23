# @anbase/banner

A human-readable startup block for `docker compose up` - renders aligned
label/value lines, drops any row whose value is absent, and redacts a
password on any value that is a URL, all before it reaches stdout.

Part of [anbase](../../README.md). Zero business logic: see the boundary
check at `tools/boundary/`.

## Usage

```ts
import { printBanner } from "@anbase/banner";

if (isDev) {
  printBanner("shop (api)", [
    { label: "api", value: "http://localhost:3700" },
    { label: "postgres", value: env.DATABASE_URL },
    { label: "redis", value: env.REDIS_URL }, // undefined -> no row at all
  ]);
}
```

`renderBanner(title, entries): string` is the pure half - it never prints,
which is what makes the row set assertable. `printBanner` is the thin writer
on top of it, defaulting to `console.log` but taking an injectable `write` for
testing.

**Redaction is built in, not a per-call-site opt-in.** Every entry's value is
passed through `redactIfUrl`: a value that parses as a URL has its password
blanked; anything else (a port, an environment name, a boolean) passes
through unchanged rather than failing closed - `redactUrl`'s own
`[unparseable]` fallback is for when a caller already knows a value should be
a URL, which isn't true of most banner rows. Call `redactUrl` directly only
when you need that stricter, fail-closed behavior outside a banner row.

**An entry with `value: undefined` renders no row at all**, never a labelled
blank - so an optional row costs one entry in the array, not a ternary around
it.

This package has no opinion on which rows exist or what they're called -
`label`/`value` pairs are the caller's own vocabulary.
