import type { ProjectView } from "@anbase/scaffold";
import { DEFAULT_PG_SCHEMA, newestSnapshot } from "../db/migrations";
import type { AuditSchemaPlan, AuditTablePlan } from "./answers";

export const AUDIT_SCOPE_REQUIRED_MIGRATION_NAME = "audit_scope_required";
export const AUDIT_SCOPE_OPTIONAL_MIGRATION_NAME = "audit_scope_optional";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function snapshotNotNull(
  snapshot: unknown,
  table: AuditTablePlan,
): boolean | null {
  const key = `${table.schema || DEFAULT_PG_SCHEMA}.${table.tableName}`;
  if (!isRecord(snapshot) || !isRecord(snapshot.tables)) return null;
  const entry = snapshot.tables[key];
  if (!isRecord(entry) || !isRecord(entry.columns)) return null;
  const column = entry.columns[table.scopeColumn];
  if (!isRecord(column) || typeof column.notNull !== "boolean") return null;
  return column.notNull;
}

/**
 * Whether the migrations so far leave the scope column NOT NULL; null while
 * no snapshot holds the audit table (its first migration will match the answer).
 */
export async function migratedScopeRequired(
  project: ProjectView,
  tags: readonly string[],
  table: AuditTablePlan,
): Promise<boolean | null> {
  const snapshot = await newestSnapshot(project, tags);
  if (snapshot === null) return null;
  return snapshotNotNull(snapshot, table);
}

/** The scopeRequired value a new migration must move the column to, or null when it already matches. */
export async function pendingScopeChange(
  project: ProjectView,
  tags: readonly string[],
  plan: AuditSchemaPlan,
): Promise<boolean | null> {
  const migrated = await migratedScopeRequired(project, tags, plan);
  if (migrated === null || migrated === plan.scopeRequired) return null;
  return plan.scopeRequired;
}

export function scopeMigrationName(required: boolean): string {
  if (required) return AUDIT_SCOPE_REQUIRED_MIGRATION_NAME;
  return AUDIT_SCOPE_OPTIONAL_MIGRATION_NAME;
}

export function scopeStep(plan: AuditSchemaPlan, required: boolean): string {
  const column = `${tableName(plan)}.${plan.scopeColumn}`;
  if (!required) {
    return `generates a migration dropping NOT NULL from ${column} with bun run db:generate`;
  }
  return `generates a migration setting ${column} NOT NULL with bun run db:generate`;
}

function tableName(plan: AuditTablePlan): string {
  if (plan.schema === "") return plan.tableName;
  return `${plan.schema}.${plan.tableName}`;
}

// Postgres refuses SET NOT NULL while any row holds a null, and the
// append-only triggers refuse the UPDATE that would fill one.
export function nullRowsWarning(plan: AuditSchemaPlan): string {
  const table = tableName(plan);
  return `audit: bun run db:migrate fails if any row of ${table} has a null ${plan.scopeColumn}. Check with SELECT count(*) FROM ${table} WHERE ${plan.scopeColumn} IS NULL before migrating; rows found must be backfilled in a custom migration first (the append-only triggers refuse a plain UPDATE), or keep scopeRequired off.`;
}
