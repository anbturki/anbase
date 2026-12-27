# @anbase/scaffold

## 0.21.0

### Minor Changes

- `prompts.password` asks for a masked answer. `generatePackage` takes the package's `repository` from the root package.json or the git remote, and leaves it out when there is neither, or when the remote is an SSH host other than GitHub, GitLab or Bitbucket, which may be a local alias. `exec` takes `unset`, the variables a command does not inherit

## 0.20.0

### Minor Changes

- 72f0057: resource: add @anbase/resource (repository port with a drizzle adapter, service with hooks, Elysia routes behind sessionGuard, drizzle-zod body schemas) and anbase generate resource with plan_generate_resource/generate_resource; the manifest records generated resources in a new resources section

### Patch Changes

- 2473e73: generatePackage writes a manifest npm accepts: Apache-2.0, repository, public access and the licence file
