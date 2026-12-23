/** A request a browser (or any client) sends straight to the bucket, bypassing the server. */
export interface PresignedUpload {
  url: string;
  /** Headers the request must carry exactly, or the bucket answers 403 SignatureDoesNotMatch. */
  headers: Record<string, string>;
}

/** Headers signed into a request, which must then carry exactly these values. */
export interface SignedHeaderOptions {
  /** Shorthand for a Content-Type header. Without it any type is accepted. */
  contentType?: string;
  /** More headers to sign: content-disposition, cache-control, x-amz-meta-*, a checksum. */
  headers?: Readonly<Record<string, string>>;
}

export interface PresignPutOptions extends SignedHeaderOptions {
  /** Signed as Content-Length, from 0 to `SINGLE_PUT_LIMITS.maxBytes`. */
  contentLength?: number;
}

export interface PresignUploadPartOptions {
  /** Signed as Content-Length, from 1 to `MULTIPART_LIMITS.maxPartBytes`. */
  contentLength?: number;
}

/** The finished object's headers, sent when the upload is created. */
export type CreateMultipartUploadOptions = SignedHeaderOptions;

export interface UploadedPart {
  partNumber: number;
  /** The ETag the bucket answered the part's PUT with, quotes included. */
  etag: string;
}

/**
 * Uploads that never pass through the server: presigned single PUTs, and
 * multipart uploads whose parts the client PUTs to presigned URLs while the
 * server only creates, completes or aborts them.
 */
export interface DirectUploadStore {
  presignGet(key: string, expiresInSeconds: number): Promise<string>;
  presignPut(
    key: string,
    expiresInSeconds: number,
    options?: PresignPutOptions,
  ): Promise<PresignedUpload>;
  /** Returns the upload id every later call names. */
  createMultipartUpload(
    key: string,
    options?: CreateMultipartUploadOptions,
  ): Promise<string>;
  presignUploadPart(
    key: string,
    uploadId: string,
    partNumber: number,
    expiresInSeconds: number,
    options?: PresignUploadPartOptions,
  ): Promise<string>;
  completeMultipartUpload(
    key: string,
    uploadId: string,
    parts: readonly UploadedPart[],
  ): Promise<void>;
  abortMultipartUpload(key: string, uploadId: string): Promise<void>;
}

/**
 * Limits the S3 API sets (docs.aws.amazon.com/AmazonS3/latest/userguide/qfacts.html)
 * and R2 shares (developers.cloudflare.com/r2/objects/multipart-objects/):
 * every part but the last is at least `minPartBytes` and all of them the same size.
 */
export const MULTIPART_LIMITS = {
  minPartBytes: 5 * 1024 * 1024,
  maxPartBytes: 5 * 1024 * 1024 * 1024,
  maxParts: 10_000,
} as const;

/**
 * A single PUT's size: R2 caps it at 5 GiB less 5 MiB
 * (developers.cloudflare.com/r2/platform/limits/), under S3's 5 GiB.
 */
export const SINGLE_PUT_LIMITS = {
  maxBytes: 5 * 1024 * 1024 * 1024 - 5 * 1024 * 1024,
} as const;

/** A SigV4 presigned URL lives from 1 second to 7 days. */
export const PRESIGN_EXPIRY_LIMITS = {
  minSeconds: 1,
  maxSeconds: 604_800,
} as const;
