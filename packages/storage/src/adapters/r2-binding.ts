import type { DirectUploadStore } from "../direct-upload-port";
import type {
  ByteRange,
  StoredObject,
  WritableObjectStore,
} from "../object-store-port";

// Structural slices of Cloudflare's R2Bucket - a real binding satisfies them,
// so this package never imports @cloudflare/workers-types.
export interface R2RangeLike {
  offset: number;
  length?: number;
}

export interface R2ObjectBodyLike {
  body: ReadableStream<Uint8Array>;
  httpMetadata?: { contentType?: string };
}

export interface R2BucketLike {
  get(
    key: string,
    options?: { range?: R2RangeLike },
  ): Promise<R2ObjectBodyLike | null>;
  put(
    key: string,
    value: Uint8Array,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>;
  delete(key: string): Promise<void>;
}

const DEFAULT_CONTENT_TYPE = "application/octet-stream";

export interface R2BindingStoreOptions {
  /** Presigns GETs the binding cannot, e.g. `s3SignedUploads` with an R2 API token for the same bucket. */
  signer?: Pick<DirectUploadStore, "presignGet">;
}

function toR2Range(range: ByteRange): R2RangeLike {
  if (range.end === undefined) return { offset: range.start };
  return { offset: range.start, length: range.end - range.start };
}

/**
 * An object store on a Cloudflare Workers R2 binding. The binding
 * authenticates itself, so no S3 keys are needed - and for the same reason it
 * cannot presign: without a `signer`, `presignGet` returns null and callers
 * stream through `fetch`.
 */
export function r2BindingStore(
  bucket: R2BucketLike,
  options: R2BindingStoreOptions = {},
): WritableObjectStore {
  async function fetch(
    key: string,
    range?: ByteRange,
  ): Promise<StoredObject | null> {
    const options = range ? { range: toR2Range(range) } : undefined;
    const object = await bucket.get(key, options);
    if (!object) return null;
    return {
      stream: object.body,
      contentType: object.httpMetadata?.contentType || DEFAULT_CONTENT_TYPE,
    };
  }

  async function put(
    key: string,
    bytes: Uint8Array,
    contentType: string,
  ): Promise<void> {
    await bucket.put(key, bytes, { httpMetadata: { contentType } });
  }

  async function remove(key: string): Promise<void> {
    await bucket.delete(key);
  }

  async function presignGet(
    key: string,
    expiresInSeconds: number,
  ): Promise<string | null> {
    if (options.signer === undefined) return null;
    return options.signer.presignGet(key, expiresInSeconds);
  }

  return { kind: "r2-binding", fetch, put, remove, presignGet };
}
