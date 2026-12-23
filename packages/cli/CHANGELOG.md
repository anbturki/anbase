# @anbase/cli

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
