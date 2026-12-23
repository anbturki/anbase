/** RFC 6750 section 3.1 error codes a resource server answers with. */
export const BEARER_ERRORS = [
  "invalid_request",
  "invalid_token",
  "insufficient_scope",
] as const;
export type BearerError = (typeof BEARER_ERRORS)[number];
export const BEARER_ERROR = {
  invalid_request: "invalid_request",
  invalid_token: "invalid_token",
  insufficient_scope: "insufficient_scope",
} as const satisfies Record<BearerError, BearerError>;

export const WWW_AUTHENTICATE_HEADER = "www-authenticate";

const BEARER_SCHEME = "Bearer";

// RFC 6750 section 3: error_description and scope take %x20-21 / %x23-5B /
// %x5D-7E only, so a value can never carry `"` or `\` out of its quotes.
const QUOTABLE = /^[\x20-\x21\x23-\x5B\x5D-\x7E]*$/;
// RFC 6749 section 3.3: scope-token = 1*( %x21 / %x23-5B / %x5D-7E ).
const SCOPE_TOKEN = /^[\x21\x23-\x5B\x5D-\x7E]+$/;

export interface BearerChallenge {
  /** RFC 9728 section 5.1: where the client reads the protected resource metadata. */
  readonly resourceMetadata: string;
  readonly error?: BearerError;
  readonly errorDescription?: string;
  /** Scopes the request needs, all of them in one challenge. */
  readonly scopes?: readonly string[];
}

/** Throws unless `value` fits an RFC 6750 quoted parameter. */
export function assertQuotable(name: string, value: string): string {
  if (!QUOTABLE.test(value)) {
    throw new Error(
      `${name} must be printable ASCII without " or \\, not ${JSON.stringify(value)}.`,
    );
  }
  return value;
}

/** Throws unless every entry is an RFC 6749 scope token. */
export function assertScopeTokens(
  name: string,
  scopes: readonly string[],
): readonly string[] {
  const bad = scopes.find((scope) => !SCOPE_TOKEN.test(scope));
  if (bad !== undefined) {
    throw new Error(
      `${name} must be scope tokens (printable ASCII, no space, " or \\), not ${JSON.stringify(bad)}.`,
    );
  }
  return scopes;
}

function param(name: string, value: string): string {
  return `${name}="${assertQuotable(name, value)}"`;
}

/** The `WWW-Authenticate` value for a refused request (RFC 6750 section 3, RFC 9728 section 5.1). */
export function bearerChallenge(challenge: BearerChallenge): string {
  const params: string[] = [];
  if (challenge.error !== undefined)
    params.push(param("error", challenge.error));
  const scopes = challenge.scopes ?? [];
  if (scopes.length) {
    params.push(param("scope", assertScopeTokens("scope", scopes).join(" ")));
  }
  params.push(param("resource_metadata", challenge.resourceMetadata));
  if (challenge.errorDescription !== undefined) {
    params.push(param("error_description", challenge.errorDescription));
  }
  return `${BEARER_SCHEME} ${params.join(", ")}`;
}
