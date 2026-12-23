import { type TaskEnvVar, TURBO_TASK } from "../turborepo/contributions";

export const POLAR_ACCESS_TOKEN_ENV = "POLAR_ACCESS_TOKEN";

export const POLAR_WEBHOOK_SECRET_ENV = "POLAR_WEBHOOK_SECRET";

export const POLAR_SERVER_ENV = "POLAR_SERVER";

// The client throws and the webhook route answers 500 without them, so a
// test of either needs both. The server falls back to sandbox.
export const POLAR_TASK_ENV: readonly TaskEnvVar[] = [
  { name: POLAR_ACCESS_TOKEN_ENV, tasks: [TURBO_TASK.test], credential: true },
  {
    name: POLAR_WEBHOOK_SECRET_ENV,
    tasks: [TURBO_TASK.test],
    credential: true,
  },
];
