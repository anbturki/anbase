import { type ModuleTaskEnv, TURBO_TASK } from "../turborepo/contributions";
import { resolveAudit } from "./answers";

// audit.ts refuses to load without the cursor key, so any test importing it
// needs the key; it is a secret.
export const auditTaskEnv: ModuleTaskEnv = (answers) => [
  {
    name: resolveAudit(answers).cursorKeyEnv,
    tasks: [TURBO_TASK.test],
    credential: true,
  },
];
