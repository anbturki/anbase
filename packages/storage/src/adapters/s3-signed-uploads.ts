import {
  type DirectUploadStore,
  MULTIPART_LIMITS,
  PRESIGN_EXPIRY_LIMITS,
  SINGLE_PUT_LIMITS,
  type UploadedPart,
} from "../direct-upload-port";
import {
  S3_OPERATIONS,
  type S3Operation,
  S3RequestError,
} from "../s3-request-error";
import { escapeXml, xmlText } from "../s3-xml";
import {
  encodeKeyPath,
  encodeRfc3986,
  presignUrl,
  requestUrl,
  type SigningTarget,
  signedHeaders,
} from "../sigv4";
import { type LengthLimit, uploadHeaders } from "../upload-headers";

/** How the bucket appears in a URL: in the path (R2, MinIO) or in the host name (AWS's default). */
export const S3_ADDRESSING = {
  path: "path",
  virtualHost: "virtual-host",
} as const;
export type S3Addressing = (typeof S3_ADDRESSING)[keyof typeof S3_ADDRESSING];

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface S3SignedUploadsConfig {
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  /** The S3 API origin, e.g. https://<account>.r2.cloudflarestorage.com; presigned URLs never work on an R2 custom domain. */
  endpoint: string;
  region?: string;
  sessionToken?: string;
  addressing?: S3Addressing;
  /** For the server-side multipart calls; tests and proxies swap it. */
  fetch?: FetchLike;
  /** The signing clock. */
  now?: () => Date;
}

export const S3_SIGNED_UPLOADS_DEFAULTS = {
  region: "auto",
  addressing: S3_ADDRESSING.path,
} as const satisfies Pick<S3SignedUploadsConfig, "region" | "addressing">;

const QUERY = {
  uploads: "uploads",
  uploadId: "uploadId",
  partNumber: "partNumber",
} as const;

const METHOD = {
  get: "GET",
  put: "PUT",
  post: "POST",
  delete: "DELETE",
} as const;

const XML_ELEMENT = { code: "Code", uploadId: "UploadId" } as const;

const PUT_LENGTH: LengthLimit = {
  label: "contentLength",
  min: 0,
  max: SINGLE_PUT_LIMITS.maxBytes,
};
const PART_LENGTH: LengthLimit = {
  label: "contentLength",
  min: 1,
  max: MULTIPART_LIMITS.maxPartBytes,
};
// A multipart create carries no body, so it has no length to sign.
const NO_LENGTH: LengthLimit = { label: "contentLength", min: 0, max: 0 };

const ENDPOINT_PROTOCOLS = ["https:", "http:"];
const FIRST_PART = 1;

interface S3Answer {
  readonly text: string;
  readonly status: number;
}

interface S3Requests {
  target(
    method: string,
    key: string,
    query: SigningTarget["query"],
    headers?: Record<string, string>,
  ): SigningTarget;
  call(
    operation: S3Operation,
    signing: SigningTarget,
    body?: string,
  ): Promise<S3Answer>;
  presign(signing: SigningTarget, expiresInSeconds: number): Promise<string>;
}

function fail(message: string): never {
  throw new Error(`s3SignedUploads: ${message}`);
}

function checkEndpoint(endpoint: string): URL {
  const url = new URL(endpoint);
  const bare = url.pathname === "/" && url.search === "" && url.hash === "";
  const allowed = ENDPOINT_PROTOCOLS.includes(url.protocol);
  if (!allowed || !bare || url.username !== "" || url.password !== "") {
    fail(
      `endpoint must be an http(s) origin with no path, query or credentials, such as https://<account>.r2.cloudflarestorage.com, not ${url.origin}${url.pathname}.`,
    );
  }
  return url;
}

function checkWhole(label: string, value: number, min: number, max: number) {
  if (!Number.isInteger(value) || value < min || value > max) {
    fail(
      `${label} must be a whole number from ${min} to ${max}, not ${value}.`,
    );
  }
}

function checkPartNumber(partNumber: number): void {
  checkWhole("partNumber", partNumber, FIRST_PART, MULTIPART_LIMITS.maxParts);
}

// encodeURIComponent throws URIError on a lone surrogate.
function isWellFormed(text: string): boolean {
  try {
    encodeURIComponent(text);
    return true;
  } catch {
    return false;
  }
}

// `.` and `..` segments are resolved away by URL parsers and proxies, so the
// signed path would not be the one requested; a lone surrogate has no UTF-8.
function checkKey(key: string): void {
  if (key === "") fail("an object key cannot be empty.");
  const dotted = key.split("/").some((part) => part === "." || part === "..");
  if (dotted) fail(`object key ${key} has a . or .. segment.`);
  if (!isWellFormed(key)) {
    fail("an object key cannot hold a lone UTF-16 surrogate.");
  }
}

/** Parts in ascending order, as CompleteMultipartUpload requires, each number once. */
function orderedParts(parts: readonly UploadedPart[]): UploadedPart[] {
  if (!parts.length) fail("completing an upload needs at least one part.");
  const ordered = [...parts].sort((a, b) => a.partNumber - b.partNumber);
  ordered.forEach((part, index) => {
    checkPartNumber(part.partNumber);
    if (ordered[index - 1]?.partNumber === part.partNumber) {
      fail(`part ${part.partNumber} is listed twice.`);
    }
  });
  return ordered;
}

function completionBody(parts: readonly UploadedPart[]): string {
  const elements = orderedParts(parts).map(
    ({ partNumber, etag }) =>
      `<Part><PartNumber>${partNumber}</PartNumber><ETag>${escapeXml(etag)}</ETag></Part>`,
  );
  return `<CompleteMultipartUpload>${elements.join("")}</CompleteMultipartUpload>`;
}

function objectAddress(
  endpoint: URL,
  bucket: string,
  addressing: S3Addressing,
  key: string,
): Pick<SigningTarget, "origin" | "path"> {
  checkKey(key);
  const path = encodeKeyPath(key);
  if (addressing === S3_ADDRESSING.virtualHost) {
    const origin = `${endpoint.protocol}//${bucket}.${endpoint.host}`;
    return { origin, path: `/${path}` };
  }
  return { origin: endpoint.origin, path: `/${encodeRfc3986(bucket)}/${path}` };
}

function s3Requests(config: S3SignedUploadsConfig): S3Requests {
  const endpoint = checkEndpoint(config.endpoint);
  const addressing = config.addressing ?? S3_SIGNED_UPLOADS_DEFAULTS.addressing;
  const credentials = {
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    sessionToken: config.sessionToken,
    region: config.region ?? S3_SIGNED_UPLOADS_DEFAULTS.region,
  };
  const send: FetchLike = config.fetch ?? ((url, init) => fetch(url, init));
  const now = config.now ?? (() => new Date());

  return {
    target(method, key, query, headers = {}) {
      const address = objectAddress(endpoint, config.bucket, addressing, key);
      return { method, ...address, query, headers, now: now() };
    },
    async call(operation, signing, body = "") {
      const headers = await signedHeaders(credentials, signing, body);
      const init: RequestInit = { method: signing.method, headers };
      if (body !== "") init.body = body;
      const response = await send(requestUrl(signing), init);
      const text = await response.text();
      // CompleteMultipartUpload can answer 200 with an <Error> body.
      const refused = !response.ok || text.includes("<Error>");
      if (refused) {
        const code = xmlText(text, XML_ELEMENT.code);
        throw new S3RequestError(operation, response.status, code);
      }
      return { text, status: response.status };
    },
    async presign(signing, expiresInSeconds) {
      const { minSeconds, maxSeconds } = PRESIGN_EXPIRY_LIMITS;
      checkWhole("expiresInSeconds", expiresInSeconds, minSeconds, maxSeconds);
      return presignUrl(credentials, signing, expiresInSeconds);
    },
  };
}

function multipartMethods(
  requests: S3Requests,
): Omit<DirectUploadStore, "presignGet" | "presignPut"> {
  const { target, call, presign } = requests;
  return {
    async createMultipartUpload(key, options) {
      const headers = uploadHeaders(options ?? {}, NO_LENGTH);
      const query: SigningTarget["query"] = [[QUERY.uploads, ""]];
      const operation = S3_OPERATIONS.createMultipartUpload;
      const signing = target(METHOD.post, key, query, headers);
      const { text, status } = await call(operation, signing);
      const uploadId = xmlText(text, XML_ELEMENT.uploadId);
      if (uploadId === undefined) {
        throw new S3RequestError(operation, status, undefined);
      }
      return uploadId;
    },
    async presignUploadPart(key, uploadId, partNumber, expires, options) {
      checkPartNumber(partNumber);
      const headers = uploadHeaders(options ?? {}, PART_LENGTH);
      const query: SigningTarget["query"] = [
        [QUERY.partNumber, String(partNumber)],
        [QUERY.uploadId, uploadId],
      ];
      return presign(target(METHOD.put, key, query, headers), expires);
    },
    async completeMultipartUpload(key, uploadId, parts) {
      const body = completionBody(parts);
      const signing = target(METHOD.post, key, [[QUERY.uploadId, uploadId]]);
      await call(S3_OPERATIONS.completeMultipartUpload, signing, body);
    },
    async abortMultipartUpload(key, uploadId) {
      const signing = target(METHOD.delete, key, [[QUERY.uploadId, uploadId]]);
      await call(S3_OPERATIONS.abortMultipartUpload, signing);
    },
  };
}

/**
 * Direct uploads against any S3-compatible API (Cloudflare R2, AWS S3,
 * MinIO), signed with SigV4 on Web Crypto: no Bun, no SDK, so it runs on
 * Workers. Presigning is local; only create, complete and abort call the
 * bucket.
 */
export function s3SignedUploads(
  config: S3SignedUploadsConfig,
): DirectUploadStore {
  const requests = s3Requests(config);
  const { target, presign } = requests;
  return {
    async presignGet(key, expiresInSeconds) {
      return presign(target(METHOD.get, key, []), expiresInSeconds);
    },
    async presignPut(key, expiresInSeconds, options) {
      const headers = uploadHeaders(options ?? {}, PUT_LENGTH);
      const signing = target(METHOD.put, key, [], headers);
      return { url: await presign(signing, expiresInSeconds), headers };
    },
    ...multipartMethods(requests),
  };
}
