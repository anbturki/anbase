---
name: anbase-dev-mcp
description: Use when the coding agent working on an anbase project locally needs to see what the running backend is doing instead of asking a person to copy logs or open a database client - recent errors with stacks, recent logs, request traces, the route list, the development database's schema, read-only SQL against it, and the project's own typecheck, as MCP tools. Trigger phrases - "dev mcp", "agent can't see the logs", "read the dev database from the agent", "last error", "list the routes", "run typecheck from the agent", "Tidewave", "Laravel Boost", "anbase add dev-mcp". The `dev-mcp` module of @anbase/cli wires @anbase/mcp/dev into the backend behind an environment gate; it should be added with `anbase add dev-mcp` and changed through its answers, never hand-wired or re-typed in a project.
---

# dev-mcp (an `anbase` CLI module)

`anbase add dev-mcp` gives the backend a second MCP endpoint, for the agent
working on the project on the developer's machine: what the server logged,
which requests failed and why, its routes, the development database's
tables, read-only queries against it, and a typecheck it can run. It is
mounted only where `DEV_MCP_ENABLED=true` (which `.env.example` sets for
local runs), read when the backend starts; anywhere else the endpoint does
not exist and nothing is recorded. It authenticates nobody: it answers only
clients on the same machine, and only `Host` names of this machine.

See the `anbase` skill for how to install anbase and how to propose changes.

## When to use it, and when not

| Use it when | Use something else when |
|---|---|
| An agent developing the project should read errors, logs, routes and the dev database itself | You want an MCP endpoint your product's users or their agents call: the `mcp` module (the `anbase-mcp` skill), with authentication |
| You want the agent to check its own change with the project's typecheck | You need the API's contract: the `openapi` module documents every route's schemas |
| | A deployed environment: never turn this on there |

## Adding it

Needs `backend` (and `base`, `shared`); with the `db` module applied it also
gets the database tools:

```sh
anbase add dev-mcp --dry-run      # files, installs, the answers it records
anbase add dev-mcp --yes
cp .env.example .env              # once: holds DEV_MCP_ENABLED=true for local runs
cd apps/backend && bun run dev    # the endpoint answers at http://localhost:<api port>/dev-mcp
```

Register it with the agent as a Streamable HTTP server, for Claude Code:

```sh
claude mcp add --transport http app-dev http://localhost:<api port>/dev-mcp
```

The AGENTS.md block the `anbase` module keeps (see the `anbase-cli` skill,
"Agent files") names the URL and the tools once this module is applied.

What lands on disk:

| File | Owner | Content |
|---|---|---|
| `apps/backend/src/lib/dev-mcp.ts` | anbase, rewritten while unedited when an answer changes or `db` comes or goes | the gate, the log ring, the endpoint, `devMcpRoutes` |
| `apps/backend/src/lib/dev-mcp-app.ts` | the project, seeded once (`extensionFile`) | `appDevMcp`: sources, tool options, tools, client checks, recorder, log ring and server info of your own |
| `apps/backend/src/routes/index.ts` | the routes barrel | gains `.use(devMcpRoutes)` first in the chain |
| `apps/backend/package.json` | - | `@anbase/mcp`, `@anbase/logger`, and `@anbase/db` with `db` |
| `.env.example` | anbase's key | `DEV_MCP_ENABLED=true` (`enableEnv`); a renamed one is taken out |

The heart of the generated file (defaults, with `db`):

```ts
export const devMcpEnabled = process.env.DEV_MCP_ENABLED === "true";

const logRing: LogRingOptions = {
  capacity: 500,
  ...appDevMcp.logRing,
};
const logs = devMcpEnabled ? createLogRing(logRing) : undefined;

/** Pass as createLogger's destination so recent_logs reads the lines; undefined (stdout, as before) while the endpoint is off. */
export const devLogDestination = logs?.destination;

// A connection of its own, not the app's pool: session state a query leaves
// behind (an advisory lock) never reaches a request.
const devConnection = createLazySingleton(() =>
  createPostgresDb({ url: databaseUrl(), schema: {}, options: { max: 1 } }),
);

const devDatabase: DevDatabase = {
  transaction: (work) =>
    devConnection.queryClient.begin((tx) =>
      work((text) => tx.unsafe(text, [], POSTGRES_JS_ONE_STATEMENT)),
    ),
};

function createDevMcpRoutes() {
  const recorder: RequestRecorderOptions = {
    capacity: 200,
    ...appDevMcp.recorder,
  };
  const dev = createDevMcpElysia({
    path: "/dev-mcp",
    recorder: createRequestRecorder(recorder),
    ...appDevMcp.elysia,
  });
  // ...sources: logs, dev.requests, dev.routes, devDatabase, packageScriptRunner(...), ...appDevMcp.sources
  // ...createMcpEndpoint({ authenticate: () => LOCAL_CALLER, allowedHosts: DEV_MCP_ENDPOINT_DEFAULTS.allowedHosts, ... })
  return dev.plugin(endpoint);
}

export const devMcpRoutes = devMcpEnabled ? createDevMcpRoutes() : off;
```

## One manual step: send the backend's logs to it

`recent_errors` and `recent_traces` record every request by themselves.
`recent_logs` reads only loggers that write to `devLogDestination`, and
the backend's logger is created in `apps/backend/src/index.ts` (or
`src/app.ts` with `backend-workers`), which anbase does not edit for this
module. Pass the destination there:

```ts
import { devLogDestination } from "./lib/dev-mcp";

const logger = createLogger({ name: "api", level: config.log.level, destination: devLogDestination });
```

While the gate is closed it is `undefined`, so the logger writes to stdout
exactly as before. Until you do this, `recent_logs` answers no lines and a
`hint` saying so. Do the same for any other logger whose lines the agent
should read.

## Tools

| Tool | Reads | Arguments |
|---|---|---|
| `recent_errors` | the newest requests that threw: route, status, request id, the error's name, message, code and stack, the lifecycle step it was thrown in | `limit` (default 20, at most 200) |
| `recent_traces` | the newest requests: method, path, matched route, status, request id, duration, and each lifecycle step's duration | `limit`, `pathPrefix` |
| `recent_logs` | the newest log lines, structured and redacted as written | `limit` (default 100, at most 500), `minLevel`, `requestId` (a trace's id gives that request's lines) |
| `list_routes` | every registered route, method and path pattern | - |
| `db_schema` | the development database as migrated: per table its columns (type, nullability, default), primary key, unique constraints, foreign keys, indexes | `schema`, `table` |
| `query_db` | one read-only SQL statement, up to `queryMaxRows` rows (bigints and dates as strings); `rowCount` is the rows returned, `truncated` says more existed | `sql` |
| `typecheck` | runs the project's own typecheck script: `ok`, exit code, the end of its output | - |

`query_db` is read only because Postgres enforces it, not because the
agent is asked to behave. Three layers each stop a different kind of harm:

- **The transaction stops writes, and only writes.** The statement runs in
  a transaction set `READ ONLY` (checked), under a `statement_timeout`, and
  is always rolled back; the adapter is proven to send one statement per
  message, so `SELECT 1; COMMIT; DROP TABLE x` fails at the server.
- **The role stops privileges checked when the query starts.** The
  statement runs as `pg_read_all_data` (`SET LOCAL ROLE`, Postgres 14 or
  later), which reads every table and may execute nothing privileged, so
  `pg_read_file` or `pg_hba_file_rules` answers SQLSTATE 42501. The local
  owner `postgres` is a superuser and can always take that role; a
  least-privilege `db.appRole` runs as itself. A session that can neither
  take it nor is plain (a superuser on Postgres 13, a role with
  `REPLICATION`, a member of `pg_read_server_files` or `pg_signal_backend`)
  is refused with `UNSAFE_EXECUTOR` before anything runs.
- **The refused names stop what the role cannot.** Some functions check
  their privilege while they run (replication slots, signals to other
  sessions), and `set_config('role','none',true)` would put the login role
  back mid-query, so `set_config` is refused outright, with the
  replication, WAL, session-lock, statistics-reset and file functions, the
  functions that run SQL from a string (`ts_stat`, `ts_rewrite`, the
  `*_to_xml` family, `dblink*`), and the catalogs that hold credentials
  (`pg_authid`, `pg_shadow`, `pg_user_mapping(s)`, `pg_subscription`).
  Answer: `QUERY_REFUSED`.

Session advisory locks (open to every role, and they outlive a rollback)
are released before and after every call, on a database connection of the
endpoint's own, so none reaches the app's pool. The text must also start
with `SELECT`, `WITH`, `TABLE`, `VALUES`, `EXPLAIN` or `SHOW`. A statement
that yields rows is sent wrapped in `LIMIT queryMaxRows + 1`, so a huge
result never reaches the backend. A Postgres error answers `QUERY_FAILED`
with its SQLSTATE: `0A000` for a data-modifying `WITH`, `42601` for
`SELECT INTO` or several statements, `25006` for `FOR UPDATE`, `42501` for
a function the role lacks (`nextval` included), `57014` for the timeout.
A function the project defines with `SECURITY DEFINER` runs as its owner;
keep such functions out of the dev database, or refuse them through
`options.refusedFunctions`. Details in the `anbase-mcp` skill, "What keeps
`query_db` read only".

`typecheck` looks for `typecheckScript` (default `typecheck`) in each of
`typecheckDirs` in order (default the project root, then `apps/backend`)
and runs it in the first whose `package.json` has it, read on every call:
with `turborepo` that is the root's `turbo run typecheck`, without it the
backend's `tsc --noEmit`. No directory with the script answers
`SCRIPT_MISSING`, listing each directory's scripts.

## Answers

| Answer | Type | Default | Effect |
|---|---|---|---|
| `dev-mcp.path` | lowercase path | `/dev-mcp` | where the endpoint answers; not under a generated mount (`/api/auth`, `/api/webhooks`, `/auth`, `auth.publishedPrefix`) |
| `dev-mcp.enableEnv` | an environment variable name | `DEV_MCP_ENABLED` | the variable whose value `true` mounts the endpoint; `.env.example` sets it |
| `dev-mcp.tools` | any of `recent_errors`, `recent_logs`, `list_routes`, `db_schema`, `query_db`, `recent_traces`, `typecheck` | all | the tools served; the database tools need the `db` module |
| `dev-mcp.loopbackOnly` | boolean | `true` | answer only clients on this machine (`127.0.0.0/8`, `::1`) that no proxy forwarded (no `Forwarded`, `X-Forwarded-For`, `X-Real-IP`, `CF-Connecting-IP`); `false` for a backend in a container (below) |
| `dev-mcp.allowedHosts` | comma-separated hostnames or bracketed IPv6 literals, or empty | empty: `localhost`, `127.0.0.1`, `[::1]` | `Host` names the endpoint answers (DNS rebinding protection); a list replaces the default, so keep `[::1]` in it if you need IPv6 loopback |
| `dev-mcp.logCapacity` | 1-10000 | `500` | log lines `recent_logs` can read back |
| `dev-mcp.requestCapacity` | 1-5000 | `200` | requests `recent_traces` and `recent_errors` can read back |
| `dev-mcp.queryMaxRows` | 1-10000 | `200` | rows `query_db` returns; the rest are counted (`rowCount`, `truncated`) |
| `dev-mcp.queryTimeoutMs` | 100-600000 | `5000` | `statement_timeout` of `query_db` and `db_schema` |
| `dev-mcp.typecheckScript` | a script name | `typecheck` | the script `typecheck` runs with `bun run` |
| `dev-mcp.typecheckDirs` | comma-separated project-relative directories (`.` the root) | `.,apps/backend` | where it looks for the script, in order |
| `dev-mcp.typecheckTimeoutSeconds` | 1-3600 | `300` | when the script and its children are stopped |
| `dev-mcp.extensionFile` | lowercase file name, or empty | `dev-mcp-app` | the seeded additions file in `apps/backend/src/lib`; empty: none |
| `dev-mcp.extensionExport` | camelCase identifier | `appDevMcp` | the object that file exports |

```sh
anbase add dev-mcp --answer dev-mcp.tools=recent_errors,recent_logs,query_db --answer dev-mcp.queryMaxRows=50 --yes
```

## Your own sources, options and tools

`dev-mcp-app.ts` is yours; `dev-mcp.ts` spreads it last, so it wins. A
tool's input schema is zod: `bun add zod` in `apps/backend` first if the
backend does not depend on it yet. This example typechecks in a generated
`api` project:

```ts
// apps/backend/src/lib/dev-mcp-app.ts
import { TOOL_EFFECT } from "@anbase/mcp";
import { DEV_REFUSED_FUNCTIONS } from "@anbase/mcp/dev";
import { mcpTool, type ToolCallContext } from "@anbase/mcp/http";
import { z } from "zod";
import type { DevMcpApp, DevMcpCaller } from "./dev-mcp";
import { currentFlags } from "./flags";

export const appDevMcp: DevMcpApp = {
  options: { queryMaxRows: 1000, refusedFunctions: [...DEV_REFUSED_FUNCTIONS, "my_admin_fn"] },
  // refusedFunctions replaces the list: spread the default, never pass a shorter one.
  tools: [
    mcpTool(
      {
        name: "feature_flags",
        title: "Feature flags",
        description: "The flags this process resolved.",
        input: z.object({}),
        output: z.object({ flags: z.record(z.string(), z.boolean()) }),
        behaviour: { effect: TOOL_EFFECT.read },
      },
      (_args, _call: ToolCallContext<DevMcpCaller>) => ({ flags: currentFlags() }),
    ),
  ],
};
```

| Field | Type | Wins over |
|---|---|---|
| `sources` | `DevToolSources` | a generated source (another `DevDatabase`, your own log ring) |
| `options` | `DevToolOptions` | tool options: limits, `refusedFunctions`, `refusedRelations`, `readKeywords`, `readRole`, `maxSqlLength`, `maxFilterLength` (the `anbase-mcp` skill); a list you set replaces the default, so spread the default into it |
| `tools` | `McpTool<DevMcpCaller>[]` | added after the generated tools |
| `elysia` | `DevMcpElysiaOptions` without `path` and `recorder` | `allowClient(address, request)`, `onRefused(request, address)`, `recordPath(path)`: who may call it (a subnet, a VPN) and what a refused client gets. The path stays the `dev-mcp.path` answer, so the AGENTS.md URL stays right |
| `recorder` | `RequestRecorderOptions` | `capacity`, `maxStackLength` |
| `logRing` | `LogRingOptions` | `capacity`, `maxLineLength`, `forward` |
| `info` | `Partial<McpServerInfo>` | the server's `name` and `version` |

Its export may not take any name `dev-mcp.ts` uses: its declarations and
imports (`logs`, `devDatabase`, `createLogRing`), the locals inside it
(`sources`, `options`, `info`, `recorder`, `dev`, `endpoint`) and the
globals it reads (`process`, `URL`, `Error`). `anbase add` refuses one
naming the clash; a `process` export would otherwise shadow the global the
gate reads.

## Changing it later

- Create-once project: `anbase add dev-mcp --force --answer dev-mcp.<key>=<value> --yes`
  rewrites `dev-mcp.ts` while it is still as generated; an edited one is kept
  with an `EDIT_KEPT` warning.
- Managed project: `anbase upgrade dev-mcp --answer dev-mcp.<key>=<value> --apply`.
- Adding or removing the `db` module rewrites an unedited `dev-mcp.ts` to add
  or drop the database tools.
- `typecheck` stops a script that runs past `typecheckTimeoutSeconds` with
  SIGTERM, then SIGKILL 5 seconds later, and kills its process group when
  the backend exits (a `bun --watch` restart included).
- `anbase remove dev-mcp` deletes the unedited `dev-mcp.ts`, takes the mount
  out of the routes barrel and `DEV_MCP_ENABLED` out of `.env.example`, and
  uninstalls `@anbase/mcp` once nothing imports it; it keeps
  `dev-mcp-app.ts` (`--seeded delete` deletes it). Remove the
  `devLogDestination` import from the backend entry yourself.
  `@anbase/db` is uninstalled the same way, once nothing in the backend
  imports it (also when the `db` module leaves).

## Gotchas

- **The gate is read when the backend starts.** Set `DEV_MCP_ENABLED=true`
  in the root `.env` (the backend's `dev` script loads it) and restart.
  Nothing reads `NODE_ENV`. A deploy that copies the root `.env` turns the
  endpoint on: keep `DEV_MCP_ENABLED` out of deployed environments; even
  then it answers only loopback clients and local `Host` names.
- **A backend in a container (the `compose` module) sees the host's
  requests from the bridge address**, so `loopbackOnly=true` refuses them
  with 403 `DEV_MCP_REMOTE_REFUSED`. Run the backend with `bun run dev` on
  the host, or set `dev-mcp.loopbackOnly=false` (compose publishes on
  `base.bindAddress`, `127.0.0.1` by default, so the port stays on this
  machine).
- **`query_db` connects as the role in `DATABASE_URL`, then runs as
  `pg_read_all_data`.** On Postgres 13 or older that role does not exist, so
  a superuser `DATABASE_URL` answers `UNSAFE_EXECUTOR`: connect as a
  non-superuser (`db.appRole`). So does a role with the `REPLICATION`
  attribute that cannot take `pg_read_all_data`. `nextval` and other functions needing more
  than SELECT answer 42501 under the read role.
- **A proxy or tunnel on the same machine** (nginx, cloudflared) connects
  from loopback for a client anywhere. The endpoint refuses any request
  carrying `Forwarded`, `X-Forwarded-For`, `X-Real-IP` or `CF-Connecting-IP`,
  but a proxy that adds none (nginx's default `proxy_pass`) makes a remote
  client look local: do not proxy the dev path, or add
  `proxy_set_header X-Forwarded-For $remote_addr;`.
- **`list_routes` lists the routes mounted on the routes barrel**, which is
  where every generated route goes; a route added straight to the app in
  `index.ts` is not listed.
- **A trace appears a moment after its request ends** (Elysia runs
  after-response hooks once the response is sent).
- **Workers**: the gate is off unless the Worker's `vars` set it, and a
  Worker request has no client address, so `loopbackOnly` refuses every
  request there. The module is for the Bun backend in local runs.

## Don't hand-roll this

Never wire a dev-only endpoint, a log buffer or a "run this SQL" route by
hand in a project anbase generated: `anbase add dev-mcp` gates it, keeps it
on this machine and enforces read-only SQL in the database, and its answers
cover the options.
