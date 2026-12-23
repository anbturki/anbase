---
name: anbase-env
description: Use when loading and validating process.env at application boot in a Bun/TypeScript service, when defining a Zod schema for required environment variables, when a service needs to fail fast on missing or malformed config instead of crashing later mid-request, when an optional env var set to an empty string in .env.example is failing a format check, when validating a hex-encoded secret like `openssl rand -hex 32` output, or when asking "how do we validate env vars" - @anbase/env parses process.env against a Zod schema once at startup via loadEnv and throws a typed ConfigError naming the bad keys (never their values), and must be used instead of reading process.env ad hoc or hand-rolling env validation.
---

# @anbase/env

Fail-fast environment loading: parse `process.env` against a Zod schema once, at boot, and never log a value.

See the `anbase` skill for how to install it and how to propose changes.

## Exports

- `loadEnv<Schema extends z.ZodType>(schema: Schema, env?: Record<string, string | undefined>): z.infer<Schema>` - defaults `env` to `process.env` when the second argument is omitted.
- `ConfigError extends Error` - thrown on validation failure, `name` is `"ConfigError"`.
- `blankAsUnset<Schema extends z.ZodType>(schema: Schema)` - wraps a schema so an empty string (`""`) is treated as absent instead of failing the schema's own format check.
- `hex64SecretSchema` - a `z.string()` schema matching exactly 64 lowercase hex characters, i.e. `openssl rand -hex 32` output.
- `resolvedSecret<Schema extends z.ZodString>(schema: Schema): Schema` - rejects a value shaped like an unresolved `${...}` secret-manager reference.

## Usage

From the package's own README:

```ts
import { loadEnv } from "@anbase/env";
import { z } from "zod";

const EnvSchema = z.object({
  DATABASE_URL: z.string().url(),
  LOG_LEVEL: z.string().optional(),
});

export const env = loadEnv(EnvSchema);
```

Call this once at the composition root (e.g. a top-level `env.ts` that every other module imports `env` from) - not scattered `process.env.X` reads through the codebase.

Pass a second argument to validate something other than `process.env` - a test fixture or a `.dev.vars` object (from `tests/env.test.ts`):

```ts
const Schema = z.object({
  DATABASE_URL: z.string().url(),
  PORT: z.string().optional(),
});

const env = loadEnv(Schema, { DATABASE_URL: "postgres://localhost/db" });
// env.DATABASE_URL === "postgres://localhost/db"
```

On failure, `ConfigError.message` names the offending key path and the Zod issue message, joined with `"; "` - never the invalid value itself:

```ts
try {
  loadEnv(Schema, { DATABASE_URL: "not-a-url" });
} catch (error) {
  // error instanceof ConfigError
  // error.message contains "DATABASE_URL"
  // error.message does NOT contain "not-a-url"
}
```

A committed `.env.example` often ships `FOO=`, which sets `process.env.FOO` to `""` rather than leaving it undefined - `.optional()` alone still runs the format check against that empty string and fails boot on a deliberately blank key. `blankAsUnset` treats `""` the same as absent (from `tests/blank-as-unset.test.ts`):

```ts
import { blankAsUnset, loadEnv } from "@anbase/env";
import { z } from "zod";

const Schema = z.object({ FEATURE_FLAG_URL: blankAsUnset(z.string().url()) });

loadEnv(Schema, { FEATURE_FLAG_URL: "" }).FEATURE_FLAG_URL; // undefined, not a thrown ConfigError
```

`hex64SecretSchema` matches `openssl rand -hex 32` output exactly - a bare `.min(32)` silently accepts a committed `.env.example` placeholder of the wrong length or shape:

```ts
import { hex64SecretSchema, loadEnv } from "@anbase/env";
import { z } from "zod";

const Schema = z.object({ AUTH_SECRET: hex64SecretSchema });

loadEnv(Schema, { AUTH_SECRET: "changeme" }); // throws ConfigError
```

Some secrets managers that resolve `${...}`-style references at read time
hand back the reference string itself,
unchanged, once the secret it points at is deleted, renamed, or moved - they
do not fail the read. That string is often longer than a naive
length/format check, so it silently passes validation and the app boots with
a dead, populated-looking secret. `resolvedSecret` guards the shape, not the
manager (from `tests/resolved-secret.test.ts`):

```ts
import { loadEnv, resolvedSecret } from "@anbase/env";
import { z } from "zod";

const Schema = z.object({ DATABASE_URL: resolvedSecret(z.string()) });

loadEnv(Schema, { DATABASE_URL: "${DATABASE_URL}" }); // throws ConfigError
```

## Common mistakes

| Mistake | Fix |
|---|---|
| Reading `process.env.X` directly at arbitrary call sites | Define one `z.object({...})` schema, call `loadEnv` once at boot, and import the resulting typed `env` object everywhere else |
| Logging the raw env object or a caught `ConfigError`'s surrounding context "for debugging" | `loadEnv` deliberately keeps invalid *values* out of its own error message - don't undo that by logging the source object elsewhere |
| Assuming `loadEnv` retries or warns instead of throwing | It's fail-fast by design - a malformed or missing required key throws `ConfigError` synchronously at boot, it does not return a partial/defaulted object |
| Wrapping every field in `.optional()` "to be safe" | Only mark a field optional if the app can genuinely run without it - required-but-missing is exactly the case `loadEnv` exists to catch before runtime |
| Wrapping an optional key in `.optional()` and still failing boot on a committed `.env.example`'s `FOO=` | Use `blankAsUnset(schema)` instead - `""` is not the same as absent to a plain `.optional()` |
| Hand-writing a hex-secret regex per env var | Use `hex64SecretSchema` for any `openssl rand -hex 32`-shaped secret instead of re-deriving the same pattern |
| Trusting a secret env var just because it's present and non-empty | A `${...}`-style secret-manager reference that failed to resolve still passes a plain `.min()`/`.url()` check - wrap secret fields sourced from a reference-resolving manager in `resolvedSecret(schema)` |

## Don't hand-roll this

Don't write ad hoc `if (!process.env.X) throw new Error(...)` checks scattered through a codebase, or a bespoke env-parsing utility - use `@anbase/env`'s `loadEnv` so every service validates config the same way, once, at boot.
