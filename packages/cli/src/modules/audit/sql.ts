import { IDENTIFIER } from "../db/app-role-answers";
import { quoteIdent } from "../db/app-role-sql";
import { appendOnlyGuard, appendOnlyTableRef } from "../db/append-only-sql";
import { STATEMENT_BREAKPOINT } from "../db/migrations";
import type { AuditTablePlan } from "./answers";

export const AUDIT_HEADER = "-- anbase:audit ";

const APPEND_ONLY_REASON = "the audit log is append-only";

const APP_ROLE_TABLE_PRIVILEGES = "SELECT, INSERT";

/** What one audit migration leaves in place; `role` is empty while db.appRole is off. */
export interface AuditMigrationState extends AuditTablePlan {
  readonly role: string;
  /** db.appRoleSchema: the schema db already grants the role USAGE on. */
  readonly roleSchema: string;
}

export class AuditDeltaError extends Error {}

function needsSchemaUsage(state: AuditMigrationState): boolean {
  return state.schema !== "" && state.schema !== state.roleSchema;
}

// REVOKE ALL first: db's default privileges (and any later GRANT ... ON ALL
// TABLES) give the role UPDATE and DELETE on every new table, this one included.
function roleGrants(state: AuditMigrationState): string[] {
  const role = quoteIdent(state.role);
  const statements: string[] = [];
  if (needsSchemaUsage(state)) {
    statements.push(
      `GRANT USAGE ON SCHEMA ${quoteIdent(state.schema)} TO ${role};`,
    );
  }
  statements.push(
    `REVOKE ALL ON TABLE ${appendOnlyTableRef(state)} FROM ${role};`,
  );
  statements.push(
    `GRANT ${APP_ROLE_TABLE_PRIVILEGES} ON TABLE ${appendOnlyTableRef(state)} TO ${role};`,
  );
  return statements;
}

function roleRevokes(state: AuditMigrationState): string[] {
  const role = quoteIdent(state.role);
  const statements = [
    `REVOKE ALL ON TABLE ${appendOnlyTableRef(state)} FROM ${role};`,
  ];
  if (needsSchemaUsage(state)) {
    statements.push(
      `REVOKE USAGE ON SCHEMA ${quoteIdent(state.schema)} FROM ${role};`,
    );
  }
  return statements;
}

function tableChange(from: AuditTablePlan, to: AuditTablePlan): string | null {
  if (from.tableName !== to.tableName) return "tableName";
  if (from.schema !== to.schema) return "schema";
  if (from.scopeColumn !== to.scopeColumn) return "scopeColumn";
  return null;
}

function roleChange(
  from: AuditMigrationState,
  to: AuditMigrationState,
  regranted: boolean,
): string[] {
  const wasOn = from.role !== "";
  const isOn = to.role !== "";
  if (!wasOn) return isOn ? roleGrants(to) : [];
  if (!isOn) return roleRevokes(from);
  if (from.role !== to.role) {
    throw new AuditDeltaError(
      `audit: the app role changed from ${from.role} to ${to.role}; turn db.appRole off and apply audit once, then set the new name.`,
    );
  }
  const moved = from.roleSchema !== to.roleSchema;
  if (regranted || moved) return roleGrants(to);
  return [];
}

/**
 * The statements that move the audit table from `from` (the newest audit
 * migration, or none) to `to`. `regranted` is true when a db app-role
 * migration ran after `from`, whose grants may have undone the audit ones.
 * Throws when the change is not one anbase can write safely.
 */
export function auditStatements(
  from: AuditMigrationState | null,
  to: AuditMigrationState,
  regranted: boolean,
): string[] {
  if (from === null) {
    const statements = appendOnlyGuard(to, APPEND_ONLY_REASON);
    if (to.role !== "") statements.push(...roleGrants(to));
    return statements;
  }
  const changed = tableChange(from, to);
  if (changed !== null) {
    throw new AuditDeltaError(
      `audit: ${changed} cannot change once the audit table exists: moving an append-only log is a migration to write by hand (bun run db:generate --custom). Keep the recorded value, or remove the module and its table first.`,
    );
  }
  return roleChange(from, to, regranted);
}

export function auditMigration(
  state: AuditMigrationState,
  statements: readonly string[],
): string {
  const header = `${AUDIT_HEADER}${JSON.stringify(state)}`;
  return `${header}\n${statements.join(STATEMENT_BREAKPOINT)}\n`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isIdentifier(value: unknown): value is string {
  return typeof value === "string" && IDENTIFIER.test(value);
}

function isOptionalIdentifier(value: unknown): value is string {
  return value === "" || isIdentifier(value);
}

function toState(value: unknown): AuditMigrationState | null {
  if (!isRecord(value)) return null;
  const { tableName, scopeColumn, schema, role, roleSchema } = value;
  const valid =
    isIdentifier(tableName) &&
    isIdentifier(scopeColumn) &&
    isOptionalIdentifier(schema) &&
    isOptionalIdentifier(role) &&
    isIdentifier(roleSchema);
  if (!valid) return null;
  return { tableName, scopeColumn, schema, role, roleSchema };
}

/** The state an audit migration records on its first line; null for any other file. */
export function parseAuditHeader(sql: string): AuditMigrationState | null {
  const firstLine = sql.split("\n", 1)[0] ?? "";
  if (!firstLine.startsWith(AUDIT_HEADER)) return null;
  try {
    return toState(JSON.parse(firstLine.slice(AUDIT_HEADER.length)));
  } catch {
    return null;
  }
}
