import type { Ctx, ProjectView } from "@anbase/scaffold";
import { DATABASE_URL_ENV } from "../paths";
import {
  type AppRoleState,
  resolveAppRole,
  resolveMigrationUrlEnv,
} from "./app-role-answers";
import {
  localPostgresUrl,
  recordedAnswers,
  recordedCredentials,
} from "./index";

/** What another module needs from db's recorded answers to add a migration of its own. */
export interface DbMigrationContext {
  /** The env var drizzle.config.ts reads, set to the local owner connection. */
  readonly configEnv: Readonly<Record<string, string>>;
  readonly appRole: AppRoleState;
}

/** The app role db's recorded answers grant; `role` is empty while it is off. */
export function recordedAppRole(project: ProjectView): AppRoleState {
  return resolveAppRole(
    recordedAnswers(project),
    recordedCredentials(project).user,
  );
}

export function dbMigrationContext(ctx: Ctx): DbMigrationContext {
  const answers = recordedAnswers(ctx);
  const urlEnv = resolveMigrationUrlEnv(answers, DATABASE_URL_ENV);
  return {
    configEnv: {
      [urlEnv]: localPostgresUrl(ctx, recordedCredentials(ctx)),
    },
    appRole: recordedAppRole(ctx),
  };
}
