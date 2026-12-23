import { LOG_LEVELS, type LogLevel } from "@anbase/logger";
import { z } from "zod";
import { TOOL_EFFECT } from "../annotations";
import { type McpTool, mcpTool } from "../endpoint/tool";
import {
  COLUMNS_SQL,
  CONSTRAINTS_SQL,
  describeTables,
  INDEXES_SQL,
} from "./db-schema";
import {
  DEV_TOOL,
  DEV_TOOL_NAMES,
  DEV_TOOLS_DEFAULTS,
  type DevToolName,
} from "./defaults";
import { jsonRow } from "./json-rows";
import type {
  DevDatabase,
  DevLogSource,
  DevRequestSource,
  DevRouteSource,
  DevScriptRunner,
  DevToolSources,
} from "./ports";
import { runOwnReadOnlyQuery, runReadOnlyQuery } from "./read-only-sql";
import {
  DEV_READ_KEYWORDS,
  DEV_REFUSED_FUNCTIONS,
  DEV_REFUSED_RELATIONS,
} from "./statement-check";

export interface DevToolOptions {
  /** The tools to serve, of those whose source is given. Default: every one. */
  tools?: readonly DevToolName[];
  /** Default `limit` of `recent_logs`, and the largest a caller may ask for. */
  logLimit?: number;
  maxLogLimit?: number;
  /** Default `limit` of `recent_traces` and `recent_errors`, and the largest a caller may ask for. */
  traceLimit?: number;
  maxTraceLimit?: number;
  /** Rows `query_db` returns. */
  queryMaxRows?: number;
  /** Postgres `statement_timeout` for `query_db` and `db_schema`, in milliseconds. */
  queryTimeoutMs?: number;
  /** Function names `query_db` refuses. Default: `DEV_REFUSED_FUNCTIONS`. */
  refusedFunctions?: readonly string[];
  /** Relation names `query_db` refuses. Default: `DEV_REFUSED_RELATIONS`. */
  refusedRelations?: readonly string[];
  /** First keywords `query_db` lets through. Default: `DEV_READ_KEYWORDS`. */
  readKeywords?: readonly string[];
  /** The role `query_db` runs caller SQL as. Default: `pg_read_all_data`. */
  readRole?: string;
  /** Longest SQL `query_db` takes, and longest filter text. */
  maxSqlLength?: number;
  maxFilterLength?: number;
  /** Schemas `db_schema` leaves out. */
  excludedSchemas?: readonly string[];
}

type Resolved = Required<DevToolOptions>;

const READ = { effect: TOOL_EFFECT.read } as const;
const LOG_FLOORS = LOG_LEVELS.filter(
  (level): level is Exclude<LogLevel, "silent"> => level !== "silent",
);
const NO_LOGS_HINT =
  "No line has reached this log source yet: check that the project's logger writes to it (createLogger's destination).";

const record = z.record(z.string(), z.unknown());
function filterText(options: Resolved) {
  return z.string().min(1).max(options.maxFilterLength);
}

function limitInput(max: number, fallback: number) {
  return z.number().int().min(1).max(max).default(fallback);
}

function logsTool<P>(logs: DevLogSource, options: Resolved): McpTool<P> {
  return mcpTool(
    {
      name: DEV_TOOL.recent_logs,
      title: "Recent logs",
      description:
        "The newest lines the server logged, newest last, as structured records (redacted as written). Filter by minimum level or request id.",
      input: z.object({
        limit: limitInput(options.maxLogLimit, options.logLimit),
        minLevel: z.enum(LOG_FLOORS).optional(),
        requestId: filterText(options).optional(),
      }),
      output: z.object({
        lines: z.array(record),
        written: z.number(),
        hint: z.string().optional(),
      }),
      behaviour: READ,
    },
    (args) => ({
      lines: [...logs.entries(args)],
      written: logs.written,
      hint: logs.written === 0 ? NO_LOGS_HINT : undefined,
    }),
  );
}

const traceSchema = z.array(record);

function errorsTool<P>(
  requests: DevRequestSource,
  options: Resolved,
): McpTool<P> {
  return mcpTool(
    {
      name: DEV_TOOL.recent_errors,
      title: "Recent errors",
      description:
        "The newest requests that threw, newest last: the error's name, message, code and stack, the lifecycle step it was thrown in, the route and status. Errors outside a request are in recent_logs at minLevel error.",
      input: z.object({
        limit: limitInput(options.maxTraceLimit, options.traceLimit),
      }),
      output: z.object({ errors: traceSchema }),
      behaviour: READ,
    },
    (args) => ({ errors: [...requests.errors(args.limit)] }),
  );
}

function tracesTool<P>(
  requests: DevRequestSource,
  options: Resolved,
): McpTool<P> {
  return mcpTool(
    {
      name: DEV_TOOL.recent_traces,
      title: "Recent traces",
      description:
        "The newest requests, newest last: method, path, matched route, status, request id, total duration and each lifecycle step's duration. Use the request id with recent_logs to read what the request logged.",
      input: z.object({
        limit: limitInput(options.maxTraceLimit, options.traceLimit),
        pathPrefix: filterText(options).optional(),
      }),
      output: z.object({ traces: traceSchema }),
      behaviour: READ,
    },
    (args) => {
      const all = requests.traces(options.maxTraceLimit);
      const prefix = args.pathPrefix;
      const matching =
        prefix === undefined
          ? all
          : all.filter((trace) => trace.path.startsWith(prefix));
      return { traces: matching.slice(-args.limit) };
    },
  );
}

function routesTool<P>(routes: DevRouteSource): McpTool<P> {
  return mcpTool(
    {
      name: DEV_TOOL.list_routes,
      title: "List routes",
      description:
        "Every route the server registered: method and path pattern, sorted by path.",
      input: z.object({}),
      output: z.object({
        routes: z.array(z.object({ method: z.string(), path: z.string() })),
      }),
      behaviour: READ,
    },
    () => {
      const sorted = [...routes.routes()].sort(
        (a, b) =>
          a.path.localeCompare(b.path) || a.method.localeCompare(b.method),
      );
      return { routes: sorted.map(({ method, path }) => ({ method, path })) };
    },
  );
}

function schemaTool<P>(database: DevDatabase, options: Resolved): McpTool<P> {
  const sql = { timeoutMs: options.queryTimeoutMs };
  return mcpTool(
    {
      name: DEV_TOOL.db_schema,
      title: "Database schema",
      description:
        "The development database's tables as they are now (after migrations): columns with type, nullability and default, primary key, unique constraints, foreign keys and indexes. Filter by schema or table name.",
      input: z.object({
        schema: filterText(options).optional(),
        table: filterText(options).optional(),
      }),
      output: z.object({ tables: z.array(record) }),
      behaviour: READ,
    },
    async (args) => {
      const columns = await runOwnReadOnlyQuery(database, COLUMNS_SQL, sql);
      const constraints = await runOwnReadOnlyQuery(
        database,
        CONSTRAINTS_SQL,
        sql,
      );
      const indexes = await runOwnReadOnlyQuery(database, INDEXES_SQL, sql);
      const tables = describeTables(
        { columns, constraints, indexes },
        { excludedSchemas: options.excludedSchemas, ...args },
      );
      return { tables };
    },
  );
}

function queryTool<P>(database: DevDatabase, options: Resolved): McpTool<P> {
  return mcpTool(
    {
      name: DEV_TOOL.query_db,
      title: "Query the database",
      description: `Runs one read-only SQL statement against the development database and returns up to ${options.queryMaxRows} rows (truncated says more existed). It must start with ${options.readKeywords.join(", ")}; it runs in a READ ONLY transaction that is always rolled back, as a role that reads tables only, under a ${options.queryTimeoutMs} ms statement timeout. A refusal answers QUERY_REFUSED, a Postgres error QUERY_FAILED with its SQLSTATE.`,
      input: z.object({ sql: z.string().min(1).max(options.maxSqlLength) }),
      output: z.object({
        columns: z.array(z.string()),
        rows: z.array(record),
        rowCount: z.number(),
        truncated: z.boolean(),
      }),
      behaviour: READ,
    },
    async (args) => {
      const rows = await runReadOnlyQuery(database, args.sql, {
        timeoutMs: options.queryTimeoutMs,
        refusedFunctions: options.refusedFunctions,
        refusedRelations: options.refusedRelations,
        readKeywords: options.readKeywords,
        readRole: options.readRole,
        maxRows: options.queryMaxRows,
      });
      const kept = rows.slice(0, options.queryMaxRows).map(jsonRow);
      return {
        columns: Object.keys(rows[0] ?? {}),
        rows: kept,
        rowCount: kept.length,
        truncated: rows.length > kept.length,
      };
    },
  );
}

function typecheckTool<P>(runner: DevScriptRunner): McpTool<P> {
  return mcpTool(
    {
      name: DEV_TOOL.typecheck,
      title: "Typecheck",
      description:
        "Runs the project's own typecheck script and returns whether it passed, its exit code and the end of its output (where the errors are). A call made while one runs gets that run's result.",
      input: z.object({}),
      output: z.object({
        ok: z.boolean(),
        script: z.string(),
        cwd: z.string(),
        command: z.array(z.string()),
        exitCode: z.number().nullable(),
        timedOut: z.boolean(),
        durationMs: z.number(),
        output: z.string(),
        truncated: z.boolean(),
      }),
      behaviour: { ...READ, idempotent: false },
    },
    async () => {
      const result = await runner.run();
      return {
        ...result,
        ok: result.exitCode === 0 && !result.timedOut,
        command: [...result.command],
      };
    },
  );
}

function resolve(options: DevToolOptions): Resolved {
  return {
    tools: options.tools ?? DEV_TOOL_NAMES,
    logLimit: options.logLimit ?? DEV_TOOLS_DEFAULTS.logLimit,
    maxLogLimit: options.maxLogLimit ?? DEV_TOOLS_DEFAULTS.maxLogLimit,
    traceLimit: options.traceLimit ?? DEV_TOOLS_DEFAULTS.traceLimit,
    maxTraceLimit: options.maxTraceLimit ?? DEV_TOOLS_DEFAULTS.maxTraceLimit,
    queryMaxRows: options.queryMaxRows ?? DEV_TOOLS_DEFAULTS.queryMaxRows,
    queryTimeoutMs: options.queryTimeoutMs ?? DEV_TOOLS_DEFAULTS.queryTimeoutMs,
    refusedFunctions: options.refusedFunctions ?? DEV_REFUSED_FUNCTIONS,
    refusedRelations: options.refusedRelations ?? DEV_REFUSED_RELATIONS,
    readKeywords: options.readKeywords ?? DEV_READ_KEYWORDS,
    readRole: options.readRole ?? DEV_TOOLS_DEFAULTS.readRole,
    maxSqlLength: options.maxSqlLength ?? DEV_TOOLS_DEFAULTS.maxSqlLength,
    maxFilterLength:
      options.maxFilterLength ?? DEV_TOOLS_DEFAULTS.maxFilterLength,
    excludedSchemas:
      options.excludedSchemas ?? DEV_TOOLS_DEFAULTS.excludedSchemas,
  };
}

type ToolBuilder<P> = (options: Resolved) => McpTool<P> | undefined;

function builders<P>(
  sources: DevToolSources,
): Record<DevToolName, ToolBuilder<P>> {
  const { logs, requests, routes, database, typecheck } = sources;
  return {
    [DEV_TOOL.recent_errors]: (options) =>
      requests && errorsTool(requests, options),
    [DEV_TOOL.recent_logs]: (options) => logs && logsTool(logs, options),
    [DEV_TOOL.list_routes]: () => routes && routesTool(routes),
    [DEV_TOOL.db_schema]: (options) =>
      database && schemaTool(database, options),
    [DEV_TOOL.query_db]: (options) => database && queryTool(database, options),
    [DEV_TOOL.recent_traces]: (options) =>
      requests && tracesTool(requests, options),
    [DEV_TOOL.typecheck]: () => typecheck && typecheckTool(typecheck),
  };
}

/**
 * The dev introspection tools for `createMcpEndpoint`'s `tools`: one per
 * source given (logs, requests, routes, database, typecheck), limited to
 * `options.tools`. Every tool only reads; `query_db` is enforced read only.
 */
export function devTools<Principal>(
  sources: DevToolSources,
  options: DevToolOptions = {},
): McpTool<Principal>[] {
  const resolved = resolve(options);
  const build = builders<Principal>(sources);
  return resolved.tools
    .map((name) => build[name](resolved))
    .filter((tool): tool is McpTool<Principal> => tool !== undefined);
}
