---
name: anbase-banner
description: Use when a Bun/Docker service needs a human-readable startup block for `docker compose up` output ("startup banner", "boot banner", "print where things are running"), or when a service is about to print a datastore connection string (`DATABASE_URL`, a Redis URL) to stdout and needs its password stripped first - @anbase/banner's printBanner/renderBanner align label/value lines into a plain-text block, drop any row whose value is absent, and redact a connection string's password automatically, and must be used instead of hand-rolling either, since a hand-rolled banner is exactly how a raw `user:password@host` URL has reached a container log collector before.
---

# @anbase/banner

A human-readable startup block for `docker compose up` - renders aligned
label/value lines, drops any row whose value is absent, and redacts a
password on any value that is a URL, all built in rather than left to each
call site.

See the `anbase` skill for how to install it and how to propose changes.

## What it exports

From `src/index.ts`:

- `renderBanner(title: string, entries: readonly BannerEntry[]): string` -
  pure, returns the block; never prints. `BannerEntry = { label: string;
  value: string | undefined }`.
- `printBanner(title, entries, write?: (output: string) => void): void` - the
  thin writer on top of `renderBanner`; `write` defaults to `console.log` and
  is injectable for testing.
- `redactUrl(raw: string): string` - a connection string with its password
  removed; `"[unparseable]"` if `raw` isn't a valid URL at all. Fails closed -
  use this when you already know a value is supposed to be a URL and want
  that guarantee enforced.
- `redactIfUrl(value: string): string` - what `renderBanner` calls on every
  entry automatically. Passes a non-URL value through unchanged (a port, an
  environment name, a boolean) rather than failing it closed, since most
  banner rows aren't URLs at all.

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

Note `env.DATABASE_URL` is passed **unredacted** - `renderBanner` redacts it
internally. Two deliberate design choices, both because a banner is printed
once at boot and then never looked at again - exactly the code that quietly
ships a credential or a labelled blank if nobody double-checks it:

- **Redaction is built in, not a per-call-site opt-in.** An earlier version
  of this package left redaction to the caller (`redactUrl(env.DATABASE_URL)`
  before passing it in) - that is precisely the "a caller who forgets is the
  failure" shape the package exists to remove. `renderBanner` now calls
  `redactIfUrl` on every value itself.
- **An entry with `value: undefined` renders no row at all**, never a
  labelled blank - so an optional row costs one array entry, not a ternary
  wrapped around the entries array.
- **`renderBanner` stays pure; `printBanner` is the separate, thin writer.**
  The pure half is what makes a row set assertable in tests without a real
  stdout. Gate the call on an environment yourself (`isDev`, typically) -
  production log collectors don't want ASCII art.

`renderBanner`'s column width is derived from the longest label passed in,
not a fixed constant - a label the caller didn't anticipate the length of
still aligns instead of breaking the column.

## Common mistakes

| Mistake | Fix |
|---|---|
| Calling `redactUrl(env.DATABASE_URL)` before passing it to `renderBanner`/`printBanner` | Don't - pass the raw value. Redaction now happens automatically inside `renderBanner`; redacting it yourself first is harmless but redundant, and copying that pattern from an old example is how the per-call-site footgun this package removed comes back |
| Filtering out an unset optional entry (`REDIS_URL ? [{ label: "redis", value: REDIS_URL }] : []`) before calling `renderBanner` | Pass `{ label: "redis", value: env.REDIS_URL }` directly - `value: undefined` already renders no row. The manual ternary is what used to make the "labelled blank" bug possible |
| Hand-rolling a banner with a regex to strip the password (`url.replace(/:[^:@]+@/, "@")`) | Just pass the raw value into `renderBanner`/`printBanner` - `redactIfUrl` already handles it, using `new URL()`'s own parser rather than a regex that has to re-derive the edge cases |
| Calling `renderBanner`/`printBanner` unconditionally, or piping the block through the structured `Logger` | It's a plain-text block for the person who ran `docker compose up`, not a log line - gate the call on `isDev` yourself; `@anbase/logger`'s own docs list banners as the sanctioned exception to "never call `console.*`" |
| Hardcoding a label column width | `renderBanner` already aligns to the longest label in the entries passed - don't pad labels yourself before calling it |
| Calling `redactUrl` (not `redactIfUrl`) on a banner value that might not be a URL | `redactUrl` fails closed to `"[unparseable]"` for anything that isn't a URL, which corrupts a port number, an environment name, or any other non-URL row | Use `redactIfUrl` (what `renderBanner` already calls internally) whenever a value might not be a URL |

## Don't hand-roll this

Don't write a per-project startup-block renderer, a bespoke
connection-string redaction regex, or your own undefined-row filtering -
`@anbase/banner` is the single source for all three, and both the redaction
and the filtering being built into `renderBanner` itself removes a foot-gun
every hand-rolled version otherwise has to remember on its own, every time.
