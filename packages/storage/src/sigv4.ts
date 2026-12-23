// AWS Signature Version 4 for the S3 API, on Web Crypto only, so it runs on
// Workers, Bun and Node alike. Spec:
// docs.aws.amazon.com/IAM/latest/UserGuide/reference_sigv-create-signed-request.html
// and, for presigned URLs, docs.aws.amazon.com/AmazonS3/latest/API/sigv4-query-string-auth.html
//
// Written here because no library passed (checked 2026-10): aws4fetch has had
// no release or commit within a year; @smithy/signature-v4 5.7.4 resolves
// @smithy/core/serde to its Node entry under wrangler, which imports
// node:crypto, node:fs and node:stream, so it breaks on Workers without
// nodejs_compat, and adds 1.8 MB; @aws-crypto/sha256-js and sha256-browser
// have had no release since 2023-10-16. The tests pin it to AWS's published
// examples and to Bun's own S3Client.presign.

const ALGORITHM = "AWS4-HMAC-SHA256";
const SERVICE = "s3";
const SCOPE_TERMINATOR = "aws4_request";
const SECRET_PREFIX = "AWS4";
const UNSIGNED_PAYLOAD = "UNSIGNED-PAYLOAD";

const AMZ = {
  algorithm: "X-Amz-Algorithm",
  credential: "X-Amz-Credential",
  date: "X-Amz-Date",
  expires: "X-Amz-Expires",
  signedHeaders: "X-Amz-SignedHeaders",
  securityToken: "X-Amz-Security-Token",
  signature: "X-Amz-Signature",
} as const;

const HEADER = {
  authorization: "authorization",
  contentSha256: "x-amz-content-sha256",
  date: "x-amz-date",
  host: "host",
  securityToken: "x-amz-security-token",
} as const;

const encoder = new TextEncoder();

export interface SigningCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  region: string;
}

/** One request to sign: `path` is already encoded; `headers` names are lowercase. */
export interface SigningTarget {
  method: string;
  origin: string;
  path: string;
  query: readonly (readonly [string, string])[];
  headers: Readonly<Record<string, string>>;
  now: Date;
}

/** RFC 3986 unreserved characters stay, everything else is percent-encoded. */
export function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/** S3 encodes an object key once, segment by segment, keeping its slashes. */
export function encodeKeyPath(key: string): string {
  return key.split("/").map(encodeRfc3986).join("/");
}

function compareCodeUnits(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function canonicalQuery(query: SigningTarget["query"]): string {
  const encoded = query.map(([name, value]) => [
    encodeRfc3986(name),
    encodeRfc3986(value),
  ]);
  encoded.sort(
    ([nameA = "", valueA = ""], [nameB = "", valueB = ""]) =>
      compareCodeUnits(nameA, nameB) || compareCodeUnits(valueA, valueB),
  );
  return encoded.map(([name, value]) => `${name}=${value}`).join("&");
}

function timestamps(now: Date): { date: string; dateTime: string } {
  const dateTime = now.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  return { date: dateTime.slice(0, 8), dateTime };
}

function hex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

async function hmac(key: BufferSource, data: string): Promise<ArrayBuffer> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    key,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(data));
}

async function sha256Hex(data: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", encoder.encode(data)));
}

function scopeOf(credentials: SigningCredentials, date: string): string {
  return [date, credentials.region, SERVICE, SCOPE_TERMINATOR].join("/");
}

// SigV4 trims and collapses spaces only: JavaScript's trim() and \s also take
// U+00A0 and U+FEFF, which S3 keeps, so the signatures would differ.
function canonicalValue(value: string): string {
  return value.replace(/^[ \t]+|[ \t]+$/g, "").replace(/[ \t]+/g, " ");
}

function canonicalHeaders(headers: SigningTarget["headers"]): {
  lines: string;
  signed: string;
} {
  const names = Object.keys(headers).sort(compareCodeUnits);
  const lines = names
    .map((name) => `${name}:${canonicalValue(headers[name] ?? "")}\n`)
    .join("");
  return { lines, signed: names.join(";") };
}

async function signature(
  credentials: SigningCredentials,
  target: SigningTarget,
  query: SigningTarget["query"],
  payloadHash: string,
): Promise<{ value: string; signedHeaders: string }> {
  const { date, dateTime } = timestamps(target.now);
  const headers = canonicalHeaders(target.headers);
  const canonicalRequest = [
    target.method,
    target.path,
    canonicalQuery(query),
    headers.lines,
    headers.signed,
    payloadHash,
  ].join("\n");
  const stringToSign = [
    ALGORITHM,
    dateTime,
    scopeOf(credentials, date),
    await sha256Hex(canonicalRequest),
  ].join("\n");
  const dateKey = await hmac(
    encoder.encode(`${SECRET_PREFIX}${credentials.secretAccessKey}`),
    date,
  );
  const regionKey = await hmac(dateKey, credentials.region);
  const serviceKey = await hmac(regionKey, SERVICE);
  const signingKey = await hmac(serviceKey, SCOPE_TERMINATOR);
  const value = hex(await hmac(signingKey, stringToSign));
  return { value, signedHeaders: headers.signed };
}

function withHost(
  headers: SigningTarget["headers"],
  origin: string,
): SigningTarget["headers"] {
  return { ...headers, [HEADER.host]: new URL(origin).host };
}

/** A URL anyone holding it may call with `target.method` until it expires. */
export async function presignUrl(
  credentials: SigningCredentials,
  target: SigningTarget,
  expiresInSeconds: number,
): Promise<string> {
  const headers = withHost(target.headers, target.origin);
  const { date, dateTime } = timestamps(target.now);
  const signedHeaders = canonicalHeaders(headers).signed;
  const token: [string, string][] = credentials.sessionToken
    ? [[AMZ.securityToken, credentials.sessionToken]]
    : [];
  const query: (readonly [string, string])[] = [
    ...target.query,
    [AMZ.algorithm, ALGORITHM],
    [
      AMZ.credential,
      `${credentials.accessKeyId}/${scopeOf(credentials, date)}`,
    ],
    [AMZ.date, dateTime],
    [AMZ.expires, String(expiresInSeconds)],
    [AMZ.signedHeaders, signedHeaders],
    ...token,
  ];
  const signed = await signature(
    credentials,
    { ...target, headers },
    query,
    UNSIGNED_PAYLOAD,
  );
  const search = `${canonicalQuery(query)}&${AMZ.signature}=${signed.value}`;
  return `${target.origin}${target.path}?${search}`;
}

/** The headers a server-side request sends: `target.headers` plus the date, payload hash and Authorization. */
export async function signedHeaders(
  credentials: SigningCredentials,
  target: SigningTarget,
  body: string,
): Promise<Record<string, string>> {
  const payloadHash = await sha256Hex(body);
  const { date, dateTime } = timestamps(target.now);
  const token: Record<string, string> = credentials.sessionToken
    ? { [HEADER.securityToken]: credentials.sessionToken }
    : {};
  const headers = {
    ...target.headers,
    ...token,
    [HEADER.contentSha256]: payloadHash,
    [HEADER.date]: dateTime,
  };
  const signed = await signature(
    credentials,
    { ...target, headers: withHost(headers, target.origin) },
    target.query,
    payloadHash,
  );
  const credential = `${credentials.accessKeyId}/${scopeOf(credentials, date)}`;
  return {
    ...headers,
    [HEADER.authorization]: `${ALGORITHM} Credential=${credential}, SignedHeaders=${signed.signedHeaders}, Signature=${signed.value}`,
  };
}

/** The URL a signed request is sent to: its query in the canonical order it was signed in. */
export function requestUrl(target: SigningTarget): string {
  const base = `${target.origin}${target.path}`;
  if (!target.query.length) return base;
  return `${base}?${canonicalQuery(target.query)}`;
}
