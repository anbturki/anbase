import type { ProjectView } from "@anbase/scaffold";
import type { BuiltInModuleId } from "../../module-ids";
import { resolveAudit } from "../audit/answers";
import { DB_SCHEMAS_DIR } from "../paths";
import { databaseTableKey } from "../rate-limit/answers";
import { RATE_LIMIT_MODULE_ID } from "../rate-limit/module-id";
import { targetKey } from "./append-only-answers";
import type { AppendOnlyOperation } from "./append-only-operations";
import type { AppendOnlyTarget } from "./append-only-sql";
import { DEFAULT_PG_SCHEMA } from "./migrations";

const AUDIT_MODULE_ID = "audit" as const satisfies BuiltInModuleId;

export class AppendOnlyDeltaError extends Error {}

// The audit module guards its own table with the same object names.
export function checkNotAuditTable(
  project: ProjectView,
  targets: readonly AppendOnlyTarget[],
): void {
  const recorded = project.manifest.modules[AUDIT_MODULE_ID];
  if (recorded === undefined) return;
  const audit = resolveAudit(recorded.answers ?? {});
  const auditKey = targetKey({
    schema: audit.schema || DEFAULT_PG_SCHEMA,
    tableName: audit.tableName,
  });
  if (!targets.some((target) => targetKey(target) === auditKey)) return;
  throw new AppendOnlyDeltaError(
    `db: appendOnlyTables lists ${auditKey}, the audit module's table, which the audit module already makes append-only. Take it out of the list.`,
  );
}

// The rate-limit table's rows change on every request, so its guard would
// refuse every admit.
export function checkNotRateLimitTable(
  project: ProjectView,
  targets: readonly AppendOnlyTarget[],
): void {
  const recorded = project.manifest.modules[RATE_LIMIT_MODULE_ID];
  if (recorded === undefined) return;
  const key = databaseTableKey(recorded.answers ?? {});
  if (key === null) return;
  if (!targets.some((target) => targetKey(target) === key)) return;
  throw new AppendOnlyDeltaError(
    `db: appendOnlyTables lists ${key}, the rate-limit module's table, whose rows are updated on every request. Take it out of the list.`,
  );
}

export function refuseDropped(dropped: readonly string[]): void {
  if (!dropped.length) return;
  throw new AppendOnlyDeltaError(
    `db: appendOnlyTables no longer lists ${dropped.join(", ")}, which a migration made append-only: lifting that guard is a migration to write by hand (bun run db:generate --custom). Keep the table in the list.`,
  );
}

function sameOperations(
  a: readonly AppendOnlyOperation[],
  b: readonly AppendOnlyOperation[],
): boolean {
  return a.length === b.length && a.every((operation) => b.includes(operation));
}

/** A guarded table keeps the operations its migration allowed: changing them is hand-written SQL. */
export function refuseChangedAllowed(
  guarded: readonly AppendOnlyTarget[],
  recorded: Readonly<Record<string, readonly AppendOnlyOperation[]>>,
): void {
  const changed = guarded
    .filter((target) => {
      const before = recorded[targetKey(target)] ?? [];
      return !sameOperations(before, target.allowed ?? []);
    })
    .map(targetKey);
  if (!changed.length) return;
  throw new AppendOnlyDeltaError(
    `db: appendOnlyAllow changes the operations ${changed.join(", ")} allows, which a migration already made append-only: changing a guard is a migration to write by hand (bun run db:generate --custom). Keep its appendOnlyAllow entries as they were.`,
  );
}

export function refuseUnmigrated(unmigrated: readonly string[]): void {
  if (!unmigrated.length) return;
  throw new AppendOnlyDeltaError(
    `db: appendOnlyTables lists ${unmigrated.join(", ")}, which no migration creates yet: declare the table in ${DB_SCHEMAS_DIR}, run bun run db:generate, then set the answer again.`,
  );
}
