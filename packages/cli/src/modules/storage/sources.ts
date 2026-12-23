import type { EnvVar } from "@anbase/scaffold";
import { type TaskEnvVar, TURBO_TASK } from "../turborepo/contributions";

/** Cloudflare R2's region; any S3 client needs one. */
const S3_REGION_DEFAULT = "auto";

interface S3Setting {
  readonly key: string;
  /** The `s3CompatibleStore` config field it fills. */
  readonly field: string;
  readonly description: string;
  /** Unset: required, with no value in .env.example. */
  readonly fallback?: string;
  readonly credential: boolean;
}

const S3_SETTINGS: readonly S3Setting[] = [
  {
    key: "S3_BUCKET",
    field: "bucket",
    description: "Bucket name, which must already exist at the provider",
    credential: false,
  },
  {
    key: "S3_ENDPOINT",
    field: "endpoint",
    description:
      "Provider endpoint, e.g. https://<account>.r2.cloudflarestorage.com or https://s3.us-east-1.amazonaws.com",
    credential: false,
  },
  {
    key: "S3_REGION",
    field: "region",
    description: `Bucket region; Cloudflare R2 uses ${S3_REGION_DEFAULT}`,
    fallback: S3_REGION_DEFAULT,
    credential: false,
  },
  {
    key: "S3_ACCESS_KEY_ID",
    field: "accessKeyId",
    description: "Access key for the storage provider",
    credential: true,
  },
  {
    key: "S3_SECRET_ACCESS_KEY",
    field: "secretAccessKey",
    description: "Secret key for the storage provider",
    credential: true,
  },
];

export const STORAGE_KEYS: readonly string[] = S3_SETTINGS.map(
  ({ key }) => key,
);

// Every setting without a fallback: the store cannot be built without it.
export const STORAGE_TASK_ENV: readonly TaskEnvVar[] = S3_SETTINGS.filter(
  ({ fallback }) => fallback === undefined,
).map(({ key, credential }) => ({
  name: key,
  tasks: [TURBO_TASK.test],
  credential,
}));

function envVar({ description, fallback }: S3Setting): EnvVar {
  if (fallback === undefined) return { description, required: true, value: "" };
  return { description, value: fallback };
}

export const STORAGE_ENV: Record<string, EnvVar> = Object.fromEntries(
  S3_SETTINGS.map((setting) => [setting.key, envVar(setting)]),
);

function schemaLine({ key, fallback }: S3Setting): string {
  if (fallback === undefined) return `${key}: z.string(),`;
  return `${key}: z.string().default("${fallback}"),`;
}

function s3Schema(indent: string): string {
  const lines = S3_SETTINGS.map((setting) => `${indent}${schemaLine(setting)}`);
  return lines.join("\n");
}

function s3StoreConfig(indent: string): string {
  const lines = S3_SETTINGS.map(
    ({ key, field }) => `${indent}${field}: env.${key},`,
  );
  return lines.join("\n");
}

export const ASSERT_STORAGE_CONFIGURED = "assertStorageConfigured";

export const RUN_WITH_BUCKET = "runWithBucket";

export interface StorageClientOptions {
  /** Also export `uploads()`: presigned PUTs and multipart uploads signed with the S3 keys. */
  readonly directUploads: boolean;
}

const DEFAULT_CLIENT_OPTIONS: StorageClientOptions = { directUploads: false };

// Shared by both clients: the S3 settings are read only when the store is
// first used, or when the project calls the assert at startup.
const S3_FACTORY = `function s3Env() {
  return loadEnv(
    z.object({
${s3Schema("      ")}
    }),
  );
}

function s3Store(): WritableObjectStore {
  const env = s3Env();
  return s3CompatibleStore({
${s3StoreConfig("    ")}
  });
}`;

const S3_UPLOADS_FACTORY = `

function s3Uploads(): DirectUploadStore {
  const env = s3Env();
  return s3SignedUploads({
${s3StoreConfig("    ")}
  });
}`;

const UPLOADS_ACCESSOR = `

let signer: DirectUploadStore | undefined;

/** Presigned PUTs and multipart uploads straight to the bucket, so large files never pass through the backend. */
export function uploads(): DirectUploadStore {
  signer ??= s3Uploads();
  return signer;
}`;

const ASSERT_CONFIGURED = `/** Throws when an S3 setting is missing; call it at startup to fail there rather than on first use. */
export function ${ASSERT_STORAGE_CONFIGURED}(): void {
  s3Env();
}`;

interface StorageImport {
  readonly name: string;
  readonly directUploadsOnly?: boolean;
}

const UPLOADS_TYPE: StorageImport = {
  name: "type DirectUploadStore",
  directUploadsOnly: true,
};
const UPLOADS_FACTORY: StorageImport = {
  name: "s3SignedUploads",
  directUploadsOnly: true,
};

// In the order biome's organizeImports keeps them.
const BUN_IMPORTS: readonly StorageImport[] = [
  { name: "createLazyStore" },
  UPLOADS_TYPE,
  { name: "s3CompatibleStore" },
  UPLOADS_FACTORY,
  { name: "type WritableObjectStore" },
];

const WORKER_IMPORTS: readonly StorageImport[] = [
  { name: "createRequestScopedStore" },
  UPLOADS_TYPE,
  { name: "type R2BucketLike" },
  { name: "r2BindingStore" },
  { name: "s3CompatibleStore" },
  UPLOADS_FACTORY,
  { name: "type WritableObjectStore" },
];

function storageImports(
  imports: readonly StorageImport[],
  options: StorageClientOptions,
): string {
  const names = imports
    .filter(
      ({ directUploadsOnly }) => options.directUploads || !directUploadsOnly,
    )
    .map(({ name }) => `  ${name},\n`);
  return `import {\n${names.join("")}} from "@anbase/storage";`;
}

function uploadsSources(options: StorageClientOptions) {
  if (!options.directUploads) return { factory: "", accessor: "" };
  return { factory: S3_UPLOADS_FACTORY, accessor: UPLOADS_ACCESSOR };
}

export function storageClient(
  options: StorageClientOptions = DEFAULT_CLIENT_OPTIONS,
): string {
  const uploadsSource = uploadsSources(options);
  return `import { loadEnv } from "@anbase/env";
${storageImports(BUN_IMPORTS, options)}
import { z } from "zod";

${S3_FACTORY}${uploadsSource.factory}

// Built on first use, so a process that never touches storage needs no S3 settings.
export const storage = createLazyStore(s3Store);${uploadsSource.accessor}

${ASSERT_CONFIGURED}
`;
}

const BUCKET_SIGNER = `

// The R2 binding cannot presign, so the S3 keys sign its GET URLs.
const bucketSigner = {
  async presignGet(key: string, expiresInSeconds: number) {
    return uploads().presignGet(key, expiresInSeconds);
  },
};`;

function bucketStore(options: StorageClientOptions): string {
  if (!options.directUploads) return "r2BindingStore(bucket)";
  return "r2BindingStore(bucket, { signer: bucketSigner })";
}

export function workerStorageClient(
  options: StorageClientOptions = DEFAULT_CLIENT_OPTIONS,
): string {
  const uploadsSource = uploadsSources(options);
  const signer = options.directUploads ? BUCKET_SIGNER : "";
  return `import { loadEnv } from "@anbase/env";
${storageImports(WORKER_IMPORTS, options)}
import { z } from "zod";

${S3_FACTORY}${uploadsSource.factory}

// A Worker request uses its own R2 binding; outside one (the Bun entry) the
// S3 store is built on first use, once for the process.
const scoped = createRequestScopedStore({ fallback: s3Store });

export const storage = scoped.store;${uploadsSource.accessor}${signer}

${ASSERT_CONFIGURED}

/** Runs \`fn\` against a Worker request's R2 bucket; without one, against S3. */
export function ${RUN_WITH_BUCKET}<T>(fn: () => T, bucket: R2BucketLike | undefined): T {
  if (bucket === undefined) return fn();
  return scoped.runWithStore(${bucketStore(options)}, fn);
}
`;
}

export const STORAGE_CLIENT = storageClient();

export const WORKER_STORAGE_CLIENT = workerStorageClient();

/** Every client a current storage module generates, so either reads as generated. */
export const CURRENT_CLIENTS: readonly string[] = [false, true].flatMap(
  (directUploads) => [
    storageClient({ directUploads }),
    workerStorageClient({ directUploads }),
  ],
);
