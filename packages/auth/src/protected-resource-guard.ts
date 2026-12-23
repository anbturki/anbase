import {
  claimRefusal,
  exactScopeMatch,
  missingScopes,
} from "./access-token-checks";
import {
  ACCESS_TOKEN_REFUSAL,
  type AccessTokenRefusal,
  REFUSAL_ANSWERS,
} from "./access-token-refusals";
import { assertScopeTokens, bearerChallenge } from "./bearer-challenge";
import { bearerToken } from "./bearer-token";
import {
  type AccessTokenGuardResult,
  checkedDescriptions,
  checkedTolerance,
  DEFAULT_PROTECTED_RESOURCE_GUARD,
  type ProtectedResourceGuardConfig,
  principalOf,
} from "./protected-resource-guard-config";
import {
  checkedResourceUrl,
  type ProtectedResourceMetadata,
  protectedResourceMetadata,
  protectedResourceMetadataPath,
  protectedResourceMetadataUrl,
} from "./protected-resource-metadata";

export interface AuthenticateOptions {
  /** Scopes this request needs on top of `requiredScopes`. */
  readonly scopes?: readonly string[];
}

export interface ProtectedResourceGuard {
  authenticate(
    source: Request | Headers,
    options?: AuthenticateOptions,
  ): Promise<AccessTokenGuardResult>;
  /** The RFC 9728 document to serve at `metadataPath` on the resource's origin. */
  readonly metadata: ProtectedResourceMetadata;
  readonly metadataUrl: string;
  readonly metadataPath: string;
}

function union(...lists: (readonly string[])[]): string[] {
  return [...new Set(lists.flat())];
}

/**
 * The resource-server half of OAuth for one protected resource: reads the
 * bearer token, has the verifier check it is authentic, then checks issuer,
 * audience, lifetime and scopes itself, and answers a refusal with the RFC
 * 6750 / RFC 9728 challenge an MCP client follows to sign in.
 */
export function createProtectedResourceGuard(
  config: ProtectedResourceGuardConfig,
): ProtectedResourceGuard {
  const resource = checkedResourceUrl("resource", config.resource);
  const metadata = protectedResourceMetadata(
    resource,
    config.authorizationServers,
    {
      scopesSupported: config.scopesSupported,
      resourceName: config.resourceName,
      resourceDocumentation: config.resourceDocumentation,
    },
  );
  const required = assertScopeTokens(
    "requiredScopes",
    config.requiredScopes ?? [],
  );
  const challengeScopes = assertScopeTokens(
    "challengeScopes",
    config.challengeScopes ?? required,
  );
  const tolerance =
    config.clockToleranceSeconds ??
    DEFAULT_PROTECTED_RESOURCE_GUARD.clockToleranceSeconds;
  const checks = {
    resource,
    issuers: config.issuers ?? metadata.authorization_servers,
    clockToleranceSeconds: checkedTolerance(tolerance),
    isScopeSatisfied: config.isScopeSatisfied ?? exactScopeMatch,
  };
  const descriptions = checkedDescriptions(config.descriptions);
  const now = config.now ?? (() => new Date());
  const metadataUrl = protectedResourceMetadataUrl(resource);

  function refuse(
    refusal: AccessTokenRefusal,
    challenged: readonly string[],
  ): AccessTokenGuardResult {
    const answer = REFUSAL_ANSWERS[refusal];
    const wwwAuthenticate = bearerChallenge({
      resourceMetadata: metadataUrl,
      error: answer.error,
      errorDescription: descriptions[refusal],
      scopes: challenged,
    });
    return { ok: false, refusal, status: answer.status, wwwAuthenticate };
  }

  return {
    metadata,
    metadataUrl,
    metadataPath: protectedResourceMetadataPath(resource),
    async authenticate(source, options = {}) {
      const extra = assertScopeTokens("scopes", options.scopes ?? []);
      const needed = union(required, extra);
      const token = bearerToken(source);
      if (token === null) {
        return refuse(
          ACCESS_TOKEN_REFUSAL.missing,
          union(challengeScopes, needed),
        );
      }
      const claims = await config.verifier.verify(token);
      if (claims === null) return refuse(ACCESS_TOKEN_REFUSAL.invalid, []);
      const refusal = claimRefusal(claims, checks, now());
      if (refusal !== null) return refuse(refusal, []);
      const missing = missingScopes(claims, needed, checks.isScopeSatisfied);
      if (missing.length) {
        return refuse(ACCESS_TOKEN_REFUSAL.insufficient_scope, needed);
      }
      return { ok: true, principal: principalOf(claims) };
    },
  };
}
