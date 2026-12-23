---
name: anbase-slug
description: Use when deriving a URL-safe or DNS-label-safe slug from an operator-typed display name (a project, tenant, or subdomain name), when two operators could plausibly type the same display name and the resulting slug needs to stay unique without a database round-trip, or when asking "how do we slugify a name" - @anbase/slug's slugify normalizes accented/Unicode input to a DNS-label-safe string and generateSlug appends a random suffix for collision avoidance, and must be used instead of hand-rolling a slug regex or a homegrown random-suffix generator.
---

# @anbase/slug

DNS-label-safe slug generation from an operator-typed display name.

See the `anbase` skill for how to install it and how to propose changes.

## What it exports

From `src/index.ts`:

- `slugify(name: string, maxLength?: number): string` - defaults `maxLength` to `DNS_LABEL_MAX_LENGTH` (63, RFC 1035's single-label limit).
- `generateSlug(name: string): string` - `slugify(name)` plus a random 6-character base36 suffix, always within the DNS label limit.
- `DNS_LABEL_MAX_LENGTH` = `63`.

## Usage

`slugify` NFKD-normalizes and strips combining marks before collapsing to hyphens, so accented letters fold to their base letter instead of each becoming its own hyphen-separated run (from `tests/slugify.test.ts`):

```ts
import { slugify } from "@anbase/slug";

slugify("Café Über"); // "cafe-uber", not "cafe-u-ber"
slugify("Acme   Inc."); // "acme-inc"
slugify("!!!"); // "untitled" - fallback when nothing survives
```

Truncation to `maxLength` never leaves a trailing separator, and a caller can pass a smaller `maxLength` to leave room for something appended afterward:

```ts
slugify("a".repeat(100)).length; // 63
slugify("abcdefgh", 4); // "abcd"
```

`generateSlug` is what a "create a project/tenant from this display name" flow should call directly - it already reserves room for its own suffix, so the total never exceeds the DNS label limit (from `tests/generate-slug.test.ts`):

```ts
import { generateSlug } from "@anbase/slug";

generateSlug("Acme Inc"); // e.g. "acme-inc-4f9k2p"
generateSlug("Acme Inc"); // a different suffix each call - collision avoidance without a DB round-trip
```

The suffix is drawn from `node:crypto`'s `randomInt`, a CSPRNG with its own internal rejection sampling - not a hand-rolled `Math.random()` or manual `getRandomValues` + modulo.

## Common mistakes

| Mistake | Fix |
|---|---|
| Writing a slug regex (`name.toLowerCase().replace(/[^a-z0-9]+/g, "-")`) directly on a display name | Use `slugify` - a plain regex leaves each accented character as its own hyphen-separated remnant instead of folding it to its base letter |
| Truncating a slug to a length limit with `.slice()` after the fact | Pass `maxLength` to `slugify` itself - it strips a trailing separator left by the cut, a bare `.slice()` doesn't |
| Appending a random suffix with `Math.random().toString(36)` | Use `generateSlug`, or `node:crypto`'s `randomInt` directly - `Math.random()` is not cryptographically strong and its base36 tail isn't uniformly distributed per character |
| Assuming `slugify` can return an empty string | It falls back to `"untitled"` when nothing survives (e.g. an all-punctuation input) - a caller never has to guard against `""` |

## Don't hand-roll this

Don't write a per-project slug regex or a bespoke random-suffix generator for
subdomain/slug uniqueness - `@anbase/slug` is the single source for both
across every project that derives a URL or DNS label from a user-typed name.
