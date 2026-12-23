/** Every `WritableObjectStore` adapter this package ships. */
export const STORAGE_ADAPTERS = [
  "s3-compatible",
  "r2-binding",
  "local-directory",
] as const;
export type StorageAdapter = (typeof STORAGE_ADAPTERS)[number];

export interface ByteRange {
  start: number;
  /** Exclusive, as in `Blob.slice`; unset reads to the end. */
  end?: number;
}

export interface StoredObject {
  stream: ReadableStream<Uint8Array>;
  contentType: string;
}

export interface ObjectStore {
  /** Ties the port back to `STORAGE_ADAPTERS`: an adapter not listed there fails `tsc`. */
  readonly kind: StorageAdapter;
  /** Returns null when the key does not exist - a plain not-found is an outcome, not an error. */
  fetch(key: string, range?: ByteRange): Promise<StoredObject | null>;
  remove(key: string): Promise<void>;
  /** Returns null when the adapter cannot produce a presigned URL at all; the caller then streams bytes through `fetch` instead. */
  presignGet(key: string, expiresInSeconds: number): Promise<string | null>;
}

export interface WritableObjectStore extends ObjectStore {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
}
