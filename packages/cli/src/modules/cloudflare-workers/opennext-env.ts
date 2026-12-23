/**
 * Every name OpenNext reads off CloudflareEnv, bindings and string vars
 * alike (@opennextjs/cloudflare 1.20.6 dist/api/cloudflare-context.d.ts, and
 * the incremental cache prefixes in dist/api/overrides/incremental-cache);
 * a service binding under one would shadow it.
 */
export const OPENNEXT_ENV_NAMES = [
  "ASSETS",
  "IMAGES",
  "NEXTJS_ENV",
  "WORKER_SELF_REFERENCE",
  "NEXT_INC_CACHE_KV",
  "NEXT_INC_CACHE_KV_PREFIX",
  "NEXT_INC_CACHE_R2_BUCKET",
  "NEXT_INC_CACHE_R2_PREFIX",
  "NEXT_TAG_CACHE_D1",
  "NEXT_TAG_CACHE_KV",
  "NEXT_TAG_CACHE_DO_SHARDED",
  "NEXT_TAG_CACHE_DO_SHARDED_DLQ",
  "NEXT_CACHE_DO_QUEUE",
  "NEXT_CACHE_DO_QUEUE_MAX_REVALIDATION",
  "NEXT_CACHE_DO_QUEUE_REVALIDATION_TIMEOUT_MS",
  "NEXT_CACHE_DO_QUEUE_RETRY_INTERVAL_MS",
  "NEXT_CACHE_DO_QUEUE_MAX_RETRIES",
  "NEXT_CACHE_DO_QUEUE_DISABLE_SQLITE",
  "NEXT_CACHE_DO_PURGE",
  "NEXT_CACHE_DO_PURGE_BUFFER_TIME_IN_SECONDS",
  "CACHE_PURGE_ZONE_ID",
  "CACHE_PURGE_API_TOKEN",
  "CF_WORKER_NAME",
  "CF_PREVIEW_DOMAIN",
  "CF_WORKERS_SCRIPTS_API_TOKEN",
  "CF_ACCOUNT_ID",
  "R2_ACCESS_KEY_ID",
  "R2_SECRET_ACCESS_KEY",
] as const;
