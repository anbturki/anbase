import { CTX_TARGET, type Ctx, type ProjectView } from "@anbase/scaffold";
import {
  newestAppRoleMigration,
  pendingAppRoleStatements,
} from "../db/app-role-migration";
import { dbMigrationContext, recordedAppRole } from "../db/migration-env";
import {
  foreignStatementCount,
  generateSchemaMigration,
  journalTags,
  MIGRATIONS_PATH,
  migrationPath,
  newestRecorded,
  type RecordedMigration,
  writeCustomMigration,
} from "../db/migrations";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import type { AuditSchemaPlan, AuditTablePlan } from "./answers";
import {
  nullRowsWarning,
  pendingScopeChange,
  scopeMigrationName,
  scopeStep,
} from "./scope-migration";
import { AUDIT_SCHEMA_PATH } from "./sources";
import {
  type AuditMigrationState,
  auditMigration,
  auditStatements,
  parseAuditHeader,
} from "./sql";

const MODULE = "audit";
export const AUDIT_TABLE_MIGRATION_NAME = "audit_table";
export const AUDIT_MIGRATION_NAME = "audit_append_only";

function desiredState(
  table: AuditTablePlan,
  appRole: { role: string; schema: string },
): AuditMigrationState {
  return {
    tableName: table.tableName,
    scopeColumn: table.scopeColumn,
    schema: table.schema,
    role: appRole.role,
    roleSchema: appRole.schema,
  };
}

interface AuditDelta {
  readonly newest: RecordedMigration<AuditMigrationState> | null;
  readonly desired: AuditMigrationState;
  readonly statements: string[];
  /** The scopeRequired a drizzle-kit migration must move the column to; null when it matches. */
  readonly scopeChange: boolean | null;
}

/**
 * What a new audit migration would hold. `grantsPending` counts an app-role
 * migration db has yet to write as newer than the newest audit one.
 * Throws on a change anbase cannot write, without writing anything.
 */
async function auditDelta(
  project: ProjectView,
  table: AuditSchemaPlan,
  grantsPending: boolean,
): Promise<AuditDelta> {
  const desired = desiredState(table, recordedAppRole(project));
  const tags = await journalTags(project);
  const newest = await newestRecorded(
    project,
    tags,
    AUDIT_MIGRATION_NAME,
    parseAuditHeader,
  );
  const grants = await newestAppRoleMigration(project, tags);
  const grantedSince =
    newest !== null && grants !== null && grants.index > newest.index;
  const regranted = newest !== null && (grantedSince || grantsPending);
  const statements = auditStatements(newest?.state ?? null, desired, regranted);
  const scopeChange = await pendingScopeChange(project, tags, table);
  return { newest, desired, statements, scopeChange };
}

/**
 * The steps `syncAuditMigrations` would take once db has written its own
 * pending app-role migration; `anbase upgrade` shows them before `--apply`.
 */
export async function planAuditMigrations(
  project: ProjectView,
  table: AuditSchemaPlan,
): Promise<string[]> {
  const pending = await pendingAppRoleStatements(
    project,
    recordedAppRole(project),
  );
  const delta = await auditDelta(project, table, pending.length > 0);
  const steps: string[] = [];
  if (delta.scopeChange !== null) {
    steps.push(scopeStep(table, delta.scopeChange));
    if (delta.scopeChange) {
      warn(
        project,
        MODULE_WARNING_CODE.NULL_ROWS_BLOCK_MIGRATION,
        nullRowsWarning(table),
      );
    }
  }
  if (!delta.statements.length) return steps;
  if (delta.newest === null) {
    steps.push(
      `generates the ${table.tableName} table migration with bun run db:generate`,
    );
  }
  steps.push(
    `writes a migration for the append-only triggers and grants (${delta.statements.length} statements) to ${MIGRATIONS_PATH}`,
  );
  return steps;
}

interface GenerateContext {
  readonly module: string;
  readonly configEnv: Readonly<Record<string, string>>;
}

/** Runs db:generate for an audit table change; `change` names it in the warnings. */
async function generateAuditSchemaMigration(
  ctx: Ctx,
  table: AuditTablePlan,
  generate: GenerateContext & {
    readonly name: string;
    readonly change: string;
  },
): Promise<string | null> {
  const tag = await generateSchemaMigration(ctx, generate);
  if (tag === null) return null;
  const foreign = await foreignStatementCount(ctx, tag, [
    table.tableName,
    table.schema,
  ]);
  if (!foreign) return tag;
  warn(
    ctx,
    MODULE_WARNING_CODE.MIGRATION_REVIEW,
    `audit: ${migrationPath(tag)} also holds ${foreign} statement(s) that are not about ${table.tableName}: db:generate picked up schema changes that were pending before ${generate.change}. Review the file before bun run db:migrate.`,
  );
  return tag;
}

async function generateScopeMigration(
  ctx: Ctx,
  table: AuditSchemaPlan,
  generate: GenerateContext,
): Promise<void> {
  const tag = await generateAuditSchemaMigration(ctx, table, {
    ...generate,
    name: scopeMigrationName(table.scopeRequired),
    change: "scopeRequired changed",
  });
  if (tag === null) {
    warn(
      ctx,
      MODULE_WARNING_CODE.MANUAL_STEP,
      `audit: scopeRequired is ${table.scopeRequired}, but db:generate found nothing to migrate: ${AUDIT_SCHEMA_PATH} does not declare it yet. Set scopeRequired: ${table.scopeRequired} in its createAuditTable options, then run bun run db:generate.`,
    );
    return;
  }
  if (table.scopeRequired) {
    warn(
      ctx,
      MODULE_WARNING_CODE.NULL_ROWS_BLOCK_MIGRATION,
      nullRowsWarning(table),
    );
  }
}

/**
 * Brings the audit table's triggers and grants up to date: on the first run
 * drizzle-kit generates the table's own migration, then a custom migration
 * adds the append-only triggers (and the app role's grants); later runs add
 * only a delta. An existing migration is never edited.
 */
export async function syncAuditMigrations(
  ctx: Ctx,
  table: AuditSchemaPlan,
): Promise<void> {
  // A render records exec instead of running it, so drizzle-kit never creates
  // the files; `anbase upgrade` runs this on the project after it writes.
  if (ctx.target === CTX_TARGET.render) return;

  const { newest, desired, statements, scopeChange } = await auditDelta(
    ctx,
    table,
    false,
  );
  if (!statements.length && scopeChange === null) return;

  const generate = {
    module: MODULE,
    configEnv: dbMigrationContext(ctx).configEnv,
  };
  if (scopeChange !== null) await generateScopeMigration(ctx, table, generate);
  if (!statements.length) return;
  if (newest === null) {
    await generateAuditSchemaMigration(ctx, table, {
      ...generate,
      name: AUDIT_TABLE_MIGRATION_NAME,
      change: "audit was added",
    });
  }
  const path = await writeCustomMigration(ctx, {
    ...generate,
    name: AUDIT_MIGRATION_NAME,
    sql: auditMigration(desired, statements),
  });
  ctx.log.info(
    `audit: wrote the append-only triggers and grants to ${path}; apply it with bun run db:migrate.`,
  );
}
