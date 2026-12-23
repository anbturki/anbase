import type {
  ByteRange,
  StoredObject,
  WritableObjectStore,
} from "../object-store-port";

export interface S3CompatibleConfig {
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  endpoint: string;
  region?: string;
  sessionToken?: string;
}

const DEFAULT_CONTENT_TYPE = "application/octet-stream";

export function s3CompatibleStore(
  config: S3CompatibleConfig,
): WritableObjectStore {
  const client = new Bun.S3Client({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    bucket: config.bucket,
    endpoint: config.endpoint,
    region: config.region,
    sessionToken: config.sessionToken,
  });

  async function fetch(
    key: string,
    range?: ByteRange,
  ): Promise<StoredObject | null> {
    const file = client.file(key);
    if (!(await file.exists())) {
      return null;
    }

    const contentType = file.type || DEFAULT_CONTENT_TYPE;
    // `Blob.slice` resets `type` to "" unless it is passed through explicitly.
    const target = range
      ? file.slice(range.start, range.end, contentType)
      : file;
    return { stream: target.stream(), contentType };
  }

  async function remove(key: string): Promise<void> {
    await client.file(key).delete();
  }

  async function presignGet(
    key: string,
    expiresInSeconds: number,
  ): Promise<string | null> {
    return client.file(key).presign({
      method: "GET",
      expiresIn: expiresInSeconds,
    });
  }

  async function put(
    key: string,
    bytes: Uint8Array,
    contentType: string,
  ): Promise<void> {
    await client.file(key, { type: contentType }).write(bytes);
  }

  return { kind: "s3-compatible", fetch, remove, presignGet, put };
}
