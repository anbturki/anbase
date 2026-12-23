import {
  type Answers,
  CTX_TARGET,
  type Ctx,
  type ProjectView,
} from "@anbase/scaffold";
import { resolveAppendOnlyTables, targetKey } from "../db/append-only-answers";
import { dbMigrationContext } from "../db/migration-env";
import {
  foreignStatementCount,
  generateSchemaMigration,
  journalTags,
  migrationPath,
  snapshotTables,
} from "../db/migrations";
import { DB_MODULE_ID } from "../db/worker";
import { DB_MIGRATE_SCRIPT } from "../paths";
import { recordedAnswersOnDisk } from "../recorded-on-disk";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import {
  databaseTableKey,
  RATE_LIMIT_STORAGE,
  type RateLimitPlan,
  rateLimitTableKey,
} from "./answers";
import { RATE_LIMIT_MODULE_ID } from "./module-id";
import { RATE_LIMIT_SCHEMA_PATH } from "./sources";

export const RATE_LIMIT_MIGRATION_NAME = "rate_limit_table";

/** A rate-limit answer anbase cannot carry into a migration it writes. */
export class RateLimitTableError extends Error {}

/** Rows are updated on every admit, so an append-only guard would refuse each one. */
export function refuseAppendOnly(
  project: ProjectView,
  plan: RateLimitPlan,
): void {
  if (plan.storage !== RATE_LIMIT_STORAGE.database) return;
  const db = project.manifest.modules[DB_MODULE_ID]?.answers ?? {};
  const key = rateLimitTableKey(plan);
  const guarded = resolveAppendOnlyTables(db).map(targetKey);
  if (!guarded.includes(key)) return;
  throw new RateLimitTableError(
    `rate-limit: db.appendOnlyTables lists ${key}, the rate-limit table, whose rows are updated on every request. Take it out of db.appendOnlyTables, or pick another rate-limit.tableName.`,
  );
}

/**
 * A table the `recorded` answers named, migrated under another name, is
 * refused: drizzle-kit would ask whether it was renamed, which no unattended
 * run can answer.
 */
export async function refuseTableMove(
  project: ProjectView,
  plan: RateLimitPlan,
  recorded: Answers | undefined,
): Promise<void> {
  if (plan.storage !== RATE_LIMIT_STORAGE.database) return;
  const before = recorded === undefined ? null : databaseTableKey(recorded);
  const key = rateLimitTableKey(plan);
  if (before === null || before === key) return;
  const tables = await snapshotTables(project, await journalTags(project));
  if (key in tables || !(before in tables)) return;
  throw new RateLimitTableError(
    `rate-limit: the table cannot move from ${before} to ${key} in a migration anbase writes: drizzle-kit would ask whether it was renamed. Keep tableName and schema as they were, or switch storage to memory first, run bun run db:generate to drop the old table, then set the new name.`,
  );
}

/** Whether drizzle-kit has yet to migrate the table. */
async function tablePending(
  project: ProjectView,
  plan: RateLimitPlan,
  recorded: Answers | undefined,
): Promise<boolean> {
  await refuseTableMove(project, plan, recorded);
  const tables = await snapshotTables(project, await journalTags(project));
  return !(rateLimitTableKey(plan) in tables);
}

/** The step `syncRateLimitMigration` would take; `anbase upgrade` shows it before `--apply`. */
export async function planRateLimitMigration(
  project: ProjectView,
  plan: RateLimitPlan,
): Promise<string[]> {
  if (plan.storage !== RATE_LIMIT_STORAGE.database) return [];
  refuseAppendOnly(project, plan);
  const recorded = await recordedAnswersOnDisk(project, RATE_LIMIT_MODULE_ID);
  if (!(await tablePending(project, plan, recorded))) return [];
  return [
    `generates the ${plan.tableName} table migration with bun run db:generate`,
  ];
}

async function warnForeign(ctx: Ctx, tag: string, plan: RateLimitPlan) {
  const names = [plan.tableName, plan.schema];
  const foreign = await foreignStatementCount(ctx, tag, names);
  if (!foreign) return;
  warn(
    ctx,
    MODULE_WARNING_CODE.MIGRATION_REVIEW,
    `rate-limit: ${migrationPath(tag)} also holds ${foreign} statement(s) that are not about ${plan.tableName}: db:generate picked up schema changes that were pending before rate-limit ran. Review the file before bun run ${DB_MIGRATE_SCRIPT}.`,
  );
}

/**
 * With storage=database, runs the project's own db:generate once for the
 * table: a plain migration, since rows change in place. `recorded` is the
 * answers the files were rendered with before this run, when known.
 */
export async function syncRateLimitMigration(
  ctx: Ctx,
  plan: RateLimitPlan,
  recorded: Answers | undefined,
): Promise<void> {
  if (plan.storage !== RATE_LIMIT_STORAGE.database) return;
  // A render records exec instead of running it, so drizzle-kit never creates
  // the files; `anbase upgrade` runs this on the project after it writes.
  if (ctx.target === CTX_TARGET.render) return;
  if (!(await tablePending(ctx, plan, recorded))) return;

  const tag = await generateSchemaMigration(ctx, {
    module: RATE_LIMIT_MODULE_ID,
    name: RATE_LIMIT_MIGRATION_NAME,
    configEnv: dbMigrationContext(ctx).configEnv,
  });
  if (tag === null) {
    warn(
      ctx,
      MODULE_WARNING_CODE.MANUAL_STEP,
      `rate-limit: db:generate found nothing to migrate, so ${RATE_LIMIT_SCHEMA_PATH} does not declare ${plan.tableName}. Declare it with createRateLimitTable, then run bun run db:generate.`,
    );
    return;
  }
  await warnForeign(ctx, tag, plan);
  ctx.log.info(
    `rate-limit: wrote the ${plan.tableName} table to ${migrationPath(tag)}; apply it with bun run ${DB_MIGRATE_SCRIPT}.`,
  );
}
