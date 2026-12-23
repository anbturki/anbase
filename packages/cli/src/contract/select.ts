import { createHash } from "node:crypto";
import { VALUE_FLAG } from "../commands/flags";
import { closestMatch } from "../flags/suggest";
import { CliError } from "./cli-error";
import { CLI_ERROR_CODE } from "./codes";
import { flagSpelling } from "./spelling";

/** `--limit` when it is not given, and the most one page may hold. */
export const PAGE_LIMITS = {
  default: 50,
  max: 1000,
} as const;

const FIELD_SEPARATOR = ",";
const CURSOR_SEPARATOR = ":";
const CURSOR_ENCODING = "base64url";
const WHOLE_NUMBER = /^\d+$/;

function invalidValue(
  flag: string,
  message: string,
  suggestion?: string,
): CliError {
  return new CliError({
    code: CLI_ERROR_CODE.INVALID_FLAG_VALUE,
    message,
    param: flagSpelling(flag),
    suggestion,
  });
}

/** Refuses flags that only shape the --json result when the run prints for a person. */
export function assertJsonOnly(
  json: boolean,
  given: Readonly<Record<string, string | undefined>>,
): void {
  if (json) return;
  const named = Object.entries(given)
    .filter(([, value]) => value !== undefined)
    .map(([flag]) => flagSpelling(flag));
  const [first] = named;
  if (first === undefined) return;
  throw new CliError({
    code: CLI_ERROR_CODE.INVALID_FLAG_VALUE,
    message: `These flags only shape the --json result: ${named.join(", ")}. Add --json, or leave them out.`,
    param: first,
  });
}

/** `--fields a,b` checked against `allowed`; `always` is kept whether named or not. `undefined` keeps every field. */
export function parseFields<F extends string>(
  raw: string | undefined,
  allowed: readonly F[],
  always: readonly F[] = [],
): readonly F[] | undefined {
  if (raw === undefined) return undefined;
  const named = raw
    .split(FIELD_SEPARATOR)
    .map((field) => field.trim())
    .filter((field) => field !== "");
  const listed = `${flagSpelling(VALUE_FLAG.fields)} takes a comma-separated list of: ${allowed.join(", ")}`;
  const unknown = named.filter((field) => !allowed.some((f) => f === field));
  const [firstUnknown] = unknown;
  if (firstUnknown !== undefined) {
    throw invalidValue(
      VALUE_FLAG.fields,
      `${listed}; unknown: ${unknown.join(", ")}.`,
      closestMatch(firstUnknown, allowed),
    );
  }
  if (!named.length) throw invalidValue(VALUE_FLAG.fields, `${listed}.`);
  return allowed.filter(
    (field) => always.includes(field) || named.includes(field),
  );
}

/** The entry with only the named keys. */
export function project<T extends object, F extends keyof T>(
  entry: T,
  fields: readonly F[],
): Partial<Pick<T, F>> {
  const kept: Partial<Pick<T, F>> = {};
  for (const field of fields) kept[field] = entry[field];
  return kept;
}

/** `--limit` as a whole number from 1 to `PAGE_LIMITS.max`; `PAGE_LIMITS.default` when not given. */
export function parseLimit(raw: string | undefined): number {
  if (raw === undefined) return PAGE_LIMITS.default;
  const limit = Number(raw);
  const inRange = limit >= 1 && limit <= PAGE_LIMITS.max;
  if (!WHOLE_NUMBER.test(raw) || !inRange) {
    throw invalidValue(
      VALUE_FLAG.limit,
      `${flagSpelling(VALUE_FLAG.limit)} takes a whole number from 1 to ${PAGE_LIMITS.max}, not "${raw}".`,
    );
  }
  return limit;
}

export interface Page<T> {
  items: T[];
  /** Pass to `--cursor` for the next page; absent on the last one. */
  nextCursor?: string;
  truncated: boolean;
  total: number;
}

export interface PageRequest {
  limit: number;
  cursor?: string;
  /** Names the list a cursor belongs to, so one list's cursor is refused by another. */
  scope: string;
}

const SCOPE_PART_SEPARATOR = "\u0000";
const SCOPE_DIGEST = { algorithm: "sha256", length: 16 } as const;

/** A cursor scope naming the list and the filter that shaped it; the filter is hashed, so the scope stays short. */
export function cursorScope(list: string, filter: readonly string[]): string {
  if (!filter.length) return list;
  const digest = createHash(SCOPE_DIGEST.algorithm)
    .update(filter.join(SCOPE_PART_SEPARATOR))
    .digest("hex")
    .slice(0, SCOPE_DIGEST.length);
  return `${list}.${digest}`;
}

function encodeCursor(scope: string, offset: number): string {
  return Buffer.from(`${scope}${CURSOR_SEPARATOR}${offset}`).toString(
    CURSOR_ENCODING,
  );
}

function badCursor(): CliError {
  return invalidValue(
    VALUE_FLAG.cursor,
    `${flagSpelling(VALUE_FLAG.cursor)} takes the nextCursor value an earlier run returned, unchanged.`,
  );
}

function decodeCursor(cursor: string, scope: string, total: number): number {
  const text = Buffer.from(cursor, CURSOR_ENCODING).toString();
  const prefix = `${scope}${CURSOR_SEPARATOR}`;
  const digits = text.slice(prefix.length);
  const roundTrips = encodeCursor(scope, Number(digits)) === cursor;
  const wellFormed = text.startsWith(prefix) && WHOLE_NUMBER.test(digits);
  if (!wellFormed || !roundTrips) throw badCursor();
  const offset = Number(digits);
  if (offset > total) throw badCursor();
  return offset;
}

/** One page of `items`, resumed from an opaque cursor an earlier page returned. */
export function pageOf<T>(items: readonly T[], request: PageRequest): Page<T> {
  const { cursor, scope } = request;
  const start =
    cursor === undefined ? 0 : decodeCursor(cursor, scope, items.length);
  const end = start + request.limit;
  const truncated = end < items.length;
  return {
    items: items.slice(start, end),
    nextCursor: truncated ? encodeCursor(scope, end) : undefined,
    truncated,
    total: items.length,
  };
}
