import { PART_INSTANCE_SEPARATOR, partBase, partInstance } from "../adapter";
import {
  bucketKey,
  type R2CorsRule,
  type R2LifecycleRule,
  ruleTargets,
} from "../bucket-answers";
import { ACCOUNT_ID } from "../cloudflare-account";
import { ROOT_DIRS } from "../constants";
import { attr, expr, type HclBlock, type HclItem, obj } from "../hcl";
import { regionFor } from "../naming";
import { guardedModuleDir, moduleCall, moduleSource } from "../parts";
import { valueIn } from "../per-environment";
import type { EnvironmentPlan } from "../plan";
import { lifecycleRuleId, SECONDS_PER_DAY } from "../r2-rules";
import type { TerraformSettings } from "../settings";
import { CLOUDFLARE_PART } from "./cloudflare-tokens";

/** The child module every bucket `terraform.r2Buckets` names is created through. */
export const R2_BUCKET_MODULE = "r2-bucket";

/** The inputs that carry a bucket's rules. */
export const R2_RULE_INPUTS = {
  cors: "cors_rules",
  lifecycle: "lifecycle_rules",
  abortMultipart: "abort_multipart_after_seconds",
} as const;

const MODULE_PREFIX = `${CLOUDFLARE_PART.r2}_`;

export function bucketPart(name: string): string {
  return `${CLOUDFLARE_PART.r2}${PART_INSTANCE_SEPARATOR}${name}`;
}

/** The bucket a part names, when it is one `r2Buckets` creates. */
export function bucketOfPart(part: string): string | undefined {
  if (partBase(part) !== CLOUDFLARE_PART.r2) return undefined;
  return partInstance(part);
}

/** A bucket's module call: one per bucket, so a removed block can name it. */
export function bucketModule(name: string): string {
  return `${MODULE_PREFIX}${name.replaceAll("-", "_")}`;
}

export function bucketModuleDir(
  settings: TerraformSettings,
  environment: string,
): string {
  return guardedModuleDir(
    `${ROOT_DIRS.modules}/${R2_BUCKET_MODULE}`,
    valueIn(settings.preventDestroy, environment),
  );
}

// Every value was matched by its answer's pattern, so none holds a quote.
function strings(values: readonly string[]): string {
  return `[${values.map((value) => JSON.stringify(value)).join(", ")}]`;
}

function field(name: string, value: string | undefined): string {
  return value === undefined ? "" : `, ${name} = ${value}`;
}

function corsRules(settings: TerraformSettings, key: string): string {
  const r2 = settings.r2;
  const headers = r2.corsHeaders.get(key);
  const expose = r2.corsExposeHeaders.get(key);
  const maxAge = r2.corsMaxAge.get(key);
  const options = [
    field("headers", headers && strings(headers)),
    field("expose_headers", expose && strings(expose)),
    field("max_age_seconds", maxAge === undefined ? undefined : String(maxAge)),
  ].join("");
  const items = (r2.cors.get(key) ?? []).map(
    (rule: R2CorsRule) =>
      `{ methods = ${strings(rule.methods)}, origins = ${strings(rule.origins)}${options} }`,
  );
  return `[${items.join(", ")}]`;
}

function lifecycleRules(rules: readonly R2LifecycleRule[]): string {
  const items = rules.map(
    (rule) =>
      `{ id = ${JSON.stringify(lifecycleRuleId(rule))}, prefix = ${JSON.stringify(rule.prefix)}, delete_after_seconds = ${rule.days * SECONDS_PER_DAY} }`,
  );
  return `[${items.join(", ")}]`;
}

function abortSeconds(settings: TerraformSettings, key: string): number {
  const days = settings.r2.multipartAbortDays;
  return (days.overrides.get(key) ?? days.fallback) * SECONDS_PER_DAY;
}

/** A bucket a root creates through the bucket module: one r2Buckets lists, or its storage bucket with rules. */
export interface BucketTarget {
  readonly environment: string;
  readonly name: string;
  readonly location: string | undefined;
  readonly jurisdiction: string | undefined;
}

/** The bucket module's arguments: the bucket, then its rules. */
export function bucketArgs(
  settings: TerraformSettings,
  bucket: BucketTarget,
): HclItem[] {
  const key = bucketKey(bucket.environment, bucket.name);
  return [
    attr("account_id", ACCOUNT_ID),
    attr("name", bucket.name),
    attr(
      "location",
      bucket.location ??
        regionFor(settings, CLOUDFLARE_PART.r2, bucket.environment),
    ),
    attr("jurisdiction", bucket.jurisdiction),
    attr(R2_RULE_INPUTS.cors, expr(corsRules(settings, key))),
    attr(
      R2_RULE_INPUTS.lifecycle,
      expr(lifecycleRules(settings.r2.lifecycle.get(key) ?? [])),
    ),
    attr(R2_RULE_INPUTS.abortMultipart, abortSeconds(settings, key)),
  ];
}

/** The r2 provider alias every bucket call is given. */
export const R2_PROVIDERS = attr(
  "providers",
  obj([attr("cloudflare", expr(`cloudflare.${CLOUDFLARE_PART.r2}`))]),
);

/**
 * Whether the root's storage bucket has rules, so it is created through the
 * bucket module: every rule target names a bucket the root creates (checked
 * when the plan is made), and one r2Buckets does not list is storage's.
 */
export function storageHasRules(
  settings: TerraformSettings,
  environment: string,
): boolean {
  const listed = new Set(
    settings.r2.buckets
      .filter((bucket) => bucket.environment === environment)
      .map((bucket) => bucketKey(environment, bucket.name)),
  );
  return ruleTargets(settings.r2).some(
    (key) => key.startsWith(bucketKey(environment, "")) && !listed.has(key),
  );
}

/** One module call per bucket `r2Buckets` lists for this environment, by part id. */
export function bucketCalls(
  settings: TerraformSettings,
  environment: EnvironmentPlan,
): Map<string, HclBlock> {
  const calls = new Map<string, HclBlock>();
  for (const bucket of environment.buckets) {
    const source = moduleSource(
      settings,
      bucketModuleDir(settings, bucket.environment),
    );
    calls.set(
      bucketPart(bucket.name),
      moduleCall(
        bucketModule(bucket.name),
        source,
        R2_PROVIDERS,
        bucketArgs(settings, bucket),
      ),
    );
  }
  return calls;
}
