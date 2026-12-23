/** A verified access token's claims (RFC 9068 section 2.2, RFC 7662 section 2.2 share these names). */
export type AccessTokenClaims = Readonly<Record<string, unknown>>;

const SCOPE_SEPARATOR = " ";
const MS_PER_SECOND = 1000;

export function stringClaim(
  claims: AccessTokenClaims,
  name: string,
): string | null {
  const value = claims[name];
  return typeof value === "string" && value !== "" ? value : null;
}

/** A NumericDate (RFC 7519 section 2) claim, in seconds, or null when absent or not a number. */
export function secondsClaim(
  claims: AccessTokenClaims,
  name: string,
): number | null {
  const value = claims[name];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** `aud` as a list: RFC 7519 section 4.1.3 allows a single string or an array. */
export function audiences(claims: AccessTokenClaims): string[] {
  const value = claims.aud;
  if (typeof value === "string") return [value];
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string");
}

/** RFC 9068 section 2.2.3.1: `scope` is one space-delimited string. */
export function scopes(claims: AccessTokenClaims): string[] {
  const value = stringClaim(claims, "scope");
  if (value === null) return [];
  return value.split(SCOPE_SEPARATOR).filter((scope) => scope !== "");
}

/** RFC 9068 names the client `client_id`; OpenID Connect's `azp` is the fallback. */
export function clientId(claims: AccessTokenClaims): string | null {
  return stringClaim(claims, "client_id") ?? stringClaim(claims, "azp");
}

export function secondsToDate(seconds: number): Date {
  return new Date(seconds * MS_PER_SECOND);
}

export function dateToSeconds(date: Date): number {
  return date.getTime() / MS_PER_SECOND;
}
