import {
  type AuthField,
  type AuthModel,
  type ModelFieldMap,
  OWNED_FIELD,
} from "./schema-models";

/** What decides whether a model or field is generated at all. */
export interface SchemaFeatures {
  readonly organizations: boolean;
  readonly apiKeys: boolean;
  readonly rateLimitTable: boolean;
  readonly personalOrganizations: boolean;
  readonly organizationKeys: boolean;
  readonly mcpOAuth: boolean;
}

export type SchemaFeature = keyof SchemaFeatures;

/** The answer a feature comes from, for messages. */
export const FEATURE_ANSWER = {
  organizations: "auth.organizations=true",
  apiKeys: "auth.apiKeys=true",
  rateLimitTable: "auth.rateLimitStorage=database",
  personalOrganizations: "auth.personalOrgOnSignUp=true",
  organizationKeys: "auth.apiKeyOrgScoped=true",
  mcpOAuth: "auth.mcpOAuth=true",
} as const satisfies Record<SchemaFeature, string>;

export const MODEL_FEATURE: Readonly<
  Partial<Record<AuthModel, SchemaFeature>>
> = {
  rateLimit: "rateLimitTable",
  organization: "organizations",
  member: "organizations",
  invitation: "organizations",
  apikey: "apiKeys",
  oauthClient: "mcpOAuth",
  oauthResource: "mcpOAuth",
  oauthClientResource: "mcpOAuth",
  oauthRefreshToken: "mcpOAuth",
  oauthAccessToken: "mcpOAuth",
  oauthConsent: "mcpOAuth",
  oauthClientAssertion: "mcpOAuth",
  jwks: "mcpOAuth",
};

export const FIELD_FEATURE: ModelFieldMap<SchemaFeature> = {
  session: { [OWNED_FIELD.activeOrganization]: "organizations" },
  organization: { [OWNED_FIELD.personalOwner]: "personalOrganizations" },
  apikey: { [OWNED_FIELD.keyOrganization]: "organizationKeys" },
};

export function fieldFeature<M extends AuthModel>(
  model: M,
  field: AuthField<M>,
): SchemaFeature | undefined {
  return FIELD_FEATURE[model]?.[field];
}
