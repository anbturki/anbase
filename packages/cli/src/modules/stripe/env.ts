import { type TaskEnvVar, TURBO_TASK } from "../turborepo/contributions";

export const STRIPE_SECRET_KEY_ENV = "STRIPE_SECRET_KEY";

export const STRIPE_WEBHOOK_SECRET_ENV = "STRIPE_WEBHOOK_SECRET";

export const STRIPE_PUBLISHABLE_KEY_ENV = "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY";

// The client throws and the webhook route answers 500 without them, so a
// test of either needs both.
export const STRIPE_TASK_ENV: readonly TaskEnvVar[] = [
  { name: STRIPE_SECRET_KEY_ENV, tasks: [TURBO_TASK.test], credential: true },
  {
    name: STRIPE_WEBHOOK_SECRET_ENV,
    tasks: [TURBO_TASK.test],
    credential: true,
  },
];
