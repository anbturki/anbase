import { CTX_TARGET, type Ctx, type ProjectView } from "@anbase/scaffold";
import type { AppRoleState } from "./app-role-answers";
import {
  appRoleMigration,
  appRoleStatements,
  parseAppRoleHeader,
} from "./app-role-sql";
import {
  journalTags,
  newestRecorded,
  type RecordedMigration,
  writeCustomMigration,
} from "./migrations";

export { MIGRATIONS_DIR, MIGRATIONS_PATH } from "./migrations";

export const APP_ROLE_MIGRATION_NAME = "app_role_grants";

/** The newest app-role migration and what it left in place; null when there is none. */
export function newestAppRoleMigration(
  ctx: ProjectView,
  tags: readonly string[],
): Promise<RecordedMigration<AppRoleState> | null> {
  return newestRecorded(ctx, tags, APP_ROLE_MIGRATION_NAME, parseAppRoleHeader);
}

/**
 * The statements a new app-role migration would hold to reach `desired`;
 * empty when the newest one already leaves it. Throws on a change anbase
 * cannot write, without writing anything.
 */
export async function pendingAppRoleStatements(
  project: ProjectView,
  desired: AppRoleState,
): Promise<string[]> {
  const newest = await newestAppRoleMigration(
    project,
    await journalTags(project),
  );
  return appRoleStatements(newest?.state ?? null, desired);
}

export interface AppRoleMigrationOptions {
  readonly desired: AppRoleState;
  /** The env var drizzle.config.ts reads, and a value that satisfies it. */
  readonly configEnv: Readonly<Record<string, string>>;
  /** Appended after the grants whenever a migration is written. */
  readonly trailing?: readonly string[];
}

/**
 * Adds a custom migration moving the grants from the newest app-role
 * migration to `desired`. Never edits an existing migration: drizzle-kit
 * creates the file, and only that new file is filled in.
 */
export async function addAppRoleMigration(
  ctx: Ctx,
  options: AppRoleMigrationOptions,
): Promise<void> {
  // A render records exec instead of running it, so drizzle-kit never creates
  // the file; `anbase upgrade` leaves migrations to a disk apply.
  if (ctx.target === CTX_TARGET.render) return;

  const statements = await pendingAppRoleStatements(ctx, options.desired);
  if (!statements.length) return;

  const path = await writeCustomMigration(ctx, {
    module: "db",
    name: APP_ROLE_MIGRATION_NAME,
    configEnv: options.configEnv,
    sql: appRoleMigration(options.desired, [
      ...statements,
      ...(options.trailing ?? []),
    ]),
  });
  ctx.log.info(
    `db: wrote the app-role grants to ${path}; apply it with bun run db:migrate.`,
  );
}
