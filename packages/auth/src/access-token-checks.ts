import {
  type AccessTokenClaims,
  audiences,
  dateToSeconds,
  scopes,
  secondsClaim,
  stringClaim,
} from "./access-token-claims";
import {
  ACCESS_TOKEN_REFUSAL,
  type AccessTokenRefusal,
} from "./access-token-refusals";
import { canonicalResource } from "./protected-resource-metadata";

/** Whether `granted` covers `required`; the place for a scope hierarchy (`files` covering `files:read`). */
export type ScopeMatcher = (
  required: string,
  granted: ReadonlySet<string>,
) => boolean;

export const exactScopeMatch: ScopeMatcher = (required, granted) =>
  granted.has(required);

export interface ClaimChecks {
  readonly resource: string;
  readonly issuers: readonly string[];
  readonly clockToleranceSeconds: number;
  readonly isScopeSatisfied: ScopeMatcher;
}

function forThisResource(claims: AccessTokenClaims, resource: string): boolean {
  const expected = canonicalResource(resource);
  return audiences(claims).some((audience) => {
    try {
      return canonicalResource(audience) === expected;
    } catch {
      return false;
    }
  });
}

function timeRefusal(
  claims: AccessTokenClaims,
  now: Date,
  tolerance: number,
): AccessTokenRefusal | null {
  const at = dateToSeconds(now);
  const exp = secondsClaim(claims, "exp");
  if (exp === null) return ACCESS_TOKEN_REFUSAL.invalid;
  if (exp + tolerance <= at) return ACCESS_TOKEN_REFUSAL.expired;
  const nbf = secondsClaim(claims, "nbf");
  if (nbf !== null && nbf - tolerance > at) {
    return ACCESS_TOKEN_REFUSAL.not_yet_valid;
  }
  return null;
}

/**
 * The first reason a verified token may not be used here, or null. A token
 * with no `exp` is refused: every access token this guard accepts expires.
 */
export function claimRefusal(
  claims: AccessTokenClaims,
  checks: ClaimChecks,
  now: Date,
): AccessTokenRefusal | null {
  // RFC 9449 section 7.2: a resource accepting bearer tokens MUST reject a
  // DPoP-bound one (a `cnf` claim), or a stolen bound token works unbound.
  if (claims.cnf !== undefined) return ACCESS_TOKEN_REFUSAL.sender_constrained;
  const issuer = stringClaim(claims, "iss");
  if (issuer === null || !checks.issuers.includes(issuer)) {
    return ACCESS_TOKEN_REFUSAL.wrong_issuer;
  }
  if (!forThisResource(claims, checks.resource)) {
    return ACCESS_TOKEN_REFUSAL.wrong_audience;
  }
  return timeRefusal(claims, now, checks.clockToleranceSeconds);
}

/** The scopes in `required` the token's `scope` claim does not cover. */
export function missingScopes(
  claims: AccessTokenClaims,
  required: readonly string[],
  isScopeSatisfied: ScopeMatcher,
): string[] {
  const granted = new Set(scopes(claims));
  return required.filter((scope) => !isScopeSatisfied(scope, granted));
}
