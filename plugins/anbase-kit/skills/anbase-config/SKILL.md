---
name: anbase-config
description: Use when scaffolding tsconfig.json or biome.json in any Bun/TypeScript project, when deciding what compiler strictness flags or lint rules to turn on, when a new package in a workspace needs its own tsconfig, or when asking "what's our standard tsconfig/biome config" - @anbase/config is the shared tsconfig and biome preset package and should be extended, never re-authored from scratch or copy-pasted between repos.
---

# @anbase/config

Shared tsconfig and biome presets - pure tooling config, no runtime code, no exports to `import`. It ships two JSON files (`tsconfig/base.json`, `biome/base.json`) that other configs `extend`.

See the `anbase` skill for how to install it and how to propose changes.

## What it contains

`tsconfig/base.json` - strict TypeScript for ES2022/Bun:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true,
    "esModuleInterop": true,
    "isolatedModules": true,
    "resolveJsonModule": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "verbatimModuleSyntax": true,
    "noEmit": true
  }
}
```

`biome/base.json` - Biome 2.5.8, recommended rules plus `useImportType: error`, double quotes, 2-space/80-col formatting, `organizeImports` on save. See the file itself for the full rule set; don't restate it here, it drifts.

## Usage

Extend, don't copy. This is exactly how the anbase repository's own root `tsconfig.json` and `biome.json` consume the package:

```json
// tsconfig.json
{
  "extends": "@anbase/config/tsconfig/base.json",
  "compilerOptions": {
    "types": ["bun"]
  },
  "include": ["src/**/*", "tests/**/*"]
}
```

```json
// biome.json
{
  "$schema": "https://biomejs.dev/schemas/2.5.8/schema.json",
  "extends": ["@anbase/config/biome/base.json"]
}
```

Each package inside a workspace typically gets its own `tsconfig.json` extending the base and narrowing `include` to its own `src`/`tests`.

### Programmatic path resolution

If a build tool needs the on-disk path rather than a module specifier, use `presetPath`:

```ts
import { presetPath } from "@anbase/config";

presetPath("tsconfig"); // absolute path to tsconfig/base.json
presetPath("biome");    // absolute path to biome/base.json
```

`PresetKind` is `"tsconfig" | "biome"` (`PRESET_KINDS` as the runtime list, `PRESET_FILES` as the kind-to-relative-path map) - this is the only exported surface; there is no other API.

## Common mistakes

| Mistake | Fix |
|---|---|
| Copy-pasting the JSON body into a new project's own tsconfig/biome.json | `extends` the package instead - a copy drifts the moment the shared preset changes |
| Assuming there's an `exports` map restricting subpath access | There isn't one (only `main`/`types`) - any subpath like `@anbase/config/tsconfig/base.json` resolves via default Node subpath resolution |
| Trying to `import` runtime config values from `@anbase/config` | The package has no runtime config object - `presetPath()` returns a file path, not parsed JSON; read the file yourself if you need the parsed object |
| Loosening `strict`/`noUncheckedIndexedAccess` locally instead of overriding narrowly | Override only the specific option you need in the consumer's `compilerOptions`, don't drop `extends` |

## Don't hand-roll this

Don't hand-write a fresh `tsconfig.json`/`biome.json` from defaults for a new Bun/TypeScript package or repo - extend `@anbase/config`'s presets so strictness and lint rules stay identical across every project.
