import type { BuiltInModuleId } from "../../module-ids";

export const TERRAFORM_MODULE_ID =
  "terraform" as const satisfies BuiltInModuleId;

/** Where each environment root keeps its state. */
export const STATE_BACKENDS = ["r2", "s3", "local"] as const;
export type StateBackend = (typeof STATE_BACKENDS)[number];
export const STATE_BACKEND = {
  r2: "r2",
  s3: "s3",
  local: "local",
} as const satisfies { readonly [K in StateBackend]: K };

/** Whether an environment keeps its state in the shared bucket or in one of its own, with its own keys. */
export const STATE_SCOPES = ["shared", "environment"] as const;
export type StateScope = (typeof STATE_SCOPES)[number];
export const STATE_SCOPE = {
  shared: "shared",
  environment: "environment",
} as const satisfies { readonly [K in StateScope]: K };

/** Who runs the Workers and the resources they bind. */
export const EDGE_PROVIDERS = ["cloudflare", "none"] as const;
export type EdgeProvider = (typeof EDGE_PROVIDERS)[number];

/** Who hosts each environment's Postgres. */
export const DATABASE_PROVIDERS = ["neon", "none"] as const;
export type DatabaseProvider = (typeof DATABASE_PROVIDERS)[number];

/** The two Worker targets a Terraform root can hold a shell for. */
export const WORKER_TARGETS = ["backend", "client"] as const;
export type WorkerTarget = (typeof WORKER_TARGETS)[number];

/** The `region` answer's target for the state bucket, next to the adapters' own targets. */
export const STATE_REGION_TARGET = "state";

/** Root directory names under the Terraform directory. */
export const ROOT_DIRS = {
  bootstrap: "bootstrap",
  modules: "modules",
  bin: "bin",
} as const;

// cloudflare_r2_bucket.location's values (cloudflare/cloudflare 5.25.0 schema).
export const R2_LOCATIONS = [
  "apac",
  "eeur",
  "enam",
  "weur",
  "wnam",
  "oc",
] as const;

/** R2's bucket-scoped permission groups (developers.cloudflare.com/r2/api/tokens/). */
export const R2_BUCKET_PERMISSION_GROUPS = {
  read: "Workers R2 Storage Bucket Item Read",
  write: "Workers R2 Storage Bucket Item Write",
} as const;

/** Separates `r2Cors` and `r2CorsHeaders` entries, whose values hold commas. */
export const RULE_ENTRY_SEPARATOR = ";";

// One table for R2 CORS, in @anbase/storage/cors, where the sources are cited.
export {
  CORS_MAX_AGE_LIMIT_SECONDS as R2_CORS_MAX_AGE_MAX,
  CORS_METHODS as R2_CORS_METHODS,
  CORS_ORIGIN_SOURCE as R2_CORS_ORIGIN_SOURCE,
} from "@anbase/storage/cors";

/** Day counts the R2 answers take: 1 up to this many digits. */
export const R2_DAYS_DIGITS = 5;
