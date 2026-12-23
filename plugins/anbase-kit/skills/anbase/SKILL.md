---
name: anbase
description: Use the `@anbase/*` framework packages (auth, sent-links, db, audit, resource, errors, env, banner, analytics, logger, elysia, mcp, email, durable, egress, reverse-proxy, tool-provider, crypto, cache, storage, supervision, rate-limit, config, next, ui, primitives, hooks, query, components, table, block-editor, forms, slug, extend, scaffold, cli) in a Bun/TypeScript project. Use when installing an anbase package, deciding whether something belongs in anbase vs. a project's own code, proposing a new anbase package or a change to an existing one, or asking "does anbase already have X" before hand-rolling infrastructure (logging, audit logs, error handling, pagination, caching, rate limiting, CRUD endpoints for a table, SSRF protection, reverse-proxying, published paths for emailed links and OAuth callbacks, secret encryption, MCP tool scaffolding, durable jobs, object storage, transactional email, worker supervision, product analytics, React components, forms, data tables, a block editor with slash menu and mentions, data fetching).
---

# anbase

`anbase` is an open-source framework (https://github.com/anbturki/anbase,
Apache-2.0) of small infrastructure packages for Bun/TypeScript projects,
published on npm as `@anbase/*`, plus a CLI that wires them into a new or an
existing project. The packages hold no knowledge of any product's domain.

If a task in a project looks like "write a logger wrapper," "add
pagination," "encrypt a secret at rest," "guard against SSRF," "add a rate
limiter," "scaffold an MCP tool," "send a transactional email," "run a durable
background job," or "supervise a worker" - **check the package index below
first.** Building one of these again from scratch is what anbase exists to
prevent.

## Audience: this skill (and every `anbase-<package>` skill) is for consumer projects

This skill and each per-package `anbase-<package>` skill answer "how do I
*use* an already-published `@anbase/*` package in my own project" - load
them from a project that uses anbase. They are not about building or
changing anbase itself.

They ship in the `anbase-kit` plugin and load wherever it is installed: this
skill, every `anbase-<package>` skill, `anbase-cli`, `anbase-terraform` (the
CLI's Terraform module), `anbase-github-actions` (the CLI's GitHub Actions
module), `anbase-openapi` (the CLI's OpenAPI module), `anbase-dev-mcp` (the
CLI's dev-only MCP module), `anbase-scaffold` (writing third-party CLI
modules), `anbase-setup`, `anbase-migrate`, `anbase-eject` and
`request-anbase-feature`, plus the `anbase-terraform`,
`anbase-github-actions` and `anbase-eject` agents, which a project's own
agents delegate to.

Cross-cutting consumer skills:

- **`anbase-cli`** - creating and evolving a project with the `anbase`
  binary. How a generated project lives:
  - A project `anbase init` creates owns every generated file
    (create-once): edit any of them. Fixes arrive through `@anbase/*`
    updates, and `anbase upgrade` records module versions, raises ranges
    and lists the changes to make by hand.
  - A project created before create-once is managed: its own code goes in
    the seeded extension files, template fixes arrive through
    `anbase upgrade` then `--apply`, and `--keep`/`--take` settle conflicts.
    Convert it with `anbase ownership create-once`.
- **`anbase-terraform`** - the Terraform tree `anbase add terraform`
  generates: state backend, scoped Cloudflare tokens, Neon projects, the app
  role, Hyperdrive, R2 buckets and Worker shells, all changed through
  `anbase upgrade` answers.
- **`anbase-openapi`** - the OpenAPI 3.1 document `anbase add openapi`
  serves from the backend's own route schemas, with a Scalar or Swagger UI
  page, for agents and clients outside the repo.
- **`anbase-dev-mcp`** - the dev-only MCP endpoint `anbase add dev-mcp`
  mounts where `DEV_MCP_ENABLED=true`: recent errors, logs and request
  traces, the routes, the dev database's schema, read-only SQL and the
  project's typecheck, for the agent working on the project locally.
- **Agent files** - every project `anbase init` creates has an `AGENTS.md`
  block anbase keeps current (installed `@anbase/*` packages with the docs of
  their installed versions, the project's API, its `.ai/guidelines`),
  `@AGENTS.md` in `CLAUDE.md`, and this plugin enabled in
  `.claude/settings.json`; see the `anbase-cli` skill's "Agent files".
- **`anbase-github-actions`** - the workflows `anbase add github-actions`
  generates (CI, Terraform plan and apply, Workers deploys), SHA-pinned and
  least-privilege, with a `gh` script for environments, secrets and
  variables, all changed through `anbase upgrade` answers.
- **`anbase-setup`** - wiring a consumer project to install and update
  `@anbase/*` packages.
- **`request-anbase-feature`** - opening a GitHub issue on
  `anbturki/anbase` for new anbase work, or for a config change to an
  existing package. Issues are public, so the skill shows the drafted text
  before creating one. A project does not wait on it: it unblocks itself with
  `anbase-eject` and files or upstreams the generic version - see
  "Proposing a new anbase package" below.
- **`anbase-eject`** (agent of the same name) - what to do when a package
  or generated file blocks a feature: the package's own options, adapters,
  hooks and overrides first, then `anbase eject <pkg>`, a local change written
  to the standard anbase accepts, `anbase upstream <pkg>`, and `anbase reattach <pkg>`
  once anbase publishes it. The project never waits for an anbase release.
- **`anbase-migrate`** - a one-time, two-way audit of a project against
  anbase: what the project hand-rolls that should move to anbase, what
  anbase already has that the project should adopt instead, and updating the
  project's own `CLAUDE.md` with when/how to use anbase afterward. Composes
  this skill and `request-anbase-feature` rather than replacing either.

## Package index

| Package | Contents |
|---|---|
| `@anbase/config` | shared tsconfig and biome presets |
| `@anbase/logger` | pino setup: JSON to stdout, redaction list, request-id child loggers |
| `@anbase/errors` | a typed `AppError` hierarchy mapped to HTTP status, one wire error shape |
| `@anbase/env` | fail-fast environment loading against a Zod schema |
| `@anbase/banner` | a startup block for `docker compose up`; redacts a connection string's password |
| `@anbase/analytics` | a null-safe product-analytics port: capture/identify/captureException, request-scoped context, PostHog first |
| `@anbase/elysia` | request id, an `onError` handler over `@anbase/errors`, an access-log plugin, analytics context/capture plugins, per-route session, rate-limit and version guards |
| `@anbase/rate-limit` | a rate-limiter port; fixed-window in-memory, Durable Object and Postgres (drizzle) adapters |
| `@anbase/version-gate` | semver-shaped version comparison and a caller-keyed minimum/recommended-version requirement type; pairs with `@anbase/elysia`'s `versionGateGuard` |
| `@anbase/mcp` | MCP tool registration with explicit annotations and output schemas, an authorize-guard-and-mask wrapper, coded errors with a next action, a stdio server, and a Streamable HTTP endpoint with per-principal tool lists, result caps and error masking (Workers fetch handler or Elysia plugin; `anbase add mcp` mounts it) |
| `@anbase/db` | drizzle column conventions, keyset pagination, SQLSTATE helpers, migration guard |
| `@anbase/audit` | an append-only audit port: append in the caller's transaction, keyset listing per scope, metadata redaction and size cap, a drizzle table factory - drizzle-postgres adapter |
| `@anbase/resource` | CRUD for one drizzle table: a repository port with a drizzle Postgres adapter (scope filter, soft delete, keyset pages), a service with hooks and overrides, Elysia routes behind the session guard, body schemas from drizzle-zod; `anbase generate resource` writes the files |
| `@anbase/cache` | a cache port with stampede-safe `getOrSet`; in-memory adapter |
| `@anbase/storage` | an object-storage port; S3-compatible, R2-binding and local-directory adapters; presigned and multipart direct uploads that run on Workers |
| `@anbase/auth` | trusted origins, session guards, an organization membership guard, API keys (checksummed format, verifier port, bearer parsing), an OAuth access-token guard for MCP servers and APIs (RFC 6750 / RFC 9728 challenges and metadata), an OAuth2 token client, signed state |
| `@anbase/sent-links` | published paths for links sent out of the product (email, OAuth callbacks): a typed table, URL mapping with open-redirect guards, a forwarder over `@anbase/reverse-proxy` |
| `@anbase/crypto` | AES-256-GCM secret encryption, HMAC-SHA256 keyed digests, Ed25519 signing |
| `@anbase/egress` | an SSRF-safe outbound-address classifier and resolver |
| `@anbase/durable` | a durable job-execution port; in-process and Cloudflare Workflows adapters, a step that waits for an event another caller sends to the run, and a per-call executor for code shared by Bun and Workers |
| `@anbase/supervision` | subsystem restart backoff, fault-budget exhaustion, a polling-loop helper |
| `@anbase/email` | a transactional email port; Cloudflare Email Service (REST and Workers `send_email` binding) and logging adapters, idempotency keys, and escaped html plus plain-text templates |
| `@anbase/ui` | class-name merging, layout primitives, Tailwind v4 design tokens |
| `@anbase/next` | Next.js config preset and security headers |
| `@anbase/reverse-proxy` | a hexagonal reverse-proxy port: RFC 9110 hop-by-hop header stripping, manual redirects, streaming forwards - fetch, Node `node:http` (`/node`, keeps a navigation's `sec-fetch-mode`) and Cloudflare service-binding adapters, plus `serviceBindingFetch`, a drop-in `fetch` over a service binding |
| `@anbase/tool-provider` | a tool-provider port for third-party integration catalogs: list toolkits/tools, start a connect flow, execute a tool in delegated or credential mode - Composio adapter |
| `@anbase/primitives` | headless Radix wrappers: Slot, Dialog, Popover, Select, Checkbox, Switch, Tooltip |
| `@anbase/hooks` | SSR-safe browser hooks: media query, mobile breakpoint, debounce, localStorage state, URL state, a paged-source cursor, camera/microphone permission, a per-frame value store with selector hooks |
| `@anbase/query` | a `@tanstack/react-query` wrapper: useApiQuery/useApiMutation, a response-unwrap port, query keys; `@anbase/query/server` adds `Prefetched` (parallel server prefetch into a `HydrationBoundary`) and `cookieForwardingFetcher` |
| `@anbase/components` | anbase's own styled component kit - Button, Input, Select, Sidebar, Dialog, and more, real cva variants |
| `@anbase/table` | a generic `DataTable<TData>` on TanStack Table, loading/empty/error states, pagination |
| `@anbase/block-editor` | a Tiptap block editor: slash menu, typed mentions with a live missing/loading state, shared `[data-prose]` typography, pure `toMarkdown`/`fromMarkdown` with a spoof-proof mention token format |
| `@anbase/forms` | react-hook-form + zod wrapper: useZodForm and the compound Form field API |
| `@anbase/auth-ui` | a library-agnostic auth port - AuthPort/useAuthPort with optional method groups (including an organization group read through useActiveOrganization, and a passkey group with usePasskeySignIn for button and autofill sign-in and usePasskeys for an account page), plus a small screen config (resolveAuthConfig/useAuthConfig: copy incl. an Arabic set, redirect with injectable isSafe, OTP length); the actual sign-in/sign-up/OTP/magic-link/OAuth/passkey screens ship as `@anbase/cli` registry items, not from this package |
| `@anbase/slug` | DNS-label-safe `slugify`/`generateSlug` from an operator-typed display name |
| `@anbase/extend` | the extension contract packages follow: typed `before<Op>`/`after<Op>`/`onError` hooks, overrides that get `next`, plugins, coded errors and a declaration of every point; used through each package's own `extend<X>Port` |
| `@anbase/scaffold` | the scaffolding SDK: Module contract, capability-scoped Ctx, topo-sorted runner, idempotent manifest |
| `@anbase/cli` | the `anbase` binary: init/add/remove/list/doctor over composable modules that wire @anbase/* into generated projects |

Each package has its own skill (`anbase-<package>`, e.g. `anbase-errors`,
`anbase-egress`) with real usage examples pulled from that package's own
tests. Load the one you need once you know which package applies - this skill
is the router, not the reference.

## Docs for the version you installed

These skills describe the latest anbase. A project pinned to an older
`@anbase/*` version reads that version's docs from its own `node_modules`:
every tarball ships its skill in `dist/docs/`.

| File | Use it for |
|---|---|
| `node_modules/@anbase/<pkg>/dist/docs/llms.txt` | start here: the package summary, then every `##`/`###` section with its line range in `index.md` |
| `node_modules/@anbase/<pkg>/dist/docs/index.md` | the reference; front matter names `package` and `version`. Read one section by its line range, not the whole file (the `cli` page is over 300 KB) |
| `node_modules/@anbase/<pkg>/dist/docs/llms-full.txt` | the same reference without front matter |

```sh
head -40 apps/backend/node_modules/@anbase/auth/dist/docs/llms.txt   # the workspace you edit; Bun's isolated linker installs per workspace
sed -n '120,180p' apps/backend/node_modules/@anbase/auth/dist/docs/index.md
```

Read from the workspace whose code you are changing: with Bun's isolated
linker each workspace has its own `node_modules`, and two workspaces can
hold different versions. When the file is missing, the installed version
predates docs in tarballs: `bun update @anbase/<pkg>` (within its range)
brings one that has them, or read this plugin's skill and check the
package's `CHANGELOG` for what changed since.

From a clone of the anbase repository, the `anbase-docs` MCP server
(`docs/mcp-server`) answers the same questions with search (`search_docs`,
then `get_section` on a hit). It reads the project's installed docs first and
falls back to the clone; every result carries `version` and `source`
(`installed` or `checkout`), and `installedVersion` when the project
installed a version whose tarball has no docs. Pass `projectDir` (the
workspace you edit) to match exactly what that code imports. In a session
without the server, read the files above. The same server lists and returns
the items of the shadcn registry `@anbase/cli` ships
(`list_registry_items`, `get_registry_item`), each with its `shadcn add`
command; see the `anbase-cli` skill's "Component registry".

To create a project, add or remove a module, upgrade, eject or check a
project, an agent calls the `anbase` MCP server this plugin registers
(`list_modules`, `get_answer_schema`, `doctor`, a `plan_*` preview plus an
apply tool for each change, and resources for the project's manifest,
applied modules and installed package docs) instead of shelling out to the
CLI. It runs wherever the plugin
is installed, cloud sessions included; the `anbase-cli` skill's "MCP server"
section has every tool, the confirm step for destructive changes and how the
server is found.

The same content is also generated into a local Fumadocs site
(`docs/site` in the anbase repository, `bun run dev` to browse; its build also serves
`/llms.txt` and `/llms-full.txt`). Skills stay canonical; the site and the
tarball docs are generated from them, never hand-edited.

**Contributing a skill edit:** run `bun run check:docs` from the anbase
repository root. It regenerates `docs/site/content/docs/` from the skills and
fails if anything changed, and it is part of `ci:gate`. The package's next
build writes the edited skill into its `dist/docs/`, so the docs reach
projects with the next release of that package.

## Installing

The packages are on the public npm registry: `bun add @anbase/<package>` in
the workspace that uses it, like any other dependency, with no token and no
registry configuration. The `anbase-setup` skill covers wiring a project by
hand, Tailwind's `@source` lines, running the CLI in CI and picking up a new
version. A git tag `@anbase/<name>@<version>` marks the exact source of each
release, and versions are immutable: a fix is always a new version. (A
contributor testing an unpublished build uses a local Verdaccio registry
instead; see `anbase-setup`.)

Packages ship dist-only: every consumer - a Bun workspace, a
`next build`/Turbopack bundle, plain Node - resolves the same compiled
`dist/index.js` plus a real, `tsc`-generated `dist/index.d.ts`. Relative imports in
both the JS and the `.d.ts` carry `.js`, so every entry point loads under
plain Node ESM and resolves under `moduleResolution: nodenext`.

Every package declares `sideEffects` in its `package.json`: `false`, or (for
`@anbase/ui`) only `./tokens.css`. webpack and Turbopack then drop the
modules behind a barrel that the app does not import from, so importing one
export from `@anbase/components` or `@anbase/auth-ui` no longer keeps the
rest in every route's bundle. Nothing to configure in the app: `bun update`
the packages to a release that declares it (`bun info @anbase/<package>
sideEffects` prints it). Next.js's `experimental.optimizePackageImports`
stays an app-side choice; measure the route sizes in `next build`'s output
before keeping it for `@anbase/*`.

### Peer dependency ranges

A package declares what it shares with the app (`react`, `react-dom`,
`next-themes`, `react-hook-form`, `zod`, `drizzle-orm`, ...) as a peer, so the
app keeps one copy. A peer range is the widest one the package supports, and
the version anbase tests with is inside it. Read a package's peers before
upgrading: `bun info @anbase/<package> peerDependencies`.

Bun installs a missing peer, but leaves an installed peer below the range in
place, without a warning. Checked with Bun 1.4.2: in a project with `clsx` `2.1.0`, `bun add
./lib`, where `lib` declares `"peerDependencies": { "clsx": "2.1.1" }`,
exits 0, prints nothing about the peer, and leaves `clsx` at `2.1.0`.

## The rule anbase exists to keep

**Zero business logic.** The moment a package would need to know what a
product-specific concept is (an order, a booking, a patient, a course -
whatever the consuming product's own vocabulary is), it does not belong in
anbase. `bun run check:boundary` in the anbase repository enforces this: it
fails the build on product vocabulary appearing anywhere (even in a comment)
or a dependency on a product's own package scope. `tools/boundary/rules.ts`
there has the exact list.

Every package is **hexagonal and configurable by construction**: a port
(interface) plus one file per adapter, nothing reads `process.env` or a
global internally, closed sets are `as const` arrays with a derived type. A
consuming project extends behavior by writing its own adapter against the
port, not by forking or patching the package. Packages do not depend on each
other's internals, and configuration is always passed in explicitly.

## Extending something project-specific, not anbase itself

`@anbase/auth` is a clear example of the pattern to follow generally: it has
**zero coupling to any specific auth library** (no better-auth, no
next-auth) - it's conventions (a session-shape guard, an OAuth2 token client,
signed state) that work underneath whatever auth library a project actually
uses. If a project needs auth behavior anbase doesn't provide, that behavior
almost always belongs in the *project's own* auth setup (e.g. a better-auth
plugin, a custom middleware) - built against the project's chosen library -
not bolted onto `@anbase/auth` itself, which must stay library-agnostic. The
same reasoning applies to every other anbase package: extend by composing at
the project layer first.

## Proposing a new anbase package, or a change to an existing one

**A project never waits on anbase.** When a package blocks a feature, unblock
it locally with the `anbase-eject` skill (an option, adapter, hook or
override; an edit to a create-once file; or `anbase eject <pkg>`), ship the
feature, then offer the generic version back:

| What you have | Send it with |
|---|---|
| a change made in an ejected copy | `anbase upstream <pkg>` (pull request, issue or patch file) |
| a need, a bug or an idea, no code | the `request-anbase-feature` skill (a GitHub issue on `anbturki/anbase`) |

Either way it has to clear the bar: no product vocabulary, config passed in
explicitly, and more than a hypothetical second user (YAGNI on a *second
adapter*, never on the *seam* - the port plus the one adapter needed now). Say
whether it is a working implementation or an idea that still needs research;
don't write an idea up as if it were already proven. Issues and pull requests
are public: no private code, names or data.

### Contributing directly

1. Read the package's skill and search the existing issues first; extending
   what is there beats a new package.
2. Fork and clone https://github.com/anbturki/anbase, `bun install`,
   `bun run build`, and make the change there: a port and small files, `bun
   add`/`bun add -d` for every dependency, tests, and the package's skill
   updated in the same change.
3. Version it with Changesets, never by typing a version: `bun run
   changeset --patch @anbase/<pkg> -m "<summary>"` (`--minor`/`--major` as
   the change needs), and commit the changeset file. A hand-set peer range on
   the changed package (`^0.3.0`) in another package needs its own `--patch`
   and a raised range, which `bun run check:changesets` reports.
4. Run `bun run ci:gate`, then open a pull request.
