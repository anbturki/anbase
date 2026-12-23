/** The S3 API calls `s3SignedUploads` makes on the server's behalf. */
export const S3_OPERATIONS = {
  createMultipartUpload: "CreateMultipartUpload",
  completeMultipartUpload: "CompleteMultipartUpload",
  abortMultipartUpload: "AbortMultipartUpload",
} as const;

export type S3Operation = (typeof S3_OPERATIONS)[keyof typeof S3_OPERATIONS];

/** A call the bucket refused; `code` is the S3 error code it answered with (`NoSuchUpload`, `InvalidPart`...), when it gave one. */
export class S3RequestError extends Error {
  readonly operation: S3Operation;
  readonly status: number;
  readonly code: string | undefined;

  constructor(
    operation: S3Operation,
    status: number,
    code: string | undefined,
  ) {
    super(`S3 ${operation} failed with ${status}${code ? ` (${code})` : ""}.`);
    this.name = "S3RequestError";
    this.operation = operation;
    this.status = status;
    this.code = code;
  }
}
