import { CTX_TARGET, type Ctx, type ProjectView } from "@anbase/scaffold";
import { DATABASE_URL_ENV } from "../paths";
import {
  type AppRoleState,
  resolveAppRole,
  resolveMigrationUrlEnv,
} from "./app-role-answers";
import {
  addAppRoleMigration,
  MIGRATIONS_PATH,
  pendingAppRoleStatements,
} from "./app-role-migration";
import { resolveAppendOnlyTables } from "./append-only-answers";
import {
  appendOnlyRevokes,
  migratedTargets,
  pendingAppendOnlyStatements,
  planAppendOnlyMigration,
  syncAppendOnlyMigration,
} from "./append-only-migration";
import { localPostgresUrl, resolveCredentials } from "./index";

type RawAnswers = Readonly<Record<string, unknown>>;

function appRoleOf(answers: RawAnswers): AppRoleState {
  return resolveAppRole(answers, resolveCredentials(answers).user);
}

/** Throws, before db writes anything, on an append-only change anbase refuses. */
export async function checkMigrations(
  ctx: Ctx,
  answers: RawAnswers,
): Promise<void> {
  const appendOnly = resolveAppendOnlyTables(answers);
  if (ctx.target === CTX_TARGET.render) return;
  await pendingAppendOnlyStatements(ctx, appendOnly, appRoleOf(answers).role);
}

// Every app-role migration re-grants UPDATE and DELETE on ALL TABLES, so it
// ends by revoking them again on the append-only tables that still exist.
export async function syncMigrations(
  ctx: Ctx,
  answers: RawAnswers,
): Promise<void> {
  const desired = appRoleOf(answers);
  const appendOnly = resolveAppendOnlyTables(answers);
  const urlEnv = resolveMigrationUrlEnv(answers, DATABASE_URL_ENV);
  const configEnv = {
    [urlEnv]: localPostgresUrl(ctx, resolveCredentials(answers)),
  };
  await addAppRoleMigration(ctx, {
    desired,
    configEnv,
    trailing: appendOnlyRevokes(
      await migratedTargets(ctx, appendOnly),
      desired.role,
    ),
  });
  await syncAppendOnlyMigration(ctx, {
    targets: appendOnly,
    role: desired.role,
    configEnv,
  });
}

export async function planMigrations(
  project: ProjectView,
  answers: RawAnswers,
): Promise<string[]> {
  const desired = appRoleOf(answers);
  const appendOnly = await planAppendOnlyMigration(
    project,
    resolveAppendOnlyTables(answers),
    desired.role,
  );
  const statements = await pendingAppRoleStatements(project, desired);
  if (!statements.length) return appendOnly;
  return [
    `writes a migration for the app-role grants (${statements.length} statements) to ${MIGRATIONS_PATH}`,
    ...appendOnly,
  ];
}
