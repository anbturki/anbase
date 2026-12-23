const AUTHORIZATION_HEADER = "authorization";
// RFC 6750 section 2.1: credentials = "Bearer" 1*SP b64token. The scheme is
// case-insensitive (RFC 9110 section 11.1). Anything else, a second
// Authorization header (joined with ", ") included, is not a bearer token.
const BEARER_CREDENTIALS = /^Bearer +([A-Za-z0-9\-._~+/]+=*)$/i;

/** The token of an `Authorization: Bearer <token>` header, or null for any other or no header. */
export function bearerToken(source: Request | Headers): string | null {
  const headers = "headers" in source ? source.headers : source;
  const value = headers.get(AUTHORIZATION_HEADER);
  if (value === null) return null;
  return BEARER_CREDENTIALS.exec(value)?.[1] ?? null;
}
