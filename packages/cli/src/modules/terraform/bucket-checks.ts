import { bucketKey, ruleTargets } from "./bucket-answers";
import { STATE_BACKEND, TERRAFORM_MODULE_ID } from "./constants";
import type { EnvironmentPlan } from "./plan";
import type { TerraformSettings } from "./settings";
import { stateBuckets } from "./state/r2-buckets";

function label(key: string): string {
  return `${TERRAFORM_MODULE_ID}: ${key}`;
}

// R2 bucket names are unique on the account, and every root uses one
// account, so a bucket another part of the tree creates is taken.
function takenNames(
  settings: TerraformSettings,
  environments: readonly EnvironmentPlan[],
): Map<string, string> {
  const taken = new Map<string, string>();
  for (const environment of environments) {
    const store = environment.objectStore;
    if (store === undefined) continue;
    taken.set(
      store.name,
      `the ${environment.environment} root's storage bucket`,
    );
  }
  if (settings.stateBackend === STATE_BACKEND.r2) {
    for (const bucket of stateBuckets(settings)) {
      taken.set(bucket.name, "a Terraform state bucket");
    }
  }
  return taken;
}

function checkNames(
  settings: TerraformSettings,
  environments: readonly EnvironmentPlan[],
): void {
  const taken = takenNames(settings, environments);
  for (const bucket of settings.r2.buckets) {
    const owner = taken.get(bucket.name);
    if (owner === undefined) continue;
    throw new Error(
      `${label("r2Buckets")} lists ${bucketKey(bucket.environment, bucket.name)}, which is ${owner}; bucket names are unique on the Cloudflare account, so pick another name.`,
    );
  }
}

function createdBy(
  settings: TerraformSettings,
  environments: readonly EnvironmentPlan[],
): Set<string> {
  const created = new Set(
    settings.r2.buckets.map((bucket) =>
      bucketKey(bucket.environment, bucket.name),
    ),
  );
  for (const environment of environments) {
    const store = environment.objectStore;
    if (store !== undefined) {
      created.add(bucketKey(environment.environment, store.name));
    }
  }
  return created;
}

/** Refuses a bucket name the tree already uses, and a rule for a bucket no root creates. */
export function checkBuckets(
  settings: TerraformSettings,
  environments: readonly EnvironmentPlan[],
): void {
  checkNames(settings, environments);
  const created = createdBy(settings, environments);
  const stray = ruleTargets(settings.r2).find((key) => !created.has(key));
  if (stray === undefined) return;
  throw new Error(
    `${label("r2Cors, r2Lifecycle or r2MultipartAbortDays")} names ${stray}, a bucket that root does not create; list it in terraform.r2Buckets, or name the root's storage bucket.`,
  );
}
