import {
  type AfterHook,
  type BeforeHook,
  defineExtensionPoints,
  type ErrorHook,
  type ExtensionPlugin,
  type Extensions,
  type HooksOf,
  hookPoints,
  type Override,
  type OverridesOf,
  overridePoints,
} from "@anbase/extend";
import type { ByteRange, StoredObject } from "./object-store-port";

export const STORAGE_OPERATIONS = [
  "fetch",
  "put",
  "remove",
  "presignGet",
] as const;
export type StorageOperation = (typeof STORAGE_OPERATIONS)[number];
export const STORAGE_OPERATION = {
  fetch: "fetch",
  put: "put",
  remove: "remove",
  presignGet: "presignGet",
} as const satisfies Record<StorageOperation, StorageOperation>;

/** A `fetch(key, range)` call. */
export interface StorageFetchInput {
  readonly key: string;
  readonly range?: ByteRange;
}

/** A `put(key, bytes, contentType)` call. */
export interface StoragePutInput {
  readonly key: string;
  readonly bytes: Uint8Array;
  readonly contentType: string;
}

/** A `remove(key)` call. */
export interface StorageRemoveInput {
  readonly key: string;
}

/** A `presignGet(key, expiresInSeconds)` call. */
export interface StoragePresignGetInput {
  readonly key: string;
  readonly expiresInSeconds: number;
}

/** Hooks see the call and its outcome only: no bucket credentials reach them. */
export type StorageHookContext = Readonly<Record<never, never>>;

export interface StorageHookSignatures {
  beforeFetch: BeforeHook<StorageFetchInput, StorageHookContext>;
  afterFetch: AfterHook<
    StorageFetchInput,
    StoredObject | null,
    StorageHookContext
  >;
  beforePut: BeforeHook<StoragePutInput, StorageHookContext>;
  afterPut: AfterHook<StoragePutInput, void, StorageHookContext>;
  beforeRemove: BeforeHook<StorageRemoveInput, StorageHookContext>;
  afterRemove: AfterHook<StorageRemoveInput, void, StorageHookContext>;
  beforePresignGet: BeforeHook<StoragePresignGetInput, StorageHookContext>;
  afterPresignGet: AfterHook<
    StoragePresignGetInput,
    string | null,
    StorageHookContext
  >;
  onError: ErrorHook<StorageOperation, StorageHookContext>;
}

export interface StorageOverrideSignatures {
  fetch: Override<StorageFetchInput, StoredObject | null>;
  put: Override<StoragePutInput, void>;
  remove: Override<StorageRemoveInput, void>;
  presignGet: Override<StoragePresignGetInput, string | null>;
}

export const STORAGE_HOOK_POINTS = hookPoints<StorageHookSignatures>()([
  "beforeFetch",
  "afterFetch",
  "beforePut",
  "afterPut",
  "beforeRemove",
  "afterRemove",
  "beforePresignGet",
  "afterPresignGet",
  "onError",
]);
export type StorageHookPoint = (typeof STORAGE_HOOK_POINTS)[number];

export const STORAGE_OVERRIDE_POINTS =
  overridePoints<StorageOverrideSignatures>()([
    "fetch",
    "put",
    "remove",
    "presignGet",
  ]);
export type StorageOverridePoint = (typeof STORAGE_OVERRIDE_POINTS)[number];

export type StorageHooks = HooksOf<StorageHookSignatures>;
export type StorageOverrides = OverridesOf<StorageOverrideSignatures>;
export type StoragePlugin = ExtensionPlugin<StorageHooks, StorageOverrides>;
export type StorageExtensions = Extensions<StorageHooks, StorageOverrides>;

export const STORAGE_EXTENSION_POINTS = defineExtensionPoints({
  package: "@anbase/storage",
  options: {
    defaults: ["S3_SIGNED_UPLOADS_DEFAULTS", "DIRECT_UPLOAD_CORS_DEFAULTS"],
  },
  adapters: {
    ports: [
      { port: "WritableObjectStore", registry: "STORAGE_ADAPTERS" },
      { port: "DirectUploadStore", factory: "s3SignedUploads" },
    ],
  },
  hooks: {
    operations: STORAGE_OPERATIONS,
    points: STORAGE_HOOK_POINTS,
    entry: "extendObjectStore",
  },
  overrides: { points: STORAGE_OVERRIDE_POINTS, entry: "extendObjectStore" },
  plugins: { entry: "extendObjectStore" },
});
