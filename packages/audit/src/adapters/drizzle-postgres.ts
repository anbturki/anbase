import {
  clampPageSize,
  fetchKeysetPage,
  type KeysetCursorCodec,
  type KeysetDirection,
  keysetOrderBy,
  keysetSeek,
} from "@anbase/db";
import { and, eq, gte, isNull, lt, type SQL, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type {
  AuditEvent,
  AuditListFilter,
  AuditListQuery,
} from "../audit-event";
import type { AuditPolicy } from "../audit-policy";
import type { AuditPort } from "../audit-port";
import type { AuditTable } from "../audit-table";
import { prepareAuditEvent } from "../prepare-event";

export const DEFAULT_AUDIT_LIST_ORDER: KeysetDirection = "desc";

/** A drizzle Postgres database or a transaction opened on one. */
export type DrizzlePostgresAuditExecutor = Pick<
  PgDatabase<PgQueryResultHKT, Record<string, unknown>>,
  "insert" | "select"
>;

export interface DrizzlePostgresAuditOptions {
  db: DrizzlePostgresAuditExecutor;
  table: AuditTable;
  /** From `@anbase/db`'s `createKeysetCursorCodec(key)`. */
  cursorCodec: KeysetCursorCodec;
  /** Lowers `@anbase/db`'s `MAX_PAGE_SIZE` for this port; it cannot raise it. */
  maxPageSize?: number;
}

type AuditRow = AuditTable["$inferSelect"];

function toEvent(row: AuditRow): AuditEvent {
  return {
    id: row.id,
    action: row.action,
    actor: { kind: row.actorKind, id: row.actorId },
    targets: row.targets,
    scopeId: row.scopeId,
    surface: row.surface,
    requestId: row.requestId,
    version: row.version,
    occurredAt: row.occurredAt,
    recordedAt: row.recordedAt,
    metadata: row.metadata,
    idempotencyKey: row.idempotencyKey,
  };
}

function filterConditions(table: AuditTable, filter: AuditListFilter): SQL[] {
  const conditions: SQL[] = [];
  if (filter.action !== undefined) {
    conditions.push(eq(table.action, filter.action));
  }
  if (filter.actorKind !== undefined) {
    conditions.push(eq(table.actorKind, filter.actorKind));
  }
  if (filter.actorId !== undefined) {
    conditions.push(eq(table.actorId, filter.actorId));
  }
  if (filter.surface !== undefined) {
    conditions.push(eq(table.surface, filter.surface));
  }
  if (filter.target !== undefined) {
    const target = JSON.stringify([
      { kind: filter.target.kind, id: filter.target.id },
    ]);
    conditions.push(sql`${table.targets} @> ${target}::jsonb`);
  }
  if (filter.occurredAtOrAfter !== undefined) {
    conditions.push(gte(table.occurredAt, filter.occurredAtOrAfter));
  }
  if (filter.occurredBefore !== undefined) {
    conditions.push(lt(table.occurredAt, filter.occurredBefore));
  }
  return conditions;
}

export function drizzlePostgresAuditAdapter(
  options: DrizzlePostgresAuditOptions,
  policy: AuditPolicy,
): AuditPort<DrizzlePostgresAuditExecutor> {
  const { table, cursorCodec, maxPageSize } = options;
  const isValidMaxPageSize =
    maxPageSize === undefined ||
    (Number.isInteger(maxPageSize) && maxPageSize >= 1);
  if (!isValidMaxPageSize) {
    throw new RangeError(
      `maxPageSize must be a positive integer, got ${maxPageSize}.`,
    );
  }

  function scopeCondition(scopeId: string | null): SQL {
    if (scopeId === null) return isNull(table.scopeId);
    return eq(table.scopeId, scopeId);
  }

  function pageSize(requested: number | undefined): number {
    const clamped = clampPageSize(requested);
    if (maxPageSize === undefined) return clamped;
    return Math.min(clamped, maxPageSize);
  }

  return {
    async append(event, appendOptions) {
      const prepared = prepareAuditEvent(event, policy, {
        scopeRequired: table.scopeId.notNull,
      });
      const executor = appendOptions?.executor ?? options.db;
      await executor
        .insert(table)
        .values({
          occurredAt: prepared.occurredAt,
          scopeId: prepared.scopeId,
          action: prepared.action,
          actorKind: prepared.actor.kind,
          actorId: prepared.actor.id,
          targets: prepared.targets,
          surface: prepared.surface,
          requestId: prepared.requestId,
          version: prepared.version,
          metadata: prepared.metadata,
          idempotencyKey: prepared.idempotencyKey,
        })
        .onConflictDoNothing();
    },

    async list(query: AuditListQuery, listOptions) {
      const executor = listOptions?.executor ?? options.db;
      const order = query.order ?? DEFAULT_AUDIT_LIST_ORDER;
      const conditions = [
        scopeCondition(query.scopeId),
        ...filterConditions(table, query.filter ?? {}),
      ];
      const cursor =
        query.cursor === undefined
          ? null
          : cursorCodec.decode(query.cursor, String);
      if (cursor) {
        conditions.push(keysetSeek(table.occurredAt, table.id, cursor, order));
      }

      const page = await fetchKeysetPage(
        (limit) =>
          executor
            .select()
            .from(table)
            .where(and(...conditions))
            .orderBy(...keysetOrderBy(table.occurredAt, table.id, order))
            .limit(limit),
        pageSize(query.limit),
        (row) =>
          cursorCodec.encode({
            sortValue: row.occurredAt.toISOString(),
            id: row.id,
          }),
      );
      return { ...page, items: page.items.map(toEvent) };
    },
  };
}
