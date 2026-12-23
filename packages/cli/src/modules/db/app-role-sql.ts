import {
  APP_ROLE_ACCESS,
  APP_ROLE_ACCESS_MODE,
  type AppRoleAccess,
  type AppRoleState,
  IDENTIFIER,
} from "./app-role-answers";
import { STATEMENT_BREAKPOINT } from "./migrations";

// drizzle-orm 0.45 pg-core/dialect.js migrate(): the ledger defaults drizzle-kit
// migrate uses, created before any pending migration runs.
export const MIGRATION_LEDGER = {
  schema: "drizzle",
  table: "__drizzle_migrations",
} as const;

// Postgres SQLSTATE insufficient_privilege (appendix A, errcodes): what a
// missing grant raises.
export const INSUFFICIENT_PRIVILEGE_SQLSTATE = "42501";

export const APP_ROLE_HEADER = "-- anbase:app-role ";

const TABLE_PRIVILEGES: Readonly<Record<AppRoleAccess, string>> = {
  dml: "SELECT, INSERT, UPDATE, DELETE",
  read: "SELECT",
};
const WRITE_PRIVILEGES = "INSERT, UPDATE, DELETE";
const SEQUENCE_PRIVILEGE = "USAGE";

export class AppRoleDeltaError extends Error {}

export function quoteIdent(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

function quoteLiteral(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

function ledgerTable(): string {
  return `${quoteIdent(MIGRATION_LEDGER.schema)}.${quoteIdent(MIGRATION_LEDGER.table)}`;
}

// No password enters the ledger: where the role must log in, IaC (or the
// compose initdb script) creates it first and this block is skipped.
function createRoleIfMissing(role: string): string {
  return `DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = ${quoteLiteral(role)}) THEN
    CREATE ROLE ${quoteIdent(role)} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
  END IF;
END
$$;`;
}

function revokePublicCreate(schema: string): string {
  return `REVOKE CREATE ON SCHEMA ${quoteIdent(schema)} FROM PUBLIC;`;
}

function tableGrants(state: AppRoleState, privileges: string): string[] {
  const schema = quoteIdent(state.schema);
  const role = quoteIdent(state.role);
  return [
    `GRANT ${privileges} ON ALL TABLES IN SCHEMA ${schema} TO ${role};`,
    `ALTER DEFAULT PRIVILEGES IN SCHEMA ${schema} GRANT ${privileges} ON TABLES TO ${role};`,
  ];
}

function tableRevokes(state: AppRoleState, privileges: string): string[] {
  const schema = quoteIdent(state.schema);
  const role = quoteIdent(state.role);
  return [
    `REVOKE ${privileges} ON ALL TABLES IN SCHEMA ${schema} FROM ${role};`,
    `ALTER DEFAULT PRIVILEGES IN SCHEMA ${schema} REVOKE ${privileges} ON TABLES FROM ${role};`,
  ];
}

function sequenceGrants(state: AppRoleState): string[] {
  const schema = quoteIdent(state.schema);
  const role = quoteIdent(state.role);
  return [
    `GRANT ${SEQUENCE_PRIVILEGE} ON ALL SEQUENCES IN SCHEMA ${schema} TO ${role};`,
    `ALTER DEFAULT PRIVILEGES IN SCHEMA ${schema} GRANT ${SEQUENCE_PRIVILEGE} ON SEQUENCES TO ${role};`,
  ];
}

function sequenceRevokes(state: AppRoleState): string[] {
  const schema = quoteIdent(state.schema);
  const role = quoteIdent(state.role);
  return [
    `REVOKE ${SEQUENCE_PRIVILEGE} ON ALL SEQUENCES IN SCHEMA ${schema} FROM ${role};`,
    `ALTER DEFAULT PRIVILEGES IN SCHEMA ${schema} REVOKE ${SEQUENCE_PRIVILEGE} ON SEQUENCES FROM ${role};`,
  ];
}

function ledgerGrants(role: string): string[] {
  return [
    `GRANT USAGE ON SCHEMA ${quoteIdent(MIGRATION_LEDGER.schema)} TO ${quoteIdent(role)};`,
    `GRANT SELECT ON TABLE ${ledgerTable()} TO ${quoteIdent(role)};`,
  ];
}

function ledgerRevokes(role: string): string[] {
  return [
    `REVOKE SELECT ON TABLE ${ledgerTable()} FROM ${quoteIdent(role)};`,
    `REVOKE USAGE ON SCHEMA ${quoteIdent(MIGRATION_LEDGER.schema)} FROM ${quoteIdent(role)};`,
  ];
}

// ALTER DEFAULT PRIVILEGES binds to the role running the migration, so every
// later migration must run as that same owner role for new tables to be covered.
function grantAll(state: AppRoleState): string[] {
  const statements = [createRoleIfMissing(state.role)];
  if (state.revokePublicCreate) {
    statements.push(revokePublicCreate(state.schema));
  }
  statements.push(
    `GRANT USAGE ON SCHEMA ${quoteIdent(state.schema)} TO ${quoteIdent(state.role)};`,
  );
  statements.push(...tableGrants(state, TABLE_PRIVILEGES[state.access]));
  if (state.access === APP_ROLE_ACCESS_MODE.dml)
    statements.push(...sequenceGrants(state));
  if (state.ledgerRead) statements.push(...ledgerGrants(state.role));
  return statements;
}

function revokeAll(state: AppRoleState): string[] {
  const statements = tableRevokes(state, TABLE_PRIVILEGES[state.access]);
  if (state.access === APP_ROLE_ACCESS_MODE.dml)
    statements.push(...sequenceRevokes(state));
  statements.push(
    `REVOKE USAGE ON SCHEMA ${quoteIdent(state.schema)} FROM ${quoteIdent(state.role)};`,
  );
  if (state.ledgerRead) statements.push(...ledgerRevokes(state.role));
  return statements;
}

function accessChange(from: AppRoleState, to: AppRoleState): string[] {
  if (from.access === to.access) return [];
  if (to.access === APP_ROLE_ACCESS_MODE.read) {
    return [...tableRevokes(to, WRITE_PRIVILEGES), ...sequenceRevokes(to)];
  }
  return [...tableGrants(to, WRITE_PRIVILEGES), ...sequenceGrants(to)];
}

function ledgerChange(from: AppRoleState, to: AppRoleState): string[] {
  if (from.ledgerRead === to.ledgerRead) return [];
  if (to.ledgerRead) return ledgerGrants(to.role);
  return ledgerRevokes(to.role);
}

function publicCreateChange(from: AppRoleState, to: AppRoleState): string[] {
  if (from.revokePublicCreate === to.revokePublicCreate) return [];
  if (to.revokePublicCreate) return [revokePublicCreate(to.schema)];
  throw new AppRoleDeltaError(
    `db: revokePublicCreate cannot be turned off by a migration anbase writes: re-granting CREATE on ${to.schema} to PUBLIC is a choice to make by hand (bun run db:generate --custom).`,
  );
}

function sameRoleChange(from: AppRoleState, to: AppRoleState): string[] {
  if (from.schema !== to.schema) return [...revokeAll(from), ...grantAll(to)];
  return [
    ...publicCreateChange(from, to),
    ...accessChange(from, to),
    ...ledgerChange(from, to),
  ];
}

/**
 * The statements that move the database from `from` (the last app-role
 * migration, or none) to `to`. Empty when nothing changes; throws when the
 * change is not one anbase can write safely.
 */
export function appRoleStatements(
  from: AppRoleState | null,
  to: AppRoleState,
): string[] {
  const wasOn = from !== null && from.role !== "";
  const isOn = to.role !== "";
  if (!wasOn) return isOn ? grantAll(to) : [];
  if (!isOn) return revokeAll(from);
  if (from.role !== to.role) {
    throw new AppRoleDeltaError(
      `db: appRole cannot change from ${from.role} to ${to.role} in a migration anbase writes: renaming the role, or moving grants to a new one, depends on how the role was created. Turn appRole off first (an empty value revokes ${from.role}'s grants), then set the new name.`,
    );
  }
  return sameRoleChange(from, to);
}

export function appRoleMigration(
  state: AppRoleState,
  statements: readonly string[],
): string {
  const header = `${APP_ROLE_HEADER}${JSON.stringify(state)}`;
  return `${header}\n${statements.join(STATEMENT_BREAKPOINT)}\n`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isAccess(value: unknown): value is AppRoleAccess {
  return APP_ROLE_ACCESS.some((access) => access === value);
}

function toState(value: unknown): AppRoleState | null {
  if (!isRecord(value)) return null;
  const { role, access, schema, revokePublicCreate, ledgerRead } = value;
  const valid =
    typeof role === "string" &&
    (role === "" || IDENTIFIER.test(role)) &&
    isAccess(access) &&
    typeof schema === "string" &&
    IDENTIFIER.test(schema) &&
    typeof revokePublicCreate === "boolean" &&
    typeof ledgerRead === "boolean";
  if (!valid) return null;
  return { role, access, schema, revokePublicCreate, ledgerRead };
}

/** The state an app-role migration records on its first line; null for any other file. */
export function parseAppRoleHeader(sql: string): AppRoleState | null {
  const firstLine = sql.split("\n", 1)[0] ?? "";
  if (!firstLine.startsWith(APP_ROLE_HEADER)) return null;
  try {
    return toState(JSON.parse(firstLine.slice(APP_ROLE_HEADER.length)));
  } catch {
    return null;
  }
}
