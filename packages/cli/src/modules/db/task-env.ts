import { DATABASE_URL_ENV } from "../paths";
import {
  type ModuleTaskEnv,
  type TaskEnvVar,
  TURBO_TASK,
} from "../turborepo/contributions";
import { resolveMigrationUrlEnv } from "./app-role-answers";

// A test that reaches Postgres needs the URL, and the grant tests connect as
// the owner through the migration URL when one is set; nothing generated
// reads either at build time. Both carry a password.
export const dbTaskEnv: ModuleTaskEnv = (answers) => {
  const migrationUrlEnv = resolveMigrationUrlEnv(answers, DATABASE_URL_ENV);
  const vars: TaskEnvVar[] = [
    { name: DATABASE_URL_ENV, tasks: [TURBO_TASK.test], credential: true },
  ];
  if (migrationUrlEnv !== DATABASE_URL_ENV) {
    vars.push({
      name: migrationUrlEnv,
      tasks: [TURBO_TASK.test],
      credential: true,
    });
  }
  return vars;
};
