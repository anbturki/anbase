// What storage 0.2.0 generated, which built the S3 store at import, frozen
// as written then. Kept so a file still as generated then is switched and
// upgraded like the current one.

export const STORAGE_CLIENT_0_2 = `import { loadEnv } from "@anbase/env";
import { s3CompatibleStore } from "@anbase/storage";
import { z } from "zod";

const env = loadEnv(
  z.object({
    S3_BUCKET: z.string(),
    S3_ENDPOINT: z.string(),
    S3_REGION: z.string().default("auto"),
    S3_ACCESS_KEY_ID: z.string(),
    S3_SECRET_ACCESS_KEY: z.string(),
  }),
);

export const storage = s3CompatibleStore({
  bucket: env.S3_BUCKET,
  endpoint: env.S3_ENDPOINT,
  region: env.S3_REGION,
  accessKeyId: env.S3_ACCESS_KEY_ID,
  secretAccessKey: env.S3_SECRET_ACCESS_KEY,
});
`;

export const WORKER_STORAGE_CLIENT_0_2 = `import { loadEnv } from "@anbase/env";
import {
  createRequestScopedStore,
  type R2BucketLike,
  r2BindingStore,
  s3CompatibleStore,
  type WritableObjectStore,
} from "@anbase/storage";
import { z } from "zod";

let s3: WritableObjectStore | undefined;

function s3Store(): WritableObjectStore {
  if (s3) return s3;
  const env = loadEnv(
    z.object({
      S3_BUCKET: z.string(),
      S3_ENDPOINT: z.string(),
      S3_REGION: z.string().default("auto"),
      S3_ACCESS_KEY_ID: z.string(),
      S3_SECRET_ACCESS_KEY: z.string(),
    }),
  );
  s3 = s3CompatibleStore({
    bucket: env.S3_BUCKET,
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
  });
  return s3;
}

// A Worker request uses its own R2 binding; outside one (the Bun entry) the
// store is one S3 client for the process.
const scoped = createRequestScopedStore({ fallback: s3Store });

export const storage = scoped.store;

// The fallback runs on Bun's own S3 client, and only Bun has the Bun global.
if (typeof Bun !== "undefined") s3Store();

/** Runs \`fn\` against a Worker request's R2 bucket; without one, against S3. */
export function runWithBucket<T>(fn: () => T, bucket: R2BucketLike | undefined): T {
  if (bucket === undefined) return fn();
  return scoped.runWithStore(r2BindingStore(bucket), fn);
}
`;

// What storage 0.3.0 generated with directUploads off (also the current
// default), frozen as written then, so a change to the current client cannot
// silently stop an unedited 0.3.0 file reading as generated.
export const STORAGE_CLIENT_0_3 = `import { loadEnv } from "@anbase/env";
import {
  createLazyStore,
  s3CompatibleStore,
  type WritableObjectStore,
} from "@anbase/storage";
import { z } from "zod";

function s3Env() {
  return loadEnv(
    z.object({
      S3_BUCKET: z.string(),
      S3_ENDPOINT: z.string(),
      S3_REGION: z.string().default("auto"),
      S3_ACCESS_KEY_ID: z.string(),
      S3_SECRET_ACCESS_KEY: z.string(),
    }),
  );
}

function s3Store(): WritableObjectStore {
  const env = s3Env();
  return s3CompatibleStore({
    bucket: env.S3_BUCKET,
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
  });
}

// Built on first use, so a process that never touches storage needs no S3 settings.
export const storage = createLazyStore(s3Store);

/** Throws when an S3 setting is missing; call it at startup to fail there rather than on first use. */
export function assertStorageConfigured(): void {
  s3Env();
}
`;

export const WORKER_STORAGE_CLIENT_0_3 = `import { loadEnv } from "@anbase/env";
import {
  createRequestScopedStore,
  type R2BucketLike,
  r2BindingStore,
  s3CompatibleStore,
  type WritableObjectStore,
} from "@anbase/storage";
import { z } from "zod";

function s3Env() {
  return loadEnv(
    z.object({
      S3_BUCKET: z.string(),
      S3_ENDPOINT: z.string(),
      S3_REGION: z.string().default("auto"),
      S3_ACCESS_KEY_ID: z.string(),
      S3_SECRET_ACCESS_KEY: z.string(),
    }),
  );
}

function s3Store(): WritableObjectStore {
  const env = s3Env();
  return s3CompatibleStore({
    bucket: env.S3_BUCKET,
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
  });
}

// A Worker request uses its own R2 binding; outside one (the Bun entry) the
// S3 store is built on first use, once for the process.
const scoped = createRequestScopedStore({ fallback: s3Store });

export const storage = scoped.store;

/** Throws when an S3 setting is missing; call it at startup to fail there rather than on first use. */
export function assertStorageConfigured(): void {
  s3Env();
}

/** Runs \`fn\` against a Worker request's R2 bucket; without one, against S3. */
export function runWithBucket<T>(fn: () => T, bucket: R2BucketLike | undefined): T {
  if (bucket === undefined) return fn();
  return scoped.runWithStore(r2BindingStore(bucket), fn);
}
`;
