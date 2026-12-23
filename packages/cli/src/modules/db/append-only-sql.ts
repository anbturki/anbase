import { INSUFFICIENT_PRIVILEGE_SQLSTATE, quoteIdent } from "./app-role-sql";
import {
  APPEND_ONLY_OPERATION,
  type AppendOnlyOperation,
} from "./append-only-operations";

// SQLSTATE insufficient_privilege, the code a revoked grant raises too, so a
// caller handles a trigger refusal and a missing privilege the same way.
export const APPEND_ONLY_SQLSTATE = INSUFFICIENT_PRIVILEGE_SQLSTATE;

/** What each object the guard creates appends to the table's name. */
export const APPEND_ONLY_SUFFIXES = {
  function: "_append_only",
  rowTrigger: "_no_update_delete",
  updateTrigger: "_no_update",
  deleteTrigger: "_no_delete",
  truncateTrigger: "_no_truncate",
} as const;

// NAMEDATALEN - 1: Postgres silently truncates a longer identifier
// (postgresql.org/docs/current/sql-syntax-lexical.html).
export const POSTGRES_IDENTIFIER_MAX = 63;

const LONGEST_SUFFIX = Math.max(
  ...Object.values(APPEND_ONLY_SUFFIXES).map((suffix) => suffix.length),
);

/** The longest table name whose guard's object names all stay within the limit. */
export const APPEND_ONLY_TABLE_NAME_MAX =
  POSTGRES_IDENTIFIER_MAX - LONGEST_SUFFIX;

/** A table the append-only triggers guard; an empty `schema` leaves it to the search path. */
export interface AppendOnlyTarget {
  readonly schema: string;
  readonly tableName: string;
  /** Operations the guard leaves alone (default: none). */
  readonly allowed?: readonly AppendOnlyOperation[];
}

export function blocks(
  target: AppendOnlyTarget,
  operation: AppendOnlyOperation,
): boolean {
  return !target.allowed?.includes(operation);
}

export function qualifiedName(schema: string, name: string): string {
  if (schema === "") return quoteIdent(name);
  return `${quoteIdent(schema)}.${quoteIdent(name)}`;
}

export function appendOnlyTableRef(target: AppendOnlyTarget): string {
  return qualifiedName(target.schema, target.tableName);
}

function functionRef(target: AppendOnlyTarget): string {
  return qualifiedName(
    target.schema,
    `${target.tableName}${APPEND_ONLY_SUFFIXES.function}`,
  );
}

// OR REPLACE: dropping a table drops its triggers but not this function, so
// guarding a re-created table must not fail on the function left behind
// (postgresql.org/docs/current/sql-createfunction.html).
// Same pattern as 2ndQuadrant's audit-trigger (a fixed search_path on the
// function); an empty one is safe here because the body names no object.
// `reason` is anbase's own text, placed inside a SQL string literal.
export function appendOnlyFunction(
  target: AppendOnlyTarget,
  reason: string,
): string {
  return `CREATE OR REPLACE FUNCTION ${functionRef(target)}() RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION '% on %.% is not allowed: ${reason}', TG_OP, TG_TABLE_SCHEMA, TG_TABLE_NAME
    USING ERRCODE = '${APPEND_ONLY_SQLSTATE}';
END
$$;`;
}

interface RowTrigger {
  readonly suffix: string;
  readonly events: string;
}

function rowTrigger(target: AppendOnlyTarget): RowTrigger | undefined {
  const update = blocks(target, APPEND_ONLY_OPERATION.update);
  const remove = blocks(target, APPEND_ONLY_OPERATION.delete);
  if (update && remove) {
    return {
      suffix: APPEND_ONLY_SUFFIXES.rowTrigger,
      events: "UPDATE OR DELETE",
    };
  }
  if (update)
    return { suffix: APPEND_ONLY_SUFFIXES.updateTrigger, events: "UPDATE" };
  if (remove)
    return { suffix: APPEND_ONLY_SUFFIXES.deleteTrigger, events: "DELETE" };
  return undefined;
}

// Row-level for UPDATE and DELETE; TRUNCATE triggers can only be statement-level
// (PostgreSQL 17 CREATE TRIGGER).
export function appendOnlyTriggers(target: AppendOnlyTarget): string[] {
  const table = appendOnlyTableRef(target);
  const fn = functionRef(target);
  const triggers: string[] = [];
  const row = rowTrigger(target);
  if (row !== undefined) {
    const name = `${target.tableName}${row.suffix}`;
    triggers.push(
      `CREATE TRIGGER ${quoteIdent(name)} BEFORE ${row.events} ON ${table} FOR EACH ROW EXECUTE FUNCTION ${fn}();`,
    );
  }
  if (blocks(target, APPEND_ONLY_OPERATION.truncate)) {
    const name = `${target.tableName}${APPEND_ONLY_SUFFIXES.truncateTrigger}`;
    triggers.push(
      `CREATE TRIGGER ${quoteIdent(name)} BEFORE TRUNCATE ON ${table} FOR EACH STATEMENT EXECUTE FUNCTION ${fn}();`,
    );
  }
  return triggers;
}

/** The trigger function and the triggers that refuse UPDATE, DELETE and TRUNCATE, less any the target allows. */
export function appendOnlyGuard(
  target: AppendOnlyTarget,
  reason: string,
): string[] {
  return [appendOnlyFunction(target, reason), ...appendOnlyTriggers(target)];
}
