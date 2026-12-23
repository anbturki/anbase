import {
  fetchKeysetPage,
  isUniqueViolation,
  type KeysetCursorCodec,
  type KeysetDirection,
  keysetOrderBy,
  keysetSeek,
} from "@anbase/db";
import {
  and,
  asc,
  type Column,
  desc,
  eq,
  getTableColumns,
  gt,
  type InferInsertModel,
  type InferSelectModel,
  isNull,
  lt,
  type SQL,
} from "drizzle-orm";
import type {
  PgColumn,
  PgDatabase,
  PgQueryResultHKT,
  PgTable,
} from "drizzle-orm/pg-core";
import {
  RESOURCE_REPOSITORY_DEFAULTS,
  type ResourcePageSize,
} from "../constants";
import {
  ResourceConfigError,
  ResourceConflictError,
  ResourceScopeMissingError,
  ResourceWriteLostError,
} from "../errors";
import type {
  ResourceListQuery,
  ResourcePage,
  ResourceRepository,
  ResourceScope,
} from "../repository-port";
import { plainCursorCodec } from "./cursor";
import { CURSOR_COLUMN_ROLE, cursorValueCheck } from "./cursor-values";

/** A drizzle Postgres database or a transaction opened on one. */
export type DrizzleResourceExecutor = Pick<
  PgDatabase<PgQueryResultHKT, Record<string, unknown>>,
  "select" | "insert" | "update" | "delete"
>;

/** The repository defaults, here for callers that import only this entry. */
export const DRIZZLE_RESOURCE_DEFAULTS = RESOURCE_REPOSITORY_DEFAULTS;

const ORDER = { asc, desc } as const satisfies Record<
  KeysetDirection,
  (column: Column) => SQL
>;

/** Rows past the cursor's id, in the list's direction, when there is no sort column. */
const PAST_CURSOR = { asc: gt, desc: lt } as const satisfies Record<
  KeysetDirection,
  (column: Column, value: unknown) => SQL
>;

type ColumnKey<T extends PgTable> = keyof T["_"]["columns"] & string;

export interface DrizzleRepositoryOptions<T extends PgTable> {
  /** The singular name, for error messages. */
  readonly name: string;
  /** The primary key column's property. */
  readonly id: ColumnKey<T>;
  /** A text column every query filters on and `create` sets from the session's scope; none for a resource every caller shares. */
  readonly scope?: ColumnKey<T>;
  /** A timestamp column lists are ordered by, then the id; without one, by the id alone. */
  readonly sort?: ColumnKey<T>;
  /** A nullable timestamp: `delete` sets it, and a row with it set is never listed or read. */
  readonly softDelete?: ColumnKey<T>;
  readonly direction?: KeysetDirection;
  readonly pageSize?: ResourcePageSize;
  /** `plainCursorCodec` by default; `@anbase/db`'s `createKeysetCursorCodec(key)` for an encrypted one. */
  readonly cursorCodec?: KeysetCursorCodec;
  /** Which write failures are conflicts (409); a unique violation by default. */
  readonly isConflict?: (error: unknown) => boolean;
  /** The clock a soft delete stamps; `new Date()` by default. */
  readonly now?: () => Date;
}

/** Columns only the server sets, so a request body never writes them. */
type ManagedKeys<T extends PgTable, O extends DrizzleRepositoryOptions<T>> =
  | O["id"]
  | NonNullable<O["scope"]>
  | NonNullable<O["softDelete"]>;

// A key-remapping mapped type, not `Omit`: `Omit` over drizzle's insert
// model kept only its required keys.
type WithoutKeys<Model, Keys> = {
  [K in keyof Model as K extends Keys ? never : K]: Model[K];
};

export type DrizzleResourceCreate<
  T extends PgTable,
  O extends DrizzleRepositoryOptions<T>,
> = WithoutKeys<InferInsertModel<T>, ManagedKeys<T, O>>;

export type DrizzleResourceUpdate<
  T extends PgTable,
  O extends DrizzleRepositoryOptions<T>,
> = Partial<DrizzleResourceCreate<T, O>>;

export type DrizzleResourceRepository<
  T extends PgTable,
  O extends DrizzleRepositoryOptions<T>,
> = ResourceRepository<
  InferSelectModel<T>,
  DrizzleResourceCreate<T, O>,
  DrizzleResourceUpdate<T, O>
>;

type UntypedRow = Record<string, unknown>;

function columnOf(
  columns: Record<string, PgColumn>,
  key: string,
  role: string,
  name: string,
): PgColumn {
  const column = columns[key];
  if (column === undefined) {
    throw new ResourceConfigError(
      `${name}: the ${role} column "${key}" is not a column of the table.`,
    );
  }
  return column;
}

function optionalColumnOf(
  columns: Record<string, PgColumn>,
  key: string | undefined,
  role: string,
  name: string,
): PgColumn | undefined {
  if (key === undefined) return undefined;
  return columnOf(columns, key, role, name);
}

function checkPageSize(name: string, pageSize: ResourcePageSize): void {
  const wholeNumbers =
    Number.isInteger(pageSize.default) && Number.isInteger(pageSize.max);
  const ordered = pageSize.default >= 1 && pageSize.default <= pageSize.max;
  if (wholeNumbers && ordered) return;
  throw new ResourceConfigError(
    `${name}: pageSize needs whole numbers with 1 <= default <= max, not ${pageSize.default} and ${pageSize.max}.`,
  );
}

function clamp(
  requested: number | undefined,
  pageSize: ResourcePageSize,
): number {
  const usable =
    requested !== undefined && Number.isInteger(requested) && requested >= 1;
  if (!usable) return pageSize.default;
  return Math.min(requested, pageSize.max);
}

function sortValueOf(value: unknown): string | number {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "number") return value;
  return String(value);
}

/** `input` without the managed columns, which only the server sets. */
function writable(input: object, managed: readonly string[]): UntypedRow {
  return Object.fromEntries(
    Object.entries(input).filter(([key]) => !managed.includes(key)),
  );
}

/**
 * A `ResourceRepository` on one drizzle Postgres table. With `scope`, every
 * read and write filters on it, `create` sets it from the session's scope
 * (never from the body), and a call without a scope throws before any query.
 * Lists are keyset-paged on `(sort, id)`.
 */
export function createDrizzleRepository<
  T extends PgTable,
  const O extends DrizzleRepositoryOptions<T>,
>(
  executor: () => DrizzleResourceExecutor,
  table: T,
  options: O,
): DrizzleResourceRepository<T, O>;
// drizzle cannot type a query over a generic table, so the implementation
// works on rows as records and the signature above gives them the table's types.
export function createDrizzleRepository(
  executor: () => DrizzleResourceExecutor,
  table: PgTable,
  options: DrizzleRepositoryOptions<PgTable>,
): ResourceRepository<UntypedRow, UntypedRow, UntypedRow> {
  const { name } = options;
  const columns = getTableColumns(table);
  const idColumn = columnOf(columns, options.id, "id", name);
  const scopeColumn = optionalColumnOf(columns, options.scope, "scope", name);
  const sortColumn = optionalColumnOf(columns, options.sort, "sort", name);
  const deletedColumn = optionalColumnOf(
    columns,
    options.softDelete,
    "softDelete",
    name,
  );
  const direction = options.direction ?? DRIZZLE_RESOURCE_DEFAULTS.direction;
  const pageSize = options.pageSize ?? DRIZZLE_RESOURCE_DEFAULTS.pageSize;
  const cursorCodec = options.cursorCodec ?? plainCursorCodec;
  const isConflict = options.isConflict ?? isUniqueViolation;
  const now = options.now ?? (() => new Date());
  checkPageSize(name, pageSize);
  const idCasts = cursorValueCheck(name, CURSOR_COLUMN_ROLE.id, idColumn);
  const sortCasts =
    sortColumn === undefined
      ? undefined
      : cursorValueCheck(name, CURSOR_COLUMN_ROLE.sort, sortColumn);
  const managed = [options.id, options.scope, options.softDelete].filter(
    (key): key is string => key !== undefined,
  );

  function scopeIdOf(scope: ResourceScope): string {
    if (scope.scopeId === null) throw new ResourceScopeMissingError(name);
    return scope.scopeId;
  }

  function visible(scope: ResourceScope): SQL[] {
    const conditions: SQL[] = [];
    if (scopeColumn !== undefined) {
      conditions.push(eq(scopeColumn, scopeIdOf(scope)));
    }
    if (deletedColumn !== undefined) conditions.push(isNull(deletedColumn));
    return conditions;
  }

  function oneRow(scope: ResourceScope, id: unknown): SQL | undefined {
    return and(eq(idColumn, id), ...visible(scope));
  }

  function seek(cursor: string | undefined): SQL | undefined {
    if (cursor === undefined) return undefined;
    const decoded = cursorCodec.decode(cursor, String);
    if (decoded === null || !idCasts(decoded.id)) return undefined;
    if (sortColumn === undefined || sortCasts === undefined) {
      return PAST_CURSOR[direction](idColumn, decoded.id);
    }
    if (!sortCasts(decoded.sortValue)) return undefined;
    return keysetSeek(sortColumn, idColumn, decoded, direction);
  }

  function orderBy(): SQL[] {
    if (sortColumn === undefined) return [ORDER[direction](idColumn)];
    return keysetOrderBy(sortColumn, idColumn, direction);
  }

  function cursorOf(row: UntypedRow): string {
    const sortKey = options.sort ?? options.id;
    return cursorCodec.encode({
      sortValue: sortValueOf(row[sortKey]),
      id: String(row[options.id]),
    });
  }

  async function list(
    scope: ResourceScope,
    query: ResourceListQuery,
  ): Promise<ResourcePage<UntypedRow>> {
    const conditions = visible(scope);
    const after = seek(query.cursor);
    if (after !== undefined) conditions.push(after);
    return fetchKeysetPage<UntypedRow>(
      (limit) =>
        executor()
          .select()
          .from(table)
          .where(and(...conditions))
          .orderBy(...orderBy())
          .limit(limit),
      clamp(query.limit, pageSize),
      cursorOf,
    );
  }

  async function asConflict<T>(write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (error) {
      if (isConflict(error)) {
        throw new ResourceConflictError(name, { cause: error });
      }
      throw error;
    }
  }

  async function get(
    scope: ResourceScope,
    id: unknown,
  ): Promise<UntypedRow | null> {
    const rows = await executor()
      .select()
      .from(table)
      .where(oneRow(scope, id))
      .limit(1);
    return rows[0] ?? null;
  }

  return {
    list,
    get,
    async create(scope, input) {
      const values = writable(input, managed);
      if (options.scope !== undefined) {
        values[options.scope] = scopeIdOf(scope);
      }
      const [row] = await asConflict(() =>
        executor().insert(table).values(values).returning(),
      );
      if (row === undefined) throw new ResourceWriteLostError(name);
      return row;
    },
    async update(scope, id, input) {
      const values = writable(input, managed);
      if (!Object.keys(values).length) return get(scope, id);
      const [row] = await asConflict(() =>
        executor()
          .update(table)
          .set(values)
          .where(oneRow(scope, id))
          .returning(),
      );
      return row ?? null;
    },
    async delete(scope, id) {
      const where = oneRow(scope, id);
      if (options.softDelete === undefined) {
        const rows = await executor()
          .delete(table)
          .where(where)
          .returning({ id: idColumn });
        return rows[0] !== undefined;
      }
      const rows = await executor()
        .update(table)
        .set({ [options.softDelete]: now() })
        .where(where)
        .returning({ id: idColumn });
      return rows[0] !== undefined;
    },
  };
}
