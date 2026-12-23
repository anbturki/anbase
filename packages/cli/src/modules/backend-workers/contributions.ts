import type { Answers, Ctx } from "@anbase/scaffold";
import type { BuiltInModuleId } from "../../module-ids";
import { dbWorkerContribution } from "../db/worker";
import { emailWorkerContribution } from "../email/worker";
import { storageWorkerContribution } from "../storage/worker";
import type { WorkerBindings } from "../workers";

/** One import the generated `src/lib/bindings.ts` needs; imports from one module are merged. */
export interface WorkerImport {
  readonly from: string;
  readonly named?: readonly string[];
  readonly types?: readonly string[];
}

/** Fields on the generated `WorkerBindings` type: binding name to TypeScript type. */
export interface WorkerBindingTypes {
  readonly imports?: readonly WorkerImport[];
  readonly fields: Readonly<Record<string, string>>;
}

/** One layer of the per-request `around` chain: an expression of type `WorkerAround`. */
export interface WorkerAroundLayer {
  readonly imports?: readonly WorkerImport[];
  readonly layer: string;
}

/**
 * What a module adds to the backend Worker while both are applied. Each
 * function gets the module's recorded answers (possibly without its
 * defaults, on a project applied before they were recorded) and must throw
 * on an invalid one.
 */
export interface BackendWorkerContribution {
  /** Bindings at the top level (`environment` undefined) or in `env.<environment>`. */
  readonly bindings?: (
    answers: Answers,
    environment: string | undefined,
  ) => WorkerBindings;
  readonly bindingTypes?: (answers: Answers) => WorkerBindingTypes;
  readonly around?: (
    answers: Answers,
    scope: string,
  ) => WorkerAroundLayer | undefined;
}

/**
 * Every module that contributes to the backend Worker, in `around` order:
 * the first is the outermost layer. `backend-workers` observes exactly these
 * ids and regenerates `wrangler.jsonc` and `src/lib/bindings.ts` from them
 * whenever one is applied or removed, in either order.
 */
export const BACKEND_WORKER_CONTRIBUTORS = [
  "db",
  "storage",
  "email",
] as const satisfies readonly BuiltInModuleId[];

export type BackendWorkerContributor =
  (typeof BACKEND_WORKER_CONTRIBUTORS)[number];

export const BACKEND_WORKER_CONTRIBUTIONS: Readonly<
  Record<BackendWorkerContributor, BackendWorkerContribution>
> = {
  db: dbWorkerContribution,
  storage: storageWorkerContribution,
  email: emailWorkerContribution,
};

export interface Contributor {
  readonly contribution: BackendWorkerContribution;
  readonly answers: Answers;
}

/** The applied contributors, in `around` order, but `excluding` (one being removed). */
export function presentContributors(
  ctx: Ctx,
  excluding: string | undefined,
): Contributor[] {
  const present: Contributor[] = [];
  for (const id of BACKEND_WORKER_CONTRIBUTORS) {
    const recorded = ctx.manifest.modules[id];
    if (!recorded || id === excluding) continue;
    present.push({
      contribution: BACKEND_WORKER_CONTRIBUTIONS[id],
      answers: recorded.answers ?? {},
    });
  }
  return present;
}
