---
name: anbase-architecture
description: Use when designing a new @anbase/* package or a new capability in an existing one, when deciding whether a package should depend on another @anbase/* package versus accept it as an injected argument, when a factory or port is about to read process.env or reach into shared/global state internally, or when reviewing a package proposal for "is this independent and configurable enough" - the architecture rules every @anbase/* package must follow, namely minimal inter-package runtime coupling, configuration always passed explicitly and never read implicitly, ports+adapters for anything with more than one plausible implementation, and factory functions over module-level singletons. For the anbase repo itself, not consumer projects - a consumer just calls the resulting factory functions.
---

# anbase architecture: independence and explicit configuration

Two rules every `@anbase/*` package's internals must satisfy, and the
patterns that make them easy to keep. This is a design-review skill for
whoever is building or reviewing a package *inside* the anbase repo - see
the `anbase` skill for how a consumer project installs and calls the result.

## Rule 1: minimize `@anbase/*` runtime coupling

A package should depend on another `@anbase/*` package (in its own
`dependencies`, not `devDependencies`) only for one of two reasons:

- **Genuine composition** - it imports and uses that package's own output
  directly. `@anbase/components` importing `cn` from `@anbase/ui` to merge
  Tailwind classes is composition, not coupling: there's nothing to inject,
  `cn` is a pure function `@anbase/components` calls the same way any
  consumer would.
- **Shared cross-cutting concern that would otherwise be duplicated
  per-package.** `@anbase/auth`, `@anbase/elysia`, `@anbase/mcp` and
  `@anbase/audit` use `@anbase/errors` for the one `AppError` hierarchy, as a
  peer so the app holds a single copy; `@anbase/elysia`, `@anbase/db`,
  `@anbase/email` and `@anbase/mcp` depend on `@anbase/logger` for the one
  structured-logging setup. Re-deriving either per-package is exactly the
  duplication anbase exists to prevent.

Most packages have **zero** `@anbase/*` runtime dependencies; every one
that has some must match a reason above, never a config or shared-state
dependency. Check a package with
`jq '.dependencies // {} | keys' packages/<pkg>/package.json`.

## Rule 2: configuration is always passed explicitly, never read implicitly

No package's own `src/` reads `process.env`, a global singleton, or another
package's exported mutable state to configure itself. The one library that
reads configuration from `process.env` is `@anbase/env`, in `load-env.ts`,
because its job is being
that boundary (`loadEnv` parses `process.env` once, at the
consumer's own composition root, and everything downstream gets a typed,
already-resolved object).

Every port's factory takes its config as an explicit argument the *caller*
resolves once. `@anbase/email`'s `createEmailPort` is the clearest example
(`packages/email/src/select-email-port.ts`, shortened):

```ts
export function createEmailPort(config: EmailConfig, logger: Logger): EmailPort {
  switch (config.provider) {
    case "cloudflare":
      return cloudflareEmailAdapter(config.config);
    case "cloudflare-binding":
      return cloudflareBindingEmailAdapter(config.config);
    case "logging":
      return loggingEmailAdapter(logger);
  }
}
```

`EmailConfig` is a discriminated union the caller constructs (from its own
`loadEnv` result, typically) - the provider choice and that provider's own
settings are data passed in, never inferred from the environment inside the
package. Even the `Logger` dependency is injected, not imported as a
default from `@anbase/logger` internally.

## `@anbase/config` is the one deliberate exception, and it's narrow

Every other package's `devDependencies` include `@anbase/config` for shared
tsconfig and biome presets. This looks like it breaks rule 1 but doesn't:
it's a **zero-runtime-footprint, build/lint-time-only** dependency - never
imported by any package's own `src/`, never present in a published
tarball's `dependencies`. It's the same category of thing as a shared
eslint-config package in any other monorepo, and exists to keep every
package's tsconfig and biome rules from drifting into slightly different
copies.

**Don't remove it or hand-roll a package's own tsconfig/biome config "to be
independent"** - that trades one real inconsistency risk for a cosmetic
one. What *would* violate rule 1 is a package's `dependencies` (not
`devDependencies`) field pulling in another `@anbase/*` package's runtime
code for something that could have been passed in as data instead - that's
the coupling to watch for during a new-package review, not
`devDependencies`.

## Patterns to reach for, and why

- **Ports + adapters (hexagonal), for anything with more than one plausible
  implementation.** A `<name>-port.ts` interface and one file per adapter under
  `adapters/`. `@anbase/email`, `@anbase/analytics` and
  `@anbase/tool-provider` add a `select-<name>-port.ts`: a
  `create<Name>Port(...)` factory that switches on an `as const` provider
  list. `@anbase/cache`, `@anbase/storage`, `@anbase/durable` and
  `@anbase/rate-limit` export the adapter factories and let the caller pick
  one. Use the selecting factory when the choice comes from configuration.
- **Factory functions over shared mutable state.** Every `create*` export in
  the repo (`createEmailPort`, `createLogger`, `createHmacDigest`,
  `createSecretCipher`, `createEd25519Signer`, and more) returns a fresh,
  independently configured instance built from its arguments - never a
  module-level singleton a caller reaches in and mutates. A consumer needing
  two differently-configured instances of the same port (two cache regions,
  two email providers) just calls the factory twice.
- **Closed `as const` registries for anything provider/adapter-shaped**,
  never a bare string-literal union (`EMAIL_PROVIDERS`,
  `ANALYTICS_PROVIDERS`), so `z.enum`, a switch's exhaustiveness
  check, and a consumer's own config validation all derive from the same
  one list.
- **Dependency inversion at the boundary, not scattered.** A port's own
  adapter may depend on a third-party SDK (an S3 client, a Redis client) -
  that dependency stays inside the one adapter file, never leaks into the
  port interface or into a sibling package that merely consumes the port.

## Common mistakes

| Mistake | Fix |
|---|---|
| A new port's factory calls `process.env.X` directly "just this once" | Add the field to the factory's own config type instead - the caller (the consuming project's own composition root, usually via `@anbase/env`) resolves it once and passes it in |
| Reaching into another `@anbase/*` package's runtime export to reuse one small piece of logic | Either the logic is generic enough that the package needing it should own its own copy (duplicating one small helper is sometimes the right call), or it's genuinely shared - make it an explicit `dependencies` entry with a clear reason, not an implicit reach |
| Treating `@anbase/config` in `devDependencies` as license to add a runtime `@anbase/*` dependency without checking rule 1 | `@anbase/config` is dev-tooling; every other `@anbase/*` package in `dependencies` needs its own justification (composition or genuine cross-cutting reuse), not "config is already a dependency, what's one more" |
| A `select-<name>-port.ts` factory that reads a default/fallback from a shared constant instead of requiring the caller to pass it | Make the default explicit in the config type's own signature (`field = DEFAULT_VALUE` as a parameter default, not a hidden import) - a consumer reading only the exported type should see the whole contract |
| Exporting a singleton instance (e.g. `export const cache = createCachePort(...)`) from inside the package itself | Never - the whole point of a factory is that the *caller* decides when and how many times to construct one, with its own config |

## Don't hand-roll around this

Don't add a new `@anbase/*` runtime dependency, an env read, or a
module-level singleton to a package without checking this skill first - a
new-package review should explicitly confirm rule 1 and rule 2 hold, the
same way `bun run check:boundary` mechanically confirms no product
vocabulary leaked in.
