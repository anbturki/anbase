// better-auth's model keys and fields (@better-auth/core db/get-tables.mjs,
// plugins/organization/organization.mjs, @better-auth/api-key apiKeySchema,
// @better-auth/oauth-provider src/schema.ts, better-auth plugins/jwt/schema)
// plus anbase's own columns: the one place these names are spelled.
export const AUTH_MODELS = [
  "user",
  "session",
  "account",
  "verification",
  "rateLimit",
  "organization",
  "member",
  "invitation",
  "apikey",
  "oauthClient",
  "oauthResource",
  "oauthClientResource",
  "oauthRefreshToken",
  "oauthAccessToken",
  "oauthConsent",
  "oauthClientAssertion",
  "jwks",
] as const;
export type AuthModel = (typeof AUTH_MODELS)[number];

export const AUTH_MODEL = {
  user: "user",
  session: "session",
  account: "account",
  verification: "verification",
  rateLimit: "rateLimit",
  organization: "organization",
  member: "member",
  invitation: "invitation",
  apikey: "apikey",
  oauthClient: "oauthClient",
  oauthResource: "oauthResource",
  oauthClientResource: "oauthClientResource",
  oauthRefreshToken: "oauthRefreshToken",
  oauthAccessToken: "oauthAccessToken",
  oauthConsent: "oauthConsent",
  oauthClientAssertion: "oauthClientAssertion",
  jwks: "jwks",
} as const satisfies { readonly [M in AuthModel]: M };

/** The models auth.mcpOAuth adds: @better-auth/oauth-provider's and the jwt plugin's key set. */
export const MCP_OAUTH_MODELS = [
  AUTH_MODEL.oauthClient,
  AUTH_MODEL.oauthResource,
  AUTH_MODEL.oauthClientResource,
  AUTH_MODEL.oauthRefreshToken,
  AUTH_MODEL.oauthAccessToken,
  AUTH_MODEL.oauthConsent,
  AUTH_MODEL.oauthClientAssertion,
] as const;
export type McpOAuthModel = (typeof MCP_OAUTH_MODELS)[number];

// tableNamePrefix shipped before these models were renamable, and a project
// that set it has already migrated them under their own names: the prefix
// leaves them alone, and modelNames names them one by one.
export const UNPREFIXED_MODELS: readonly AuthModel[] = [
  ...MCP_OAUTH_MODELS,
  AUTH_MODEL.jwks,
];

export const AUTH_MODEL_FIELDS = {
  user: ["name", "email", "emailVerified", "image", "createdAt", "updatedAt"],
  session: [
    "expiresAt",
    "token",
    "createdAt",
    "updatedAt",
    "ipAddress",
    "userAgent",
    "userId",
    "activeOrganizationId",
  ],
  account: [
    "accountId",
    "providerId",
    "userId",
    "accessToken",
    "refreshToken",
    "idToken",
    "accessTokenExpiresAt",
    "refreshTokenExpiresAt",
    "scope",
    "password",
    "createdAt",
    "updatedAt",
  ],
  verification: ["identifier", "value", "expiresAt", "createdAt", "updatedAt"],
  rateLimit: ["key", "count", "lastRequest"],
  organization: [
    "name",
    "slug",
    "logo",
    "createdAt",
    "metadata",
    "personalOwnerId",
  ],
  member: ["organizationId", "userId", "role", "createdAt"],
  invitation: [
    "organizationId",
    "email",
    "role",
    "status",
    "expiresAt",
    "createdAt",
    "inviterId",
  ],
  apikey: [
    "configId",
    "name",
    "start",
    "referenceId",
    "prefix",
    "key",
    "refillInterval",
    "refillAmount",
    "lastRefillAt",
    "enabled",
    "rateLimitEnabled",
    "rateLimitTimeWindow",
    "rateLimitMax",
    "requestCount",
    "remaining",
    "lastRequest",
    "expiresAt",
    "createdAt",
    "updatedAt",
    "permissions",
    "metadata",
    "userId",
    "organizationId",
  ],
  oauthClient: [
    "clientId",
    "clientSecret",
    "clientDiscoveryId",
    "disabled",
    "skipConsent",
    "enableEndSession",
    "subjectType",
    "scopes",
    "clientCredentialsScopes",
    "userId",
    "createdAt",
    "updatedAt",
    "name",
    "uri",
    "icon",
    "contacts",
    "tos",
    "policy",
    "softwareId",
    "softwareVersion",
    "softwareStatement",
    "redirectUris",
    "postLogoutRedirectUris",
    "backchannelLogoutUri",
    "backchannelLogoutSessionRequired",
    "tokenEndpointAuthMethod",
    "applicationType",
    "jwks",
    "jwksUri",
    "grantTypes",
    "responseTypes",
    "requirePKCE",
    "dpopBoundAccessTokens",
    "referenceId",
    "metadata",
  ],
  oauthResource: [
    "identifier",
    "name",
    "accessTokenTtl",
    "refreshTokenTtl",
    "signingAlgorithm",
    "signingKeyId",
    "allowedScopes",
    "customClaims",
    "dpopBoundAccessTokensRequired",
    "disabled",
    "createdAt",
    "updatedAt",
    "policyVersion",
    "metadata",
  ],
  oauthClientResource: ["clientId", "resourceId", "metadata", "createdAt"],
  oauthRefreshToken: [
    "token",
    "clientId",
    "sessionId",
    "userId",
    "referenceId",
    "authorizationCodeId",
    "resources",
    "requestedUserInfoClaims",
    "expiresAt",
    "createdAt",
    "revoked",
    "rotatedAt",
    "rotationReplayResponse",
    "rotationReplayExpiresAt",
    "authTime",
    "confirmation",
    "scopes",
  ],
  oauthAccessToken: [
    "token",
    "clientId",
    "sessionId",
    "userId",
    "referenceId",
    "authorizationCodeId",
    "resources",
    "requestedUserInfoClaims",
    "refreshId",
    "expiresAt",
    "createdAt",
    "revoked",
    "confirmation",
    "scopes",
  ],
  oauthConsent: [
    "clientId",
    "userId",
    "referenceId",
    "resources",
    "requestedUserInfoClaims",
    "scopes",
    "createdAt",
    "updatedAt",
  ],
  oauthClientAssertion: ["expiresAt"],
  jwks: ["publicKey", "privateKey", "createdAt", "expiresAt", "alg", "crv"],
} as const satisfies { readonly [M in AuthModel]: readonly string[] };

export type AuthField<M extends AuthModel> =
  (typeof AUTH_MODEL_FIELDS)[M][number];

/** Per model, a value for some of its fields. */
export type ModelFieldMap<T> = {
  readonly [M in AuthModel]?: Readonly<Partial<Record<AuthField<M>, T>>>;
};

/**
 * Fields a plugin, not betterAuth()'s `<model>.fields`, names: the
 * organization plugin's session column (organization.mjs schema.session),
 * anbase's personal-organization marker, and the key binding's columns.
 */
export const OWNED_FIELD = {
  activeOrganization: "activeOrganizationId",
  personalOwner: "personalOwnerId",
  keyUser: "userId",
  keyOrganization: "organizationId",
} as const satisfies Record<string, AuthField<AuthModel>>;

export const PLUGIN_OWNED_FIELDS = {
  session: [OWNED_FIELD.activeOrganization],
  organization: [OWNED_FIELD.personalOwner],
  apikey: [OWNED_FIELD.keyUser, OWNED_FIELD.keyOrganization],
} as const satisfies {
  readonly [M in AuthModel]?: readonly AuthField<M>[];
};

/** The member columns one membership is unique on. */
export const MEMBER_UNIQUE_FIELDS = {
  organizationId: "organizationId",
  userId: "userId",
} as const satisfies Record<string, AuthField<"member">>;

/** Models whose options take `additionalFields` (core init-options.d.mts, organization/types.d.mts). */
export const EXTENDABLE_MODELS = [
  "user",
  "session",
  "account",
  "verification",
  "organization",
  "member",
  "invitation",
] as const satisfies readonly AuthModel[];
export type ExtendableModel = (typeof EXTENDABLE_MODELS)[number];

export function isExtendableModel(value: string): value is ExtendableModel {
  return EXTENDABLE_MODELS.some((model) => model === value);
}

/** The DBFieldType values an extra column may take (@better-auth/core db/type.d.mts). */
export const ADDITIONAL_FIELD_TYPES = [
  "string",
  "number",
  "boolean",
  "date",
] as const;
export type AdditionalFieldType = (typeof ADDITIONAL_FIELD_TYPES)[number];
export const ADDITIONAL_FIELD_TYPE = {
  string: "string",
  number: "number",
  boolean: "boolean",
  date: "date",
} as const satisfies Record<AdditionalFieldType, AdditionalFieldType>;

export function isAuthModel(value: string): value is AuthModel {
  return AUTH_MODELS.some((model) => model === value);
}

export function isFieldOf<M extends AuthModel>(
  model: M,
  field: string,
): field is AuthField<M> {
  const fields: readonly string[] = AUTH_MODEL_FIELDS[model];
  return fields.includes(field);
}
