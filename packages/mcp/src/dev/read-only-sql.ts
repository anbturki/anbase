import { BadRequestError } from "@anbase/errors";
import { DEV_TOOLS_DEFAULTS } from "./defaults";
import type { DevDatabase, DevRow, DevSqlExecute } from "./ports";
import { positiveInteger } from "./positive-integer";
import {
  DEV_SQL_ERROR_CODE,
  queryFailed,
  sqlError,
  sqlState,
} from "./sql-errors";
import {
  assertReadStatement,
  DEV_ROW_SOURCE_KEYWORDS,
  firstKeyword,
  type StatementCheckOptions,
} from "./statement-check";

export interface ReadOnlySqlOptions extends StatementCheckOptions {
  /** Postgres `statement_timeout`, in milliseconds. Default: `DEV_TOOLS_DEFAULTS.queryTimeoutMs`. */
  timeoutMs?: number;
  /** The role caller SQL runs as (`SET LOCAL ROLE`). Default: `DEV_TOOLS_DEFAULTS.readRole`. */
  readRole?: string;
  /**
   * Rows fetched at most: a statement that yields rows (SELECT, WITH, TABLE,
   * VALUES) is wrapped as a subquery with `LIMIT maxRows + 1`, so the server
   * never sends more and the caller can tell there were more. Default: no limit.
   */
  maxRows?: number;
}

/**
 * Predefined roles whose members can act outside a transaction: read or
 * write server files, run server programs, signal other sessions.
 */
export const DEV_RISKY_ROLES = [
  "pg_read_server_files",
  "pg_write_server_files",
  "pg_execute_server_program",
  "pg_signal_backend",
] as const;

// Postgres SQLSTATE 42601, syntax_error: what a server answers when one
// extended-protocol statement holds several commands.
const MULTIPLE_COMMANDS_STATE = "42601";
const MULTI_STATEMENT_PROBE = "SELECT 1; SELECT 1";
const READ_ONLY_SETTING = "transaction_read_only";
const SETTING_ON = "on";
const ROLE_NAME = /^[a-z_][a-z0-9_]{0,62}$/;
// Session-level advisory locks outlive a rollback; released at the start and
// end of every call, so none stays on the connection.
const RELEASE_SESSION_LOCKS = "SELECT pg_advisory_unlock_all()";
// What may follow the statement: whitespace, `;`, a `--` comment (with no
// quote after the dashes, so a `--` inside a string is not taken for one) and
// a `/* */` comment. Stripped before wrapping, so the wrapper's `)` is not
// commented out or put after a `;`.
const TRAILING_NOISE = [
  /\s+$/,
  /;$/,
  /--[^\n'"]*$/,
  /\/\*(?:(?!\/\*)[\s\S])*?\*\/$/,
];
const WRAPPED_ALIAS = "dev_query";

class RolledBack {
  constructor(readonly rows: readonly DevRow[]) {}
}

function unsafeExecutor(message: string) {
  return sqlError(DEV_SQL_ERROR_CODE.UNSAFE_EXECUTOR, message);
}

function quotedList(names: readonly string[]): string {
  return names.map((name) => `'${name}'`).join(", ");
}

function readRoleOf(options: ReadOnlySqlOptions): string {
  const role = options.readRole ?? DEV_TOOLS_DEFAULTS.readRole;
  if (!ROLE_NAME.test(role)) {
    throw new RangeError(
      `readRole must be a lowercase role name, not ${role}.`,
    );
  }
  return role;
}

function privilegesQuery(readRole: string): string {
  const memberOf = (names: string) =>
    `EXISTS (SELECT 1 FROM pg_roles t WHERE t.rolname IN (${names}) AND pg_has_role(current_user, t.oid, 'MEMBER'))`;
  return `SELECT r.rolsuper AS superuser, r.rolreplication AS replication, ${memberOf(quotedList([readRole]))} AS can_read, ${memberOf(quotedList(DEV_RISKY_ROLES))} AS risky FROM pg_roles r WHERE r.rolname = current_user`;
}

/** No superuser, no REPLICATION attribute (replication slots), no file, program or signal role. */
function isPlain(row: DevRow | undefined): boolean {
  return (
    row?.superuser === false && row.replication === false && row.risky === false
  );
}

/**
 * Takes privileged functions out of reach before caller SQL runs: switches
 * to `readRole` where the session may (and checks the role it lands in is
 * plain), and refuses a session that cannot switch and is not plain itself.
 * The function list keeps caller SQL from switching back (`set_config`).
 */
async function dropToReadRole(
  execute: DevSqlExecute,
  readRole: string,
): Promise<void> {
  const [row] = await execute(privilegesQuery(readRole));
  if (row?.can_read === true) {
    await execute(`SET LOCAL ROLE "${readRole}"`);
    const [switched] = await execute(privilegesQuery(readRole));
    if (isPlain(switched)) return;
    throw unsafeExecutor(
      `${readRole} is a superuser, has REPLICATION or is a member of ${DEV_RISKY_ROLES.join(", ")}, so nothing was run.`,
    );
  }
  if (isPlain(row)) return;
  throw unsafeExecutor(
    `The database role is a superuser, has REPLICATION or is a member of ${DEV_RISKY_ROLES.join(", ")}, and cannot switch to ${readRole} (Postgres 14 or later), so SQL could act outside the transaction; nothing was run. Connect as a role without those rights, or grant it ${readRole}.`,
  );
}

async function assertReadOnly(execute: DevSqlExecute): Promise<void> {
  await execute("SET TRANSACTION READ ONLY");
  const [setting] = await execute(`SHOW ${READ_ONLY_SETTING}`);
  if (setting?.[READ_ONLY_SETTING] !== SETTING_ON) {
    throw unsafeExecutor(
      "The transaction did not become read only, so nothing was run.",
    );
  }
}

interface Statement {
  readonly text: string;
  readonly timeoutMs: number;
  /** The role to drop to, for caller SQL; undefined for SQL this package wrote. */
  readonly readRole?: string;
}

async function readOnlyStatement(
  execute: DevSqlExecute,
  statement: Statement,
): Promise<never> {
  await assertReadOnly(execute);
  await execute(RELEASE_SESSION_LOCKS);
  if (statement.readRole !== undefined)
    await dropToReadRole(execute, statement.readRole);
  await execute(`SET LOCAL statement_timeout = ${statement.timeoutMs}`);
  const rows = await execute(statement.text);
  await execute(RELEASE_SESSION_LOCKS);
  throw new RolledBack(rows);
}

/** After a statement failed (the transaction aborted before its own release), releases session locks in a fresh one. */
async function releaseAfterFailure(database: DevDatabase): Promise<void> {
  try {
    await database.transaction((execute) => execute(RELEASE_SESSION_LOCKS));
  } catch {
    // The failure the caller sees is the statement's own.
  }
}

/** Runs one statement in a read-only transaction that is always rolled back, and returns its rows. */
async function inReadOnlyTransaction(
  database: DevDatabase,
  statement: Statement,
): Promise<readonly DevRow[]> {
  try {
    await database.transaction((execute) =>
      readOnlyStatement(execute, statement),
    );
  } catch (outcome) {
    if (outcome instanceof RolledBack) return outcome.rows;
    await releaseAfterFailure(database);
    if (outcome instanceof BadRequestError) throw outcome;
    throw queryFailed(outcome);
  }
  throw queryFailed(new Error("The transaction ended without a result."));
}

const singleStatementChecks = new WeakMap<DevDatabase, Promise<void>>();

async function probeSingleStatement(database: DevDatabase): Promise<void> {
  try {
    await database.transaction((execute) => execute(MULTI_STATEMENT_PROBE));
  } catch (error) {
    if (sqlState(error) === MULTIPLE_COMMANDS_STATE) return;
    throw queryFailed(error);
  }
  throw unsafeExecutor(
    "The database adapter runs several statements sent as one, so a statement could leave the read-only transaction; nothing was run. Send each statement through the extended query protocol (postgres.js: unsafe(text, [], POSTGRES_JS_ONE_STATEMENT)).",
  );
}

/** Proves once per adapter that it refuses several statements sent as one; a failed probe is tried again next time. */
function assertSingleStatement(database: DevDatabase): Promise<void> {
  const known = singleStatementChecks.get(database);
  if (known !== undefined) return known;
  const check = probeSingleStatement(database);
  singleStatementChecks.set(database, check);
  check.catch(() => singleStatementChecks.delete(database));
  return check;
}

function timeoutOf(options: ReadOnlySqlOptions): number {
  return positiveInteger(
    options.timeoutMs ?? DEV_TOOLS_DEFAULTS.queryTimeoutMs,
    "timeoutMs",
  );
}

function withoutTrailingNoise(text: string): string {
  let rest = text;
  for (;;) {
    const pattern = TRAILING_NOISE.find((noise) => noise.test(rest));
    if (pattern === undefined) return rest;
    rest = rest.replace(pattern, "");
  }
}

/** `text` as a subquery under `LIMIT maxRows + 1` when it yields rows; as it is otherwise. */
function limited(text: string, maxRows: number | undefined): string {
  if (maxRows === undefined) return text;
  const keyword = firstKeyword(text);
  const yieldsRows: readonly string[] = DEV_ROW_SOURCE_KEYWORDS;
  if (keyword === undefined || !yieldsRows.includes(keyword)) return text;
  const limit = positiveInteger(maxRows, "maxRows") + 1;
  const body = withoutTrailingNoise(text);
  return `SELECT * FROM (\n${body}\n) AS ${WRAPPED_ALIAS} LIMIT ${limit}`;
}

/**
 * Runs SQL a caller wrote, read only. The transaction is what stops writes;
 * effects a transaction cannot undo (server files, signals, session locks)
 * are stopped by the role it runs as:
 *
 * 1. Refused unless it starts with a read keyword and names no refused function.
 * 2. Refused unless the adapter is proven to send one statement per message.
 * 3. Run in a transaction set READ ONLY (checked), as `readRole` (or refused
 *    when the session holds file or signal rights it cannot drop), under a
 *    statement timeout, with session locks released, and always rolled back.
 */
export async function runReadOnlyQuery(
  database: DevDatabase,
  text: string,
  options: ReadOnlySqlOptions = {},
): Promise<readonly DevRow[]> {
  assertReadStatement(text, options);
  const statement: Statement = {
    text: limited(text, options.maxRows),
    timeoutMs: timeoutOf(options),
    readRole: readRoleOf(options),
  };
  await assertSingleStatement(database);
  return inReadOnlyTransaction(database, statement);
}

/** Runs SQL this package wrote (no caller text) through the same read-only, rolled-back transaction, as the session's own role. */
export function runOwnReadOnlyQuery(
  database: DevDatabase,
  text: string,
  options: Pick<ReadOnlySqlOptions, "timeoutMs"> = {},
): Promise<readonly DevRow[]> {
  return inReadOnlyTransaction(database, {
    text,
    timeoutMs: timeoutOf(options),
  });
}
