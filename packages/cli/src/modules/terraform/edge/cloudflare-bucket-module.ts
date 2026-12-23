import type { RenderedParts } from "../adapter";
import { CLOUDFLARE_PROVIDER } from "../cloudflare-account";
import { attr, block, expr, hclFile, sections } from "../hcl";
import { moduleVersionsFile, output, type TreeFiles, variable } from "../parts";
import { valueIn } from "../per-environment";
import { R2_RULE_IDS } from "../r2-rules";
import type { TerraformSettings } from "../settings";
import {
  bucketModuleDir,
  bucketOfPart,
  R2_RULE_INPUTS,
  storageHasRules,
} from "./cloudflare-buckets";
import { ACCOUNT_ID_INPUT } from "./cloudflare-modules";
import { CLOUDFLARE_PART } from "./cloudflare-tokens";

const CORS_TYPE = `list(object({
    methods         = list(string)
    origins         = list(string)
    headers         = optional(list(string))
    expose_headers  = optional(list(string))
    max_age_seconds = optional(number)
  }))`;

const LIFECYCLE_TYPE = `list(object({
    id                   = string
    prefix               = string
    delete_after_seconds = number
  }))`;

// cloudflare/cloudflare 5.25.0 cloudflare_r2_bucket_cors.rules: allowed.methods
// and allowed.origins required; allowed.headers, expose_headers and
// max_age_seconds optional.
const CORS_RULES = `[for rule in var.${R2_RULE_INPUTS.cors} : {
    allowed = {
      methods = rule.methods
      origins = rule.origins
      headers = rule.headers
    }
    expose_headers  = rule.expose_headers
    max_age_seconds = rule.max_age_seconds
  }]`;

// cloudflare_r2_bucket_lifecycle.rules (same provider): max_age is in seconds.
const LIFECYCLE_RULES = `concat(
    [{
      id                                 = "${R2_RULE_IDS.abortMultipart}"
      enabled                            = true
      conditions                         = { prefix = "" }
      abort_multipart_uploads_transition = { condition = { type = "Age", max_age = var.${R2_RULE_INPUTS.abortMultipart} } }
      delete_objects_transition          = null
    }],
    [for rule in var.${R2_RULE_INPUTS.lifecycle} : {
      id                                 = rule.id
      enabled                            = true
      conditions                         = { prefix = rule.prefix }
      abort_multipart_uploads_transition = null
      delete_objects_transition          = { condition = { type = "Age", max_age = rule.delete_after_seconds } }
    }],
  )`;

function ruleResource(
  type: string,
  input: string,
  rules: string,
): ReturnType<typeof block> {
  return block(
    "resource",
    [type, "this"],
    sections(
      [attr("count", expr(`length(var.${input}) > 0 ? 1 : 0`))],
      [
        attr("account_id", expr("var.account_id")),
        attr("bucket_name", expr("cloudflare_r2_bucket.this.name")),
        attr("jurisdiction", expr("var.jurisdiction")),
        attr("rules", expr(rules)),
      ],
    ),
  );
}

function bucketResource(preventDestroy: boolean) {
  return block(
    "resource",
    ["cloudflare_r2_bucket", "this"],
    sections(
      [
        attr("account_id", expr("var.account_id")),
        attr("name", expr("var.name")),
        attr("location", expr("var.location")),
        attr("jurisdiction", expr("var.jurisdiction")),
      ],
      preventDestroy
        ? [block("lifecycle", [], [attr("prevent_destroy", true)])]
        : [],
    ),
  );
}

function variables() {
  const optional = { optional: true } as const;
  return hclFile([
    ACCOUNT_ID_INPUT,
    variable("name", "Bucket name.", "string"),
    variable(
      "location",
      "Location hint; null lets R2 choose.",
      "string",
      optional,
    ),
    variable(
      "jurisdiction",
      "Jurisdiction the objects stay in; null for R2's default.",
      "string",
      optional,
    ),
    variable(
      R2_RULE_INPUTS.cors,
      "CORS rules; an empty list leaves the bucket without a CORS policy.",
      CORS_TYPE,
    ),
    variable(
      R2_RULE_INPUTS.lifecycle,
      "Objects to delete after an age; with any, the bucket also gets the rule that aborts unfinished multipart uploads.",
      LIFECYCLE_TYPE,
    ),
    variable(
      R2_RULE_INPUTS.abortMultipart,
      "Seconds after which an unfinished multipart upload is aborted, while the bucket has lifecycle rules.",
      "number",
    ),
  ]);
}

/** A bucket with optional CORS and lifecycle rules, guarded or not. */
export function r2BucketModule(
  settings: TerraformSettings,
  dir: string,
  preventDestroy: boolean,
): TreeFiles {
  return new Map([
    [`${dir}/versions.tf`, moduleVersionsFile(settings, [CLOUDFLARE_PROVIDER])],
    [`${dir}/variables.tf`, variables()],
    [
      `${dir}/main.tf`,
      hclFile([
        bucketResource(preventDestroy),
        ruleResource(
          "cloudflare_r2_bucket_cors",
          R2_RULE_INPUTS.cors,
          CORS_RULES,
        ),
        ruleResource(
          "cloudflare_r2_bucket_lifecycle",
          R2_RULE_INPUTS.lifecycle,
          LIFECYCLE_RULES,
        ),
      ]),
    ],
    [
      `${dir}/outputs.tf`,
      hclFile([output("name", "cloudflare_r2_bucket.this.name")]),
    ],
  ]);
}

function usesBucketModule(
  settings: TerraformSettings,
  environment: string,
  parts: ReadonlySet<string>,
): boolean {
  if ([...parts].some((part) => bucketOfPart(part) !== undefined)) return true;
  return (
    parts.has(CLOUDFLARE_PART.r2) && storageHasRules(settings, environment)
  );
}

/** The bucket module each environment that renders an `r2/<bucket>` part sources, guarded or not. */
export function bucketModules(
  settings: TerraformSettings,
  rendered: RenderedParts,
): TreeFiles {
  const files: TreeFiles = new Map();
  for (const [environment, parts] of rendered) {
    if (!usesBucketModule(settings, environment, parts)) continue;
    const dir = bucketModuleDir(settings, environment);
    const guarded = valueIn(settings.preventDestroy, environment);
    for (const [path, content] of r2BucketModule(settings, dir, guarded)) {
      files.set(path, content);
    }
  }
  return files;
}
