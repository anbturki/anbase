export { ForbiddenError } from "@anbase/errors";
export { exactScopeMatch, type ScopeMatcher } from "./access-token-checks";
export type { AccessTokenClaims } from "./access-token-claims";
export {
  ACCESS_TOKEN_REFUSAL,
  ACCESS_TOKEN_REFUSALS,
  type AccessTokenRefusal,
  DEFAULT_REFUSAL_DESCRIPTIONS,
  REFUSAL_ANSWERS,
  type RefusalAnswer,
  type RefusalDescriptions,
} from "./access-token-refusals";
export {
  API_KEY_PREFIX_PATTERN,
  type ApiKeyFormat,
  type ApiKeyFormatOptions,
  createApiKeyFormat,
  DEFAULT_API_KEY_FORMAT,
} from "./api-key-format";
export {
  API_KEY_OWNER_KIND,
  API_KEY_OWNER_KINDS,
  API_KEY_VERIFY_CODE,
  API_KEY_VERIFY_CODES,
  type ApiKeyHash,
  type ApiKeyOwner,
  type ApiKeyOwnerKind,
  type ApiKeyPrincipal,
  type ApiKeyStorePort,
  type ApiKeyVerifierConfig,
  type ApiKeyVerifierPort,
  type ApiKeyVerifyCode,
  type ApiKeyVerifyOptions,
  type ApiKeyVerifyResult,
  createApiKeyVerifier,
  DEFAULT_API_KEY_VERIFIER,
  hashApiKey,
  type StoredApiKey,
} from "./api-key-verifier";
export {
  BEARER_ERROR,
  BEARER_ERRORS,
  type BearerChallenge,
  type BearerError,
  bearerChallenge,
  WWW_AUTHENTICATE_HEADER,
} from "./bearer-challenge";
export { bearerToken } from "./bearer-token";
export {
  InvalidCredentialsError,
  SessionExpiredError,
} from "./errors";
export {
  createMembershipGuard,
  DEFAULT_MEMBERSHIP_GUARD,
  type Membership,
  type MembershipErrors,
  type MembershipGuard,
  type MembershipGuardConfig,
  type MembershipLookupPort,
  type MembershipQuery,
  type MembershipRequirement,
} from "./membership-guard";
export {
  exchangeCodeForTokens,
  OAuth2Error,
  type OAuth2ProviderConfig,
  type OAuth2Tokens,
  refreshAccessToken,
  revokeAtProvider,
} from "./oauth2";
export {
  type AuthenticateOptions,
  createProtectedResourceGuard,
  type ProtectedResourceGuard,
} from "./protected-resource-guard";
export {
  type AccessTokenGuardResult,
  type AccessTokenPrincipal,
  type AccessTokenVerifierPort,
  DEFAULT_PROTECTED_RESOURCE_GUARD,
  type ProtectedResourceGuardConfig,
} from "./protected-resource-guard-config";
export {
  canonicalResource,
  LOOPBACK_HOSTS,
  PROTECTED_RESOURCE_METADATA_PATH,
  type ProtectedResourceMetadata,
  type ProtectedResourceMetadataOptions,
  protectedResourceMetadata,
  protectedResourceMetadataPath,
  protectedResourceMetadataUrl,
  SUPPORTED_BEARER_METHODS,
} from "./protected-resource-metadata";
export { isActiveSession, type SessionLike } from "./session";
export { signPayload, verifyPayload } from "./signed-state";
export { parseTrustedOrigins } from "./trusted-origins";
