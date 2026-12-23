import { LOG_RING_DEFAULTS } from "@anbase/logger/defaults";

/** The tools a dev MCP endpoint can serve; each is served only when its source is given. */
export const DEV_TOOL_NAMES = [
  "recent_errors",
  "recent_logs",
  "list_routes",
  "db_schema",
  "query_db",
  "recent_traces",
  "typecheck",
] as const;
export type DevToolName = (typeof DEV_TOOL_NAMES)[number];
export const DEV_TOOL = {
  recent_errors: "recent_errors",
  recent_logs: "recent_logs",
  list_routes: "list_routes",
  db_schema: "db_schema",
  query_db: "query_db",
  recent_traces: "recent_traces",
  typecheck: "typecheck",
} as const satisfies { readonly [K in DevToolName]: K };

/** The defaults `devTools`, the query guard, the script runner and the request recorder fill in for an option left out. */
export const DEV_TOOLS_DEFAULTS = {
  /** Lines `recent_logs` returns when the caller names no limit, and the most it ever returns. */
  logLimit: 100,
  maxLogLimit: 500,
  /** Requests `recent_traces` and errors `recent_errors` return by default, and the most either returns. */
  traceLimit: 20,
  maxTraceLimit: 200,
  /** Rows `query_db` returns; the rest are counted and dropped. */
  queryMaxRows: 200,
  /** Postgres `statement_timeout` for each `query_db` and `db_schema` call. */
  queryTimeoutMs: 5_000,
  /**
   * The role `query_db` switches to (`SET LOCAL ROLE`) before it runs
   * caller SQL: Postgres 14's predefined role that reads every table and
   * nothing else, no server files, no signals, no superuser rights.
   */
  readRole: "pg_read_all_data",
  /** Longest SQL `query_db` takes, and longest filter text (`schema`, `table`, `pathPrefix`, `requestId`). */
  maxSqlLength: 20_000,
  maxFilterLength: 200,
  /** Log lines a dev endpoint's log ring keeps: the ring's own default. */
  logCapacity: LOG_RING_DEFAULTS.capacity,
  /** Requests the recorder keeps; the oldest go first. */
  requestCapacity: 200,
  /** Characters of an error's stack kept in a recorded request. */
  maxStackLength: 4_000,
  /** The package script `typecheck` runs, and the command it runs it with. */
  typecheckScript: "typecheck",
  scriptCommand: ["bun", "run"],
  /** How long a script may run before it and its children are stopped. */
  scriptTimeoutMs: 300_000,
  /** After a timeout's SIGTERM, how long before the script's group gets SIGKILL. */
  scriptKillGraceMs: 5_000,
  /** After the script exits, how long to wait for output pipes a left-behind child holds open. */
  scriptExitSettleMs: 1_000,
  /** Characters of a script's output kept: its last ones, where errors are. */
  maxScriptOutput: 20_000,
  /** Schemas `db_schema` leaves out. */
  excludedSchemas: ["pg_catalog", "information_schema"],
} as const;

/** Where the dev endpoint answers, and the `Host` names it accepts (the MCP SDK's `localhostAllowedHostnames()`). */
export const DEV_MCP_ENDPOINT_DEFAULTS = {
  path: "/dev-mcp",
  allowedHosts: ["localhost", "127.0.0.1", "[::1]"],
} as const;
