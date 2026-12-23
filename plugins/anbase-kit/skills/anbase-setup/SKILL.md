---
name: anbase-setup
description: Set a project up to install and use @anbase/* packages from npm, and keep it current. Use from inside a project that uses anbase for "set up anbase here", "wire up anbase in this project", "add @anbase/x to this project", "initialize this project with anbase", "anbase packages render unstyled", "run the anbase CLI in CI", "test an unpublished anbase build", "point bunfig at Verdaccio", "a Docker build can't reach the local anbase registry", or "the lockfile won't pick up the new anbase version". Consumer projects only - inside the anbase repo itself, packages are workspace members and none of this applies.
---

# anbase-setup

How a project gets `@anbase/*` packages installed, wired and updated. See
the `anbase` skill for the package index and for how to propose a change to
anbase.

**Consumer projects only.** If the current working directory is a clone of
the anbase repository (https://github.com/anbturki/anbase), stop: packages
there are workspace members, and none of the steps below apply.

## Prefer the CLI

`bunx @anbase/cli init <app>` scaffolds a new project and `anbase add
anbase` wires an existing one (see the `anbase-cli` skill). `init` also makes
the project ready for coding agents (the `anbase-cli` skill's "Agent
files"): an `AGENTS.md` block it keeps current, listing each installed
`@anbase/*` package with the docs of its installed version, the project's
API and its own guidelines from `.ai/guidelines/`; `@AGENTS.md` at the top
of `CLAUDE.md`; and the `anbase-kit` plugin (skills plus the anbase MCP
server) enabled in `.claude/settings.json`, or the server in `.mcp.json`
with `--answer anbase.mcpConfig=true`. Inside a project, run the CLI from
a pinned devDependency (see "Running the `anbase` CLI in CI"). The steps
below are the reference for what the CLI writes, and the fallback when it
isn't available.

## Wire a project by hand

1. Install what's actually needed: `bun add @anbase/<package>` per package,
   same as any other dependency - never hand-write the dependency line. The
   packages are on the public npm registry, so there is no token, no
   `bunfig.toml` entry and no `.npmrc` to add.
2. Point the project's agents at anbase - a fresh session has no reason
   to think to check anbase first otherwise. `anbase add anbase` writes and
   maintains the `AGENTS.md` block (see the `anbase-cli` skill's "Agent
   files"); without the CLI, add this section to the project's own
   `CLAUDE.md` (or `AGENTS.md`), adjusted only if the project needs a
   narrower package subset called out:
   ```markdown
   ## anbase

   This project uses the `@anbase/*` framework packages. Before
   hand-rolling logging, error handling, auth, caching, rate limiting, MCP
   scaffolding, durable jobs, object storage, transactional email, worker
   supervision, or any frontend UI/forms/tables/data-fetching concern, load
   the `anbase` skill and check the package index first.

   anbase packages stay product-agnostic - never push this project's own
   vocabulary into one. A general need that anbase doesn't cover yet is a
   change to propose to anbase (see the `anbase` skill), not a permanent
   workaround built here.
   ```
3. **If `@anbase/components` and/or `@anbase/forms` are among them, register
   both packages for Tailwind class scanning** - `@import
   "@anbase/ui/tokens.css";` alone is not enough. Tailwind v4 excludes
   `node_modules` from automatic scanning, so without this every component
   renders unstyled with no error (see the `anbase-ui` skill's "Design
   tokens" section for the exact `@source` lines).

## Running the `anbase` CLI in CI

Pin `@anbase/cli` as a root devDependency and run the installed binary:

```sh
bun add -d --exact @anbase/cli@<version>   # once, locally; commit package.json + bun.lock
```

```yaml
- run: bun install --frozen-lockfile
- run: bunx anbase doctor        # or: bun run anbase doctor
```

The pinned devDependency keeps the CLI version in the lockfile, so every run
renders with the same module versions. `bunx @anbase/cli` without a version
runs whatever is newest that day, which can plan different changes from one
run to the next. Bump the pin like any other package (next section).

`bunx @anbase/cli@<version> init` is for the moment before a project exists.

The `anbase` MCP server the `anbase-kit` plugin registers installs its own
`@anbase/cli` from npm into the plugin's data directory, so opening a project
never runs the project's own code. To have agents drive this pinned CLI
instead (the same version CI runs), set
`ANBASE_MCP_SOURCES=project,plugin-data` for a project you trust (see the
`anbase-cli` skill, "MCP server"). A project `anbase init` creates sets it in
`.claude/settings.json` already (`anbase.pluginMcpSources`).

## Picking up a new version

- **Run `bun update @anbase/<pkg>` (or `bun add '@anbase/<pkg>@^x.y.z'`), not
  just `bun install`.** If the lockfile's entry still satisfies the declared
  range, a plain install reuses it and never asks the registry.
- **Name every package explicitly.** `bun update '@anbase/*'` is read as a
  git spec, not a glob, and fails with `"git clone" for "@anbase/*" failed`.
  Several packages go in one command:
  `bun add '@anbase/components@^0.14.0' '@anbase/forms@^0.3.0'`.
- Verify: delete the package from `node_modules` and run
  `bun install --frozen-lockfile`; it must finish with no integrity error.
- An integrity error on a frozen install means the lockfile records different
  bytes from the ones the registry served. If the lockfile was written
  against a local registry (next section), reinstall from npm. Otherwise
  don't delete the lockfile to work around it: report it with
  `request-anbase-feature`.

## Testing unpublished builds (contributors)

A contributor who wants to try an unreleased anbase build in a real project
publishes it to a local [Verdaccio](https://verdaccio.org) and points the
project there. Everyone else skips this section.

1. `anbase upgrade anbase --answer anbase.registry=verdaccio --apply`, or by
   hand in the project's `bunfig.toml`:
   ```toml
   [install.scopes]
   "@anbase" = "http://127.0.0.1:4873/"
   ```
2. If `bun install` runs inside a Docker build, rewrite the address there:
   `127.0.0.1` inside a build container is the container, not the host. Use
   `host.docker.internal` (on Linux, map it with
   `extra_hosts: ["host.docker.internal:host-gateway"]`). Skipping this
   produces a failure that looks identical to "the package was never
   published."
3. Go back before committing: `anbase upgrade anbase --answer
   anbase.registry=npm --apply`, make sure `bunfig.toml` no longer names the
   local registry, then `bun install`. A `bun.lock` that names
   `127.0.0.1:4873` cannot install on a CI runner or a colleague's machine.
