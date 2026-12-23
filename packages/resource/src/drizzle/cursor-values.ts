import type { PgColumn } from "drizzle-orm/pg-core";
import { ResourceConfigError } from "../errors";

// A cursor is client input: a value Postgres cannot cast fails the whole
// query, and a value the repository wrote but a check refuses repeats the
// first page forever. So each supported column type has an exact check, and
// any other type is refused when the repository is built.
const INT2 = { min: -32_768n, max: 32_767n };
const INT4 = { min: -2_147_483_648n, max: 2_147_483_647n };
const INT8 = {
  min: -9_223_372_036_854_775_808n,
  max: 9_223_372_036_854_775_807n,
};

/** Postgres rounds float input the way JS does, then refuses an overflow or an underflow to zero. */
const FLOAT4 = Math.fround;
const FLOAT8 = (value: number): number => value;
const FLOAT_WORDS = new Set(["NaN", "Infinity", "-Infinity"]);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WHOLE = /^-?\d{1,19}$/;
const DECIMAL = /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/i;
const NONZERO_MANTISSA = /^[^e]*[1-9]/i;
const TIMESTAMP_TEXT =
  /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?(?:Z|[+-]\d{2}(?::?\d{2})?)?$/;

function inIntegerRange(
  value: string,
  range: { min: bigint; max: bigint },
): boolean {
  if (!WHOLE.test(value)) return false;
  const whole = BigInt(value);
  return whole >= range.min && whole <= range.max;
}

function inFloatRange(
  value: string,
  round: (value: number) => number,
): boolean {
  if (FLOAT_WORDS.has(value)) return true;
  if (!DECIMAL.test(value)) return false;
  const rounded = round(Number(value));
  if (!Number.isFinite(rounded)) return false;
  return rounded !== 0 || !NONZERO_MANTISSA.test(value);
}

/** What `cursorOf` writes for a `mode: "date"` timestamp: an exact ISO instant. */
function isIsoInstant(value: string): boolean {
  const time = Date.parse(value);
  return !Number.isNaN(time) && new Date(time).toISOString() === value;
}

/** A `mode: "string"` timestamp as Postgres prints it, with every field in range. */
function isTimestampText(value: string): boolean {
  const parts = TIMESTAMP_TEXT.exec(value);
  if (parts === null) return false;
  const [year, month, day, hour, minute, second] = parts.slice(1).map(Number);
  if (year === undefined || month === undefined || day === undefined)
    return false;
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day &&
    date.getUTCHours() === hour &&
    date.getUTCMinutes() === minute &&
    date.getUTCSeconds() === second
  );
}

const ANY_TEXT = (): boolean => true;

/** Column types an id can be, by drizzle `columnType`. */
const ID_CHECKS = {
  PgUUID: (value: string) => UUID.test(value),
  PgText: ANY_TEXT,
  PgVarchar: ANY_TEXT,
  PgSmallInt: (value: string) => inIntegerRange(value, INT2),
  PgSmallSerial: (value: string) => inIntegerRange(value, INT2),
  PgInteger: (value: string) => inIntegerRange(value, INT4),
  PgSerial: (value: string) => inIntegerRange(value, INT4),
  PgBigInt53: (value: string) => inIntegerRange(value, INT8),
  PgBigSerial53: (value: string) => inIntegerRange(value, INT8),
  PgBigInt64: (value: string) => inIntegerRange(value, INT8),
  PgBigSerial64: (value: string) => inIntegerRange(value, INT8),
} as const satisfies Record<string, (value: string) => boolean>;

/** Column types a list can be sorted by: every id type, timestamps and floats. */
const SORT_CHECKS = {
  ...ID_CHECKS,
  PgTimestamp: isIsoInstant,
  PgTimestampString: isTimestampText,
  PgReal: (value: string) => inFloatRange(value, FLOAT4),
  PgDoublePrecision: (value: string) => inFloatRange(value, FLOAT8),
} as const satisfies Record<string, (value: string) => boolean>;

export const CURSOR_COLUMN_ROLES = ["id", "sort"] as const;
export type CursorColumnRole = (typeof CURSOR_COLUMN_ROLES)[number];
export const CURSOR_COLUMN_ROLE = {
  id: "id",
  sort: "sort",
} as const satisfies { readonly [R in CursorColumnRole]: R };

const CHECKS_BY_ROLE: Readonly<
  Record<CursorColumnRole, Readonly<Record<string, (value: string) => boolean>>>
> = { id: ID_CHECKS, sort: SORT_CHECKS };

/** The column types the repository takes for `role`. */
export function supportedCursorColumnTypes(role: CursorColumnRole): string[] {
  return Object.keys(CHECKS_BY_ROLE[role]);
}

/**
 * The check a cursor value for `column` must pass; refuses a column type the
 * repository cannot page by, when it is built, never at request time.
 */
export function cursorValueCheck(
  resource: string,
  role: CursorColumnRole,
  column: PgColumn,
): (value: string) => boolean {
  const checks = CHECKS_BY_ROLE[role];
  const check = Object.hasOwn(checks, column.columnType)
    ? checks[column.columnType]
    : undefined;
  if (check === undefined) {
    throw new ResourceConfigError(
      `${resource}: the ${role} column "${column.name}" is a ${column.columnType}, which a keyset cursor cannot carry; use one of ${supportedCursorColumnTypes(role).join(", ")}.`,
    );
  }
  return check;
}
