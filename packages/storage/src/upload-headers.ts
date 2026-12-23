import type { SignedHeaderOptions } from "./direct-upload-port";

const CONTENT_TYPE = "content-type";
const CONTENT_LENGTH = "content-length";

// Headers the signer sets itself; signing a caller's copy would send two.
const SIGNER_HEADERS = [
  "authorization",
  "x-amz-date",
  "x-amz-content-sha256",
  "x-amz-security-token",
] as const;

// The Fetch standard's forbidden request-header names
// (fetch.spec.whatwg.org/#forbidden-request-header): a browser drops them
// silently, so a signature over one fails with 403 every time.
const FORBIDDEN_HEADERS = [
  "accept-charset",
  "accept-encoding",
  "access-control-request-headers",
  "access-control-request-method",
  "connection",
  CONTENT_LENGTH,
  "cookie",
  "cookie2",
  "date",
  "dnt",
  "expect",
  "host",
  "keep-alive",
  "origin",
  "referer",
  "set-cookie",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "via",
] as const;
const FORBIDDEN_PREFIXES = ["proxy-", "sec-"] as const;

// RFC 9110 section 5.6.2 token characters, lowercased.
const HEADER_NAME = /^[a-z0-9!#$%&'*+.^_`|~-]+$/;
// Printable ASCII only: a browser sends a header value as Latin-1 bytes (or
// refuses one outside it), while the signature hashes UTF-8.
const FIRST_PRINTABLE = 0x20;
const LAST_PRINTABLE = 0x7e;

const NON_ASCII_HINT =
  "only printable ASCII can be signed; encode other text as RFC 5987 does, e.g. content-disposition: attachment; filename*=UTF-8''r%C3%A9sum%C3%A9.pdf";

function isPrintableAscii(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code < FIRST_PRINTABLE || code > LAST_PRINTABLE) return false;
  }
  return true;
}

export interface LengthLimit {
  readonly label: string;
  readonly min: number;
  readonly max: number;
}

function fail(message: string): never {
  throw new Error(`s3SignedUploads: ${message}`);
}

function isOneOf(list: readonly string[], name: string): boolean {
  return list.some((entry) => entry === name);
}

function checkName(rawName: string, name: string): void {
  if (!HEADER_NAME.test(name)) {
    fail(`cannot sign header ${rawName}: not a header name.`);
  }
  if (isOneOf(SIGNER_HEADERS, name)) {
    fail(`cannot sign header ${rawName}: the signer sets it.`);
  }
  const forbidden =
    isOneOf(FORBIDDEN_HEADERS, name) ||
    FORBIDDEN_PREFIXES.some((prefix) => name.startsWith(prefix));
  if (forbidden) {
    fail(
      `cannot sign header ${rawName}: browsers never send it (a Fetch forbidden request header); use contentLength for content-length.`,
    );
  }
}

function checkValue(label: string, value: string): void {
  if (!isPrintableAscii(value)) fail(`${label}: ${NON_ASCII_HINT}.`);
}

function extraHeaders(
  headers: Readonly<Record<string, string>>,
  hasContentType: boolean,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [rawName, value] of Object.entries(headers)) {
    const name = rawName.toLowerCase();
    checkName(rawName, name);
    if (name === CONTENT_TYPE && hasContentType) {
      fail("give the Content-Type once, as contentType or in headers.");
    }
    if (Object.hasOwn(out, name)) fail(`header ${name} is given twice.`);
    checkValue(`header ${name}`, value);
    out[name] = value;
  }
  return out;
}

function checkLength(length: number, limit: LengthLimit): void {
  const valid =
    Number.isInteger(length) && length >= limit.min && length <= limit.max;
  if (!valid) {
    fail(
      `${limit.label} must be a whole number of bytes from ${limit.min} to ${limit.max}, not ${length}.`,
    );
  }
}

/** The headers a request signs and must send exactly, by lowercase name. */
export function uploadHeaders(
  options: SignedHeaderOptions & { readonly contentLength?: number },
  limit: LengthLimit,
): Record<string, string> {
  const hasContentType = options.contentType !== undefined;
  const headers = extraHeaders(options.headers ?? {}, hasContentType);
  if (options.contentType !== undefined) {
    checkValue("contentType", options.contentType);
    headers[CONTENT_TYPE] = options.contentType;
  }
  if (options.contentLength !== undefined) {
    checkLength(options.contentLength, limit);
    headers[CONTENT_LENGTH] = String(options.contentLength);
  }
  return headers;
}
