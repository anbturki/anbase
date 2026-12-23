import type { LogRing } from "@anbase/logger";

/** What `recent_logs` reads: `@anbase/logger`'s `createLogRing` satisfies it. */
export type DevLogSource = Pick<LogRing, "entries" | "written">;

/** One lifecycle step of a recorded request, as the framework timed it. */
export interface DevSpan {
  readonly event: string;
  readonly durationMs: number;
  readonly error?: string;
}

export interface DevRecordedError {
  readonly name: string;
  readonly message: string;
  readonly code?: string;
  readonly stack?: string;
  /** The lifecycle step it was thrown in. */
  readonly event: string;
}

export interface DevRequestTrace {
  readonly requestId?: string;
  readonly method: string;
  readonly path: string;
  /** The route pattern that matched (`/items/:id`), when one did. */
  readonly route?: string;
  readonly status: number;
  readonly startedAt: string;
  readonly durationMs: number;
  readonly spans: readonly DevSpan[];
  readonly error?: DevRecordedError;
}

/** What `recent_traces` and `recent_errors` read. */
export interface DevRequestSource {
  /** The newest `limit` requests, newest last. */
  traces(limit: number): readonly DevRequestTrace[];
  /** The newest `limit` requests that threw, newest last. */
  errors(limit: number): readonly DevRequestTrace[];
}

export interface DevRoute {
  readonly method: string;
  readonly path: string;
}

/** What `list_routes` reads. */
export interface DevRouteSource {
  routes(): readonly DevRoute[];
}

export type DevRow = Readonly<Record<string, unknown>>;

/**
 * Runs one SQL statement inside the transaction it was given. It must send
 * the text as a single statement the server parses on its own (the extended
 * query protocol), so text holding several statements is refused by the
 * server; `query_db` checks that before it runs anything.
 */
export type DevSqlExecute = (text: string) => Promise<readonly DevRow[]>;

/**
 * What `query_db` and `db_schema` read through. `transaction` runs `work` in
 * one transaction and rolls it back when `work` throws; the guard makes it
 * read only and always throws out of it, so nothing is ever committed.
 * Its result is not read, so a driver's own transaction type fits as it is.
 */
export interface DevDatabase {
  transaction(
    work: (execute: DevSqlExecute) => Promise<unknown>,
  ): Promise<unknown>;
}

/**
 * The query options that make postgres.js send a statement through the
 * extended query protocol, which carries one statement per message. Its
 * `unsafe` reads `simple` (src/index.js, 3.4.x) though its types leave it
 * out; `query_db` proves the adapter refuses several statements before it
 * runs any, so a release that drops it fails closed.
 */
export const POSTGRES_JS_ONE_STATEMENT = {
  prepare: false,
  simple: false,
} as const;

export interface DevScriptResult {
  readonly script: string;
  /** The directory it ran in. */
  readonly cwd: string;
  readonly command: readonly string[];
  readonly exitCode: number | null;
  readonly timedOut: boolean;
  readonly durationMs: number;
  /** The last characters of stdout and stderr together. */
  readonly output: string;
  readonly truncated: boolean;
}

/** What `typecheck` runs. */
export interface DevScriptRunner {
  run(): Promise<DevScriptResult>;
}

/** Every source a dev endpoint can read; a tool is served only when its source is given. */
export interface DevToolSources {
  logs?: DevLogSource;
  requests?: DevRequestSource;
  routes?: DevRouteSource;
  database?: DevDatabase;
  typecheck?: DevScriptRunner;
}
