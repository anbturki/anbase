import { partBase, partInstance } from "../adapter";
import { accountScopedId, bucketImportId } from "../cloudflare-account";
import {
  IMPORT_ANSWERS,
  type ImportTarget,
  noId,
  requiredId,
} from "../imports";
import type { EnvironmentPlan } from "../plan";
import { bucketOfPart } from "./cloudflare-buckets";
import { CLOUDFLARE_PART } from "./cloudflare-tokens";

// Import ids from cloudflare/cloudflare v5.25.0 (docs/resources/*.md, the
// ImportState of internal/services/*/resource.go):
// cloudflare_worker <account_id>/<worker_id>, and the Workers API takes a
// Worker's name for its id; cloudflare_hyperdrive_config
// <account_id>/<hyperdrive_id>; cloudflare_r2_bucket: see bucketImportId.
const ANSWER = IMPORT_ANSWERS.root;

export function cloudflareImportTarget(
  environment: EnvironmentPlan,
  part: string,
  id: string | undefined,
  moduleOf: (part: string) => string,
): ImportTarget {
  const entry = `${environment.environment}:${part}`;
  const module = `module.${moduleOf(part)}`;
  const base = partBase(part);
  const worker = partInstance(part);
  if (base === CLOUDFLARE_PART.workers && worker !== undefined) {
    return {
      to: `${module}.cloudflare_worker.this["${worker}"]`,
      id: accountScopedId(id ?? worker),
    };
  }
  if (base === CLOUDFLARE_PART.hyperdrive) {
    const hyperdrive = requiredId(ANSWER, entry, id, "Hyperdrive config id");
    return {
      to: `${module}.cloudflare_hyperdrive_config.this`,
      id: accountScopedId(hyperdrive),
    };
  }
  const bucket = bucketOfPart(part);
  if (bucket !== undefined) {
    noId(ANSWER, entry, id);
    const listed = environment.buckets.find((item) => item.name === bucket);
    return {
      to: `${module}.cloudflare_r2_bucket.this`,
      id: bucketImportId(bucket, listed?.jurisdiction),
    };
  }
  const store = environment.objectStore;
  if (base === CLOUDFLARE_PART.r2 && store !== undefined) {
    noId(ANSWER, entry, id);
    return {
      to: `${module}.cloudflare_r2_bucket.this`,
      id: bucketImportId(store.name, store.jurisdiction),
    };
  }
  throw new Error(
    `terraform: ${ANSWER} entry ${entry} names nothing to import.`,
  );
}
