import { DIRECT_UPLOAD_CORS_DEFAULTS } from "@anbase/storage/cors";
import { bucketKey, type R2BucketSettings } from "./bucket-answers";
import { TERRAFORM_MODULE_ID } from "./constants";
import type { EnvironmentPlan } from "./plan";

const [UPLOAD_METHOD = "PUT"] = DIRECT_UPLOAD_CORS_DEFAULTS.methods;
const [PART_ETAG = "ETag"] = DIRECT_UPLOAD_CORS_DEFAULTS.exposeHeaders;
const [SIGNED_TYPE = "content-type"] = DIRECT_UPLOAD_CORS_DEFAULTS.headers;
const ORIGIN_PLACEHOLDER = "<web origin>";

function allowsUpload(settings: R2BucketSettings, key: string): boolean {
  const rules = settings.cors.get(key) ?? [];
  return rules.some((rule) => rule.methods.includes(UPLOAD_METHOD));
}

function listsHeader(headers: readonly string[], wanted: string): boolean {
  const lower = wanted.toLowerCase();
  return headers.some((header) => header.toLowerCase() === lower);
}

function exposesEtag(settings: R2BucketSettings, key: string): boolean {
  return listsHeader(settings.corsExposeHeaders.get(key) ?? [], PART_ETAG);
}

// A Content-Type outside the CORS safelist makes the browser send a
// preflight, which the bucket refuses unless its rule allows the header.
function allowsContentType(settings: R2BucketSettings, key: string): boolean {
  return listsHeader(settings.corsHeaders.get(key) ?? [], SIGNED_TYPE);
}

/**
 * With storage.directUploads, browsers PUT straight to the bucket a root
 * creates for storage, which needs a CORS rule allowing PUT and exposing
 * ETag; the terraform r2Cors answers own that rule, so name what is missing.
 */
export function directUploadCorsWarnings(
  settings: R2BucketSettings,
  environments: readonly EnvironmentPlan[],
): string[] {
  const warnings: string[] = [];
  for (const { environment, objectStore } of environments) {
    if (objectStore === undefined) continue;
    const key = bucketKey(environment, objectStore.name);
    const where = `${objectStore.name} in ${environment}`;
    if (!allowsUpload(settings, key)) {
      warnings.push(
        `${TERRAFORM_MODULE_ID}: storage.directUploads is on, but ${where} has no CORS rule allowing ${UPLOAD_METHOD}, so browser uploads fail; add --answer ${TERRAFORM_MODULE_ID}.r2Cors=${key}:${UPLOAD_METHOD}:${ORIGIN_PLACEHOLDER} (after the entries it already has).`,
      );
    }
    if (!exposesEtag(settings, key)) {
      warnings.push(
        `${TERRAFORM_MODULE_ID}: storage.directUploads is on, but ${where} exposes no ${PART_ETAG}, which a browser multipart upload reads to complete; add --answer ${TERRAFORM_MODULE_ID}.r2CorsExposeHeaders=${key}:${PART_ETAG}.`,
      );
    }
    if (!allowsContentType(settings, key)) {
      warnings.push(
        `${TERRAFORM_MODULE_ID}: storage.directUploads is on, but ${where} allows no ${SIGNED_TYPE} request header, so a browser upload of a type like video/mp4 fails its preflight; add --answer ${TERRAFORM_MODULE_ID}.r2CorsHeaders=${key}:${SIGNED_TYPE}.`,
      );
    }
  }
  return warnings;
}
