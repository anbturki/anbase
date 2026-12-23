import { environmentWorkerName } from "../workers/name";
import type { R2BucketSetting } from "./bucket-answers";
import { checkBuckets } from "./bucket-checks";
import {
  TERRAFORM_MODULE_ID,
  WORKER_TARGETS,
  type WorkerTarget,
} from "./constants";
import { directUploadCorsWarnings } from "./direct-upload-cors";
import type { TerraformSettings } from "./settings";
import type { SiblingFacts, WorkerFacts } from "./siblings";

/** What one Workers deploy releases: one environment's Worker, or the top-level one. */
export interface DeployTarget {
  /** undefined: the top-level Worker. */
  readonly environment: string | undefined;
}

/** A Worker a root owns: the Workers module's facts and the target deployed. */
export interface WorkerDeployment {
  readonly worker: WorkerFacts;
  readonly target: DeployTarget;
}

/** The bucket the backend Worker binds: storage's name for the target when it sets one, else a derived one. */
export interface ObjectStorePlan {
  readonly name: string;
  readonly jurisdiction: string | undefined;
}

export interface EnvironmentPlan {
  readonly environment: string;
  /** The backend Worker targets this root's connection pooler and bucket feed. */
  readonly backendTargets: readonly DeployTarget[];
  readonly workers: readonly WorkerDeployment[];
  /** The backend Worker reads the database here, so it wants a pooled connection. */
  readonly pooledConnection: boolean;
  readonly objectStore: ObjectStorePlan | undefined;
  /** The buckets terraform.r2Buckets gives this root. */
  readonly buckets: readonly R2BucketSetting[];
}

export interface TerraformPlan {
  readonly environments: readonly EnvironmentPlan[];
  /** The Postgres role Terraform creates, from terraform.appRole or db.appRole. */
  readonly appRole: string | undefined;
  /** db's database name, else the database the Neon project is created with. */
  readonly database: string | undefined;
  readonly warnings: readonly string[];
}

function targetsFor(
  settings: TerraformSettings,
  worker: WorkerFacts | undefined,
  environment: string,
): DeployTarget[] {
  if (worker === undefined) return [];
  const targets: DeployTarget[] = [];
  if (worker.environments.includes(environment)) targets.push({ environment });
  if (settings.topLevelEnvironment === environment) {
    targets.push({ environment: undefined });
  }
  return targets;
}

function objectStoreFor(
  settings: TerraformSettings,
  facts: SiblingFacts,
  environment: string,
  targets: readonly DeployTarget[],
): ObjectStorePlan | undefined {
  const storage = facts.storage;
  if (storage === undefined || !targets.length) return undefined;
  // The environment's own Worker target when it has one, else the top-level Worker.
  const target = targets.find((entry) => entry.environment !== undefined);
  const derived = `${settings.namePrefix}-${environment}-${settings.r2BucketSuffix}`;
  return {
    name: storage.bucket(target?.environment) ?? derived,
    jurisdiction: storage.jurisdiction(target?.environment),
  };
}

function environmentPlan(
  settings: TerraformSettings,
  facts: SiblingFacts,
  environment: string,
): EnvironmentPlan {
  const workers: WorkerDeployment[] = [];
  for (const name of WORKER_TARGETS) {
    const worker = facts.workers[name];
    if (worker === undefined) continue;
    for (const target of targetsFor(settings, worker, environment)) {
      workers.push({ worker, target });
    }
  }
  const backendTargets = targetsFor(
    settings,
    facts.workers.backend,
    environment,
  );
  return {
    environment,
    backendTargets,
    workers,
    pooledConnection: facts.database !== undefined && backendTargets.length > 0,
    objectStore: objectStoreFor(settings, facts, environment, backendTargets),
    buckets: settings.r2.buckets.filter(
      (bucket) => bucket.environment === environment,
    ),
  };
}

function workerWarnings(
  settings: TerraformSettings,
  target: WorkerTarget,
  worker: WorkerFacts | undefined,
): string[] {
  if (worker === undefined) return [];
  const warnings: string[] = [];
  const missing = worker.environments.filter(
    (environment) => !settings.environments.includes(environment),
  );
  for (const environment of missing) {
    warnings.push(
      `${TERRAFORM_MODULE_ID}: the ${target} Worker's ${environment} environment has no Terraform root, so nothing creates ${environmentWorkerName(worker.name, environment)}; add ${environment} to terraform.environments.`,
    );
  }
  const unowned =
    !worker.environments.length && settings.topLevelEnvironment === undefined;
  if (unowned) {
    warnings.push(
      `${TERRAFORM_MODULE_ID}: the ${target} Worker has no environments and terraform.topLevelEnvironment is not set, so no Terraform root owns ${worker.name}; set it with --answer ${TERRAFORM_MODULE_ID}.topLevelEnvironment=<env>.`,
    );
  }
  return warnings;
}

export function terraformPlan(
  settings: TerraformSettings,
  facts: SiblingFacts,
): TerraformPlan {
  const warnings = WORKER_TARGETS.flatMap((target) =>
    workerWarnings(settings, target, facts.workers[target]),
  );
  const environments = settings.environments.map((environment) =>
    environmentPlan(settings, facts, environment),
  );
  checkBuckets(settings, environments);
  if (facts.storage?.directUploads) {
    warnings.push(...directUploadCorsWarnings(settings.r2, environments));
  }
  return {
    environments,
    appRole: settings.appRole ?? facts.appRole,
    database: facts.database,
    warnings,
  };
}
