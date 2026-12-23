import type { ScopeMatcher } from "./access-token-checks";
import {
  type AccessTokenClaims,
  clientId,
  scopes,
  secondsClaim,
  secondsToDate,
  stringClaim,
} from "./access-token-claims";
import {
  type AccessTokenRefusal,
  DEFAULT_REFUSAL_DESCRIPTIONS,
  type RefusalDescriptions,
} from "./access-token-refusals";
import { assertQuotable } from "./bearer-challenge";

/** Checks a token is authentic: its signature (a JWT) or the authorization server's answer (introspection). */
export interface AccessTokenVerifierPort {
  /**
   * The claims of an authentic, active token, or null for any token that is
   * not. Throw only when verification could not run (the key set or the
   * introspection endpoint unreachable): that is not the client's fault.
   */
  verify(token: string): Promise<AccessTokenClaims | null>;
}

export interface AccessTokenPrincipal {
  /** `sub`: the user the token acts for, or null for a client acting for itself. */
  readonly subject: string | null;
  readonly clientId: string | null;
  readonly scopes: readonly string[];
  readonly expiresAt: Date;
  readonly claims: AccessTokenClaims;
}

export type AccessTokenGuardResult =
  | { readonly ok: true; readonly principal: AccessTokenPrincipal }
  | {
      readonly ok: false;
      readonly refusal: AccessTokenRefusal;
      readonly status: number;
      /** The `WWW-Authenticate` value to answer with. */
      readonly wwwAuthenticate: string;
    };

export interface ProtectedResourceGuardConfig {
  /** This resource's identifier: the `resource` clients send and the audience its tokens carry. */
  readonly resource: string;
  /** Issuer identifiers of the authorization servers, first one preferred. */
  readonly authorizationServers: readonly string[];
  readonly verifier: AccessTokenVerifierPort;
  /** Issuers a token's `iss` may name; defaults to `authorizationServers`. */
  readonly issuers?: readonly string[];
  /** Scopes every request needs. */
  readonly requiredScopes?: readonly string[];
  /** Scopes named in the challenge to a request with no token; defaults to `requiredScopes`. */
  readonly challengeScopes?: readonly string[];
  /** `scopes_supported` in the metadata. */
  readonly scopesSupported?: readonly string[];
  readonly resourceName?: string;
  readonly resourceDocumentation?: string;
  /** Seconds of clock difference allowed on `exp` and `nbf`. */
  readonly clockToleranceSeconds?: number;
  readonly isScopeSatisfied?: ScopeMatcher;
  /** `error_description` per refusal, over the defaults. */
  readonly descriptions?: RefusalDescriptions;
  readonly now?: () => Date;
}

export const DEFAULT_PROTECTED_RESOURCE_GUARD = {
  clockToleranceSeconds: 0,
  descriptions: DEFAULT_REFUSAL_DESCRIPTIONS,
} as const;

export function checkedTolerance(value: number): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(
      `clockToleranceSeconds must be 0 or more seconds, not ${value}.`,
    );
  }
  return value;
}

export function checkedDescriptions(
  overrides: RefusalDescriptions = {},
): RefusalDescriptions {
  const merged: RefusalDescriptions = {
    ...DEFAULT_PROTECTED_RESOURCE_GUARD.descriptions,
    ...overrides,
  };
  for (const description of Object.values(merged)) {
    if (description !== undefined) assertQuotable("description", description);
  }
  return merged;
}

/** Only called once `exp` passed the lifetime check, so it is present. */
export function principalOf(claims: AccessTokenClaims): AccessTokenPrincipal {
  return {
    subject: stringClaim(claims, "sub"),
    clientId: clientId(claims),
    scopes: scopes(claims),
    expiresAt: secondsToDate(secondsClaim(claims, "exp") ?? 0),
    claims,
  };
}
