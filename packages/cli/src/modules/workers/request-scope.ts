import type { WorkerImport } from "../backend-workers/contributions";
import { ELYSIA_PACKAGE } from "../paths";

/** What a layer imports to read a binding with `workerBinding`. */
export const WORKER_ENV_IMPORT: WorkerImport = {
  from: ELYSIA_PACKAGE,
  named: ["workerEnv"],
};

/** The expression that reads one binding inside a request. */
export function workerBinding(binding: string): string {
  return `workerEnv<WorkerBindings>().${binding}`;
}
