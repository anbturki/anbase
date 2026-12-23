import type { R2LifecycleRule } from "./bucket-answers";

/**
 * "Buckets have a default lifecycle rule to expire multipart uploads seven
 * days after initiation" (developers.cloudflare.com/r2/buckets/object-lifecycles/).
 * A lifecycle resource sets the bucket's whole rule list, so a bucket with
 * rules writes this one too, or it would lose it.
 */
export const R2_MULTIPART_ABORT_DAYS = 7;

export const SECONDS_PER_DAY = 86_400;

export const R2_RULE_IDS = {
  abortMultipart: "abort-multipart-uploads",
  deletePrefix: "delete",
  everyObject: "all",
} as const;

/** A rule id that follows its prefix, so reordering the answer changes nothing. */
export function lifecycleRuleId(rule: R2LifecycleRule): string {
  const slug = rule.prefix.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const scope = slug === "" ? R2_RULE_IDS.everyObject : slug;
  return `${R2_RULE_IDS.deletePrefix}-${scope}`;
}
