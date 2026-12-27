# @anbase/cli

## 0.47.0

### Minor Changes

- A new project follows its README to a running app. `bun run setup` (`anbase setup`) writes .env with generated secrets, asks for Google sign-in and mail credentials and checks them with their provider, starts Postgres and runs the migrations; it keeps every value .env already has. The api, web and full presets include turborepo, so the root has a dev script, and `bun run check` also runs the typecheck. Fixes: check no longer fails on create-next-app's SVG files, next.config.ts keeps the Tailwind loader rule, and compose reports Postgres healthy only once it takes connections

### Patch Changes

- Updated dependencies
  - @anbase/scaffold@0.21.0

## 0.46.1

### Patch Changes

- Long plain-text output is written in full when the reader is slow; it was cut at 64 KiB

## 0.46.0

### Minor Changes

- 72f0057: resource: add @anbase/resource (repository port with a drizzle adapter, service with hooks, Elysia routes behind sessionGuard, drizzle-zod body schemas) and anbase generate resource with plan_generate_resource/generate_resource; the manifest records generated resources in a new resources section

### Patch Changes

- Updated dependencies [2473e73]
- Updated dependencies [72f0057]
  - @anbase/scaffold@0.20.0
