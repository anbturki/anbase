import type { Answers, DeepReadonly, Manifest } from "@anbase/scaffold";
import {
  type AnswerableModule,
  recordedBeforeFills,
  withFills,
} from "../../answers";
import type { BuiltInModuleId } from "../../module-ids";
import cloudflareWorkersModule from "../cloudflare-workers";
import { resolveCredentials } from "../db";
import { resolveAppRole } from "../db/app-role-answers";
import { DB_MODULE_ID } from "../db/worker";
import {
  r2BucketFor,
  r2JurisdictionFor,
  STORAGE_MODULE_ID,
  storageClientOptions,
} from "../storage/worker";
import {
  BACKEND_WORKERS_MODULE_ID,
  CLOUDFLARE_WORKERS_MODULE_ID,
  type ObservabilitySettings,
  type R2Jurisdiction,
  resolveObservability,
  resolveWorkerSettings,
  type WorkersTarget,
} from "../workers";
import {
  BACKEND_WORKERS_TARGET,
  CLOUDFLARE_WORKERS_TARGET,
} from "../workers/targets";
import { WORKER_TARGETS, type WorkerTarget } from "./constants";

/** The modules whose answers shape the Terraform tree; it is re-rendered whenever one is applied or removed. */
export const TERRAFORM_OBSERVES = [
  DB_MODULE_ID,
  STORAGE_MODULE_ID,
  BACKEND_WORKERS_MODULE_ID,
  CLOUDFLARE_WORKERS_MODULE_ID,
] as const satisfies readonly BuiltInModuleId[];
export type ObservedModule = (typeof TERRAFORM_OBSERVES)[number];

export function isObserved(id: string): id is ObservedModule {
  return TERRAFORM_OBSERVES.some((observed) => observed === id);
}

/** Each applied observed module's answers. */
export type SiblingAnswers = Readonly<Partial<Record<ObservedModule, Answers>>>;

/** A change the render must see before the manifest does: a sibling being removed, or its previous answers. */
export interface SiblingChange {
  readonly id: ObservedModule;
  readonly answers: Answers | undefined;
}

// A module recorded before an answer existed rendered with that answer's
// old value, so its Worker shell must match what its deploys send.
const FILLED_MODULES: readonly AnswerableModule[] = [cloudflareWorkersModule];

export function siblingAnswers(
  manifest: DeepReadonly<Manifest>,
  change?: SiblingChange,
): SiblingAnswers {
  const filled = withFills({}, recordedBeforeFills(FILLED_MODULES, manifest));
  const out: Partial<Record<ObservedModule, Answers>> = {};
  for (const id of TERRAFORM_OBSERVES) {
    const entry = manifest.modules[id];
    if (!entry) continue;
    out[id] = { ...entry.answers, ...filled[id] };
  }
  if (change === undefined) return out;
  if (change.answers === undefined) delete out[change.id];
  else out[change.id] = change.answers;
  return out;
}

export interface WorkerFacts {
  readonly name: string;
  readonly environments: readonly string[];
  readonly observability: ObservabilitySettings;
}

export interface SiblingFacts {
  /** db's database name, while db is applied. */
  readonly database: string | undefined;
  /** db's app role, while db is applied and sets one. */
  readonly appRole: string | undefined;
  readonly workers: Readonly<Partial<Record<WorkerTarget, WorkerFacts>>>;
  /** storage's answers for a Worker target (undefined: the top level), while storage is applied. */
  readonly storage: StorageFacts | undefined;
}

export interface StorageFacts {
  bucket(environment: string | undefined): string | undefined;
  jurisdiction(environment: string | undefined): R2Jurisdiction | undefined;
  /** storage.directUploads: browsers upload straight to the bucket, which then needs CORS. */
  readonly directUploads: boolean;
}

const WORKER_MODULES: Readonly<
  Record<
    WorkerTarget,
    { readonly id: ObservedModule; readonly target: WorkersTarget }
  >
> = {
  backend: { id: BACKEND_WORKERS_MODULE_ID, target: BACKEND_WORKERS_TARGET },
  client: {
    id: CLOUDFLARE_WORKERS_MODULE_ID,
    target: CLOUDFLARE_WORKERS_TARGET,
  },
};

function allWorkerFacts(
  appName: string,
  siblings: SiblingAnswers,
): Partial<Record<WorkerTarget, WorkerFacts>> {
  const facts: Partial<Record<WorkerTarget, WorkerFacts>> = {};
  for (const target of WORKER_TARGETS) {
    const answers = siblings[WORKER_MODULES[target].id];
    facts[target] = workerFacts(appName, target, answers);
  }
  return facts;
}

function workerFacts(
  appName: string,
  target: WorkerTarget,
  answers: Answers | undefined,
): WorkerFacts | undefined {
  if (answers === undefined) return undefined;
  const workersTarget = WORKER_MODULES[target].target;
  const settings = resolveWorkerSettings(workersTarget, appName, answers);
  return {
    name: settings.name,
    environments: settings.environments,
    observability: resolveObservability(
      workersTarget.moduleId,
      answers,
      settings.environments,
    ),
  };
}

function appRoleOf(db: Answers | undefined): string | undefined {
  if (db === undefined) return undefined;
  const role = resolveAppRole(db, resolveCredentials(db).user).role;
  return role === "" ? undefined : role;
}

export function siblingFacts(
  appName: string,
  siblings: SiblingAnswers,
): SiblingFacts {
  const { db, storage } = siblings;
  return {
    database: db === undefined ? undefined : resolveCredentials(db).database,
    appRole: appRoleOf(db),
    workers: allWorkerFacts(appName, siblings),
    storage:
      storage === undefined
        ? undefined
        : {
            bucket: (environment) => r2BucketFor(storage, environment),
            jurisdiction: (environment) =>
              r2JurisdictionFor(storage, environment),
            directUploads: storageClientOptions(storage).directUploads,
          },
  };
}
