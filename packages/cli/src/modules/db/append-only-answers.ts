import type { AnswerSpecs } from "../../answers";
import { APP_ROLE_DEFAULTS } from "./app-role-answers";
import {
  APPEND_ONLY_OPERATIONS,
  type AppendOnlyOperation,
  inOperationOrder,
  isAppendOnlyOperation,
} from "./append-only-operations";
import {
  APPEND_ONLY_TABLE_NAME_MAX,
  type AppendOnlyTarget,
  POSTGRES_IDENTIFIER_MAX,
} from "./append-only-sql";

export const APPEND_ONLY_TABLES_ANSWER = "appendOnlyTables";
export const APPEND_ONLY_ALLOW_ANSWER = "appendOnlyAllow";

export const APPEND_ONLY_DEFAULT = "";

function identifier(max: number): string {
  return `[a-z_][a-z0-9_]{0,${max - 1}}`;
}

// A longer table name would be truncated inside the guard's object names,
// so two tables could share a trigger name.
const ENTRY = `(?:${identifier(POSTGRES_IDENTIFIER_MAX)}\\.)?${identifier(APPEND_ONLY_TABLE_NAME_MAX)}`;
const TABLE_LIST = new RegExp(`^(?:${ENTRY}(?:,${ENTRY})*)?$`);
const TABLE_LIST_FORMAT = `empty (off) or comma-separated table names, each optionally <schema>.<table>: lowercase letters, digits and underscores, a table name ${APPEND_ONLY_TABLE_NAME_MAX} characters at most`;

const ALLOW_ENTRY = `${ENTRY}:(?:${APPEND_ONLY_OPERATIONS.join("|")})`;
const ALLOW_LIST = new RegExp(`^(?:${ALLOW_ENTRY}(?:,${ALLOW_ENTRY})*)?$`);
const ALLOW_LIST_FORMAT = `empty (none) or comma-separated <table>:<operation> entries, each table one appendOnlyTables lists and each operation one of ${APPEND_ONLY_OPERATIONS.join(", ")}`;

const SCHEMA_SEPARATOR = ".";
const OPERATION_SEPARATOR = ":";

export const appendOnlyAnswerSpecs: AnswerSpecs = {
  [APPEND_ONLY_TABLES_ANSWER]: {
    kind: "text",
    pattern: TABLE_LIST,
    format: TABLE_LIST_FORMAT,
    description: `Tables whose rows can never be updated, deleted or truncated: a custom migration adds triggers that refuse it, and with appRole it revokes UPDATE and DELETE from the role. A bare name is in appRoleSchema (default: empty, off).`,
    default: APPEND_ONLY_DEFAULT,
  },
  [APPEND_ONLY_ALLOW_ANSWER]: {
    kind: "text",
    pattern: ALLOW_LIST,
    format: ALLOW_LIST_FORMAT,
    description: `Operations an append-only table keeps, as <table>:<operation> entries (${APPEND_ONLY_OPERATIONS.join(", ")}), e.g. event:delete for a retention job: its guard leaves them alone, and the app role keeps that grant. Fixed once the table is guarded (default: empty, every operation refused).`,
    default: APPEND_ONLY_DEFAULT,
  },
};

function toTarget(entry: string, defaultSchema: string): AppendOnlyTarget {
  const separator = entry.indexOf(SCHEMA_SEPARATOR);
  if (separator === -1) return { schema: defaultSchema, tableName: entry };
  return {
    schema: entry.slice(0, separator),
    tableName: entry.slice(separator + 1),
  };
}

export function targetKey(target: AppendOnlyTarget): string {
  return `${target.schema}${SCHEMA_SEPARATOR}${target.tableName}`;
}

// Code-unit order, the same on every machine: localeCompare follows the locale.
function byKey(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

type RawAnswers = Readonly<Record<string, unknown>>;

function listAnswer(
  answers: RawAnswers,
  key: string,
  pattern: RegExp,
  format: string,
): string {
  const value = answers[key] ?? APPEND_ONLY_DEFAULT;
  if (typeof value !== "string" || !pattern.test(value)) {
    throw new Error(`db: ${key} must be ${format}, not ${String(value)}.`);
  }
  return value;
}

function entriesOf(value: string): string[] {
  return value === APPEND_ONLY_DEFAULT ? [] : value.split(",");
}

/** `<schema>.<table>` keys to the operations `appendOnlyAllow` names for them. */
function allowedByKey(
  answers: RawAnswers,
  schema: string,
): Map<string, AppendOnlyOperation[]> {
  const value = listAnswer(
    answers,
    APPEND_ONLY_ALLOW_ANSWER,
    ALLOW_LIST,
    ALLOW_LIST_FORMAT,
  );
  const allowed = new Map<string, AppendOnlyOperation[]>();
  for (const entry of entriesOf(value)) {
    const separator = entry.lastIndexOf(OPERATION_SEPARATOR);
    const operation = entry.slice(separator + 1);
    if (!isAppendOnlyOperation(operation)) continue;
    const key = targetKey(toTarget(entry.slice(0, separator), schema));
    allowed.set(key, [...(allowed.get(key) ?? []), operation]);
  }
  return allowed;
}

function withAllowed(
  target: AppendOnlyTarget,
  operations: readonly AppendOnlyOperation[] | undefined,
): AppendOnlyTarget {
  if (operations === undefined) return target;
  const allowed = inOperationOrder(operations);
  if (allowed.length === APPEND_ONLY_OPERATIONS.length) {
    throw new Error(
      `db: ${APPEND_ONLY_ALLOW_ANSWER} allows every operation on ${targetKey(target)}, so nothing about it is append-only: take it out of ${APPEND_ONLY_TABLES_ANSWER}.`,
    );
  }
  return { ...target, allowed };
}

function refuseUnlisted(
  allowed: ReadonlyMap<string, unknown>,
  listed: ReadonlyMap<string, unknown>,
): void {
  const unlisted = [...allowed.keys()].filter((key) => !listed.has(key));
  if (!unlisted.length) return;
  throw new Error(
    `db: ${APPEND_ONLY_ALLOW_ANSWER} names ${unlisted.join(", ")}, which ${APPEND_ONLY_TABLES_ANSWER} does not list: add the table there too, or take its entries out.`,
  );
}

function defaultSchema(answers: RawAnswers): string {
  const schema = answers.appRoleSchema ?? APP_ROLE_DEFAULTS.appRoleSchema;
  if (typeof schema !== "string") {
    throw new Error(
      `db: appRoleSchema must be a string, not ${String(schema)}.`,
    );
  }
  return schema;
}

/**
 * The tables the answer names, each with its schema and the operations it
 * keeps, sorted and without repeats. Answers come back untyped from the
 * manifest, so they are checked here too.
 */
export function resolveAppendOnlyTables(
  answers: RawAnswers,
): AppendOnlyTarget[] {
  const value = listAnswer(
    answers,
    APPEND_ONLY_TABLES_ANSWER,
    TABLE_LIST,
    TABLE_LIST_FORMAT,
  );
  const schema = defaultSchema(answers);
  const allowed = allowedByKey(answers, schema);
  const targets = new Map<string, AppendOnlyTarget>();
  for (const entry of entriesOf(value)) {
    const target = toTarget(entry, schema);
    targets.set(targetKey(target), target);
  }
  refuseUnlisted(allowed, targets);
  const sorted = [...targets.entries()].sort(([a], [b]) => byKey(a, b));
  return sorted.map(([key, target]) => withAllowed(target, allowed.get(key)));
}
