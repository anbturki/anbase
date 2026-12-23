# @anbase/mcp

Scaffolding for MCP tool servers: tool registration with every annotation
hint set, output schemas with `structuredContent`, an
authorize-then-run-then-mask-errors guard, coded errors with a next action,
and a stdio server (`@anbase/mcp/server`) that speaks MCP 2026-07-28 and the
2025-era protocol, built on `@modelcontextprotocol/server` 2.x, whose protocol
stream survives other code writing to stdout, and a Streamable HTTP endpoint
(`@anbase/mcp/http`, plus `@anbase/mcp/elysia`) that authenticates every
request and serves each principal only its own tools, on Cloudflare Workers,
Bun or Elysia. `@anbase/mcp/dev` and `@anbase/mcp/dev-elysia` add dev-only
introspection tools (recent errors, logs and traces, routes, the database
schema, read-only SQL enforced by Postgres, typecheck) for the agent working
on a project locally. The `anbase-mcp` skill documents every export.

Run the read-only SQL suite against a Postgres it may create and drop a
schema in (it is skipped otherwise):

```sh
MCP_DEV_TEST_DATABASE_URL=postgres://postgres@127.0.0.1:<port>/postgres bun test --isolate packages/mcp/tests/dev-sql.test.ts
```

Part of [anbase](../../README.md). Zero business logic: see the boundary
check at `tools/boundary/`.
