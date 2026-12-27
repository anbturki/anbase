# anbase

A TypeScript framework for building full-stack apps with AI coding agents:
small `@anbase/*` packages, a CLI that scaffolds and upgrades projects from
composable modules, and an MCP server and Claude Code plugin so an agent can
do all of it unattended.

- **Packages, not a platform.** Take one or take all of them. Each solves one
  concern (auth, storage, rate limiting, forms) behind a port with swappable
  adapters.
- **Agent-first.** Every command has a dry run, a JSON output and coded errors
  that name the next action. Every package ships its own docs in the tarball.
- **Your code stays yours.** Every generated file is the project's to edit,
  and fixes arrive as `@anbase/*` package updates.

anbase is pre-1.0: a minor version can change an API.

Docs: https://anbase.aliturki.com

## Start a project

Needs [Bun](https://bun.com) 1.4 or later.

```bash
bunx @anbase/cli init my-app
```

Pick a preset (`empty`, `api`, `web` or `full`), then follow the new project's
own `README.md`: `bun install`, `bun run setup`, `bun run dev`. The web app uses
port 3000, the API 8080 and Postgres 5432; add
`--answer base.portBlock=4300` to use another block.

`bunx @anbase/cli list` shows the modules, `--dry-run` shows what a command
would write.

## Add one package

```bash
bun add @anbase/logger @anbase/errors
```

## Use it from Claude Code

```bash
claude plugin marketplace add anbturki/anbase
claude plugin install anbase-kit@anbase
```

The plugin adds one skill per package and an MCP server that plans and applies
CLI changes.

## Packages

### Foundation

| Package | Contents |
|---|---|
| `@anbase/config` | the shared tsconfig and biome presets |
| `@anbase/logger` | pino setup: JSON to stdout, redaction list, request-id child loggers, an OTLP log destination |
| `@anbase/errors` | a typed `AppError` hierarchy mapped to HTTP status, one wire error shape |
| `@anbase/env` | fail-fast environment loading against a Zod schema |
| `@anbase/slug` | DNS-label-safe `slugify`/`generateSlug` from an operator-typed display name |
| `@anbase/banner` | a startup block for `docker compose up`; redacts a connection string's password |
| `@anbase/extend` | the extension contract every package follows: typed hooks, overrides with `next`, plugins, coded errors, a per-package declaration of its points and a contract test kit |
| `@anbase/analytics` | a null-safe product-analytics port: capture/identify/captureException, request-scoped context, PostHog first |

### HTTP service (Elysia/Bun)

| Package | Contents |
|---|---|
| `@anbase/elysia` | request id, an `onError` handler over `@anbase/errors`, an access-log plugin, analytics context/capture plugins, per-route session, rate-limit and version guards |
| `@anbase/rate-limit` | a rate-limiter port; fixed-window in-memory, Durable Object and Postgres (drizzle) adapters |
| `@anbase/mcp` | MCP tool registration with explicit annotations and output schemas, an authorize-guard-and-mask wrapper, coded errors with a next action, a stdio server speaking MCP 2026-07-28 and the 2025-era protocol, and a Streamable HTTP endpoint with per-principal tool lists (Workers fetch handler or Elysia plugin) |

### Data

| Package | Contents |
|---|---|
| `@anbase/db` | drizzle column conventions, keyset pagination, SQLSTATE helpers, migration guard |
| `@anbase/audit` | append-only audit port: transactional append, keyset listing per scope, metadata redaction and size cap, drizzle table factory |
| `@anbase/resource` | CRUD for one drizzle table: a repository port with a drizzle Postgres adapter (scope filter, soft delete, keyset pages), a service with hooks and overrides, Elysia routes behind the session guard, body schemas from drizzle-zod; `anbase generate resource` writes the files |
| `@anbase/cache` | a cache port with stampede-safe `getOrSet`; in-memory adapter |
| `@anbase/storage` | an object-storage port; S3-compatible, R2-binding and local-directory adapters; presigned and multipart direct uploads that run on Workers |

### Security

| Package | Contents |
|---|---|
| `@anbase/auth` | authentication conventions: trusted origins, session guards, an organization membership guard, API keys (checksummed format, verifier port, bearer parsing), an OAuth access-token guard for MCP servers and APIs (RFC 6750 / RFC 9728 challenges and metadata), OAuth2 token client, signed state |
| `@anbase/sent-links` | published paths for links sent out of the product: a typed table of published-to-internal paths, URL mapping with open-redirect guards, and a forwarder over `@anbase/reverse-proxy` |
| `@anbase/crypto` | AES-256-GCM secret encryption, HMAC-SHA256 keyed digests, Ed25519 signing |
| `@anbase/egress` | an SSRF-safe outbound-address classifier and resolver |

### Background work

| Package | Contents |
|---|---|
| `@anbase/durable` | a durable job-execution port; in-process and Cloudflare Workflows adapters, a step that waits for an event another caller sends to the run, and a per-call executor for code shared by Bun and Workers |
| `@anbase/supervision` | subsystem restart backoff, fault-budget exhaustion, a polling-loop helper |
| `@anbase/email` | a transactional email port; Cloudflare Email Service (REST and Workers `send_email` binding) and logging adapters, idempotency keys, and escaped html plus plain-text templates |

### Frontend

| Package | Contents |
|---|---|
| `@anbase/ui` | class-name merging, layout primitives, Tailwind v4 design tokens |
| `@anbase/next` | Next.js config preset and security headers |
| `@anbase/primitives` | headless Radix wrappers: Slot, Dialog, Popover, Select, Checkbox, Switch, Tooltip |
| `@anbase/hooks` | SSR-safe browser hooks: media query, mobile breakpoint, debounce, localStorage state, URL state, a paged-source cursor, camera/microphone permission, a per-frame value store with selector hooks |
| `@anbase/query` | a `@tanstack/react-query` wrapper: useApiQuery/useApiMutation, a response-unwrap port, query keys, plus a server-only `@anbase/query/server` entry (Prefetched, cookieForwardingFetcher) |
| `@anbase/components` | a styled component kit in the shadcn/ui shape - Button, Input, Select, Sidebar, Dialog, and more, real cva variants |
| `@anbase/table` | a generic `DataTable<TData>` on TanStack Table, loading/empty/error states, pagination |
| `@anbase/block-editor` | a Tiptap block editor: slash menu, typed mentions, shared prose typography, JSON value with pure Markdown conversions |
| `@anbase/forms` | react-hook-form + zod wrapper: useZodForm and the compound Form field API |

### Tooling

| Package | Contents |
|---|---|
| `@anbase/scaffold` | the scaffolding SDK: Module contract, capability-scoped Ctx, topo-sorted runner, idempotent manifest in create-once (modules, versions, answers) or managed (per-file owned/patched/seeded record, three-way upgrade with `--keep`/`--take`) ownership, `add` dry runs, module upgrade notes |
| `@anbase/cli` | the `anbase` binary: init/add/remove/upgrade/ownership/list/doctor/component over composable modules that wire `@anbase/*` into generated projects |

## Work on anbase

```bash
bun install
bun run build
bun run ci:gate
```

See [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems privately, as
[SECURITY.md](SECURITY.md) describes.

## Licence

[Apache-2.0](LICENSE). Code ported from other projects is listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
