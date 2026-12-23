import type { ApiKeyPlan } from "./answers";
import { apiKeyBindingSource } from "./api-key-binding-source";
import { AUTH_MODEL, PLUGIN_OWNED_FIELDS } from "./schema-models";
import type { SchemaNames } from "./schema-names";
import { modelOptionEntries, renderEntries } from "./schema-names-source";
import { includeIf, quotedList } from "./source";

export const AUTH_API_KEYS_FILE = {
  file: "auth-api-keys",
  exported: "apiKeyPlugins",
} as const;

// The plugin's endpoint paths (index.mjs createApiKey: api-key/create) sit
// under better-auth's basePath: inside the auth mount, not the mount itself.
const API_KEY_ENDPOINTS = "api-key";

// A key made without naming scopes gets these: every browser-made key, since
// @better-auth/api-key refuses permissions from a client (index.mjs create).
function defaultPermissions(plan: ApiKeyPlan): string {
  if (!plan.defaultScopes.length) return "";
  return `  permissions: {
    defaultPermissions: {
      [API_KEY_SCOPE_STATEMENT]: [...API_KEY_DEFAULT_SCOPES],
    },
  },
`;
}

// The binding plugin names its own columns; only @better-auth/api-key's are
// renamed through its schema option (index.mjs apiKey: mergeSchema).

function apiKeySchemaConstant(names: SchemaNames): string {
  const entries = modelOptionEntries(
    names,
    AUTH_MODEL.apikey,
    PLUGIN_OWNED_FIELDS.apikey,
  );
  if (!entries.length) return "";
  return `
const API_KEY_SCHEMA = {
${renderEntries([[AUTH_MODEL.apikey, entries]], 1)}} satisfies ApiKeyOptions["schema"];
`;
}

function configurations(plan: ApiKeyPlan, hasSchema: boolean): string {
  const organization = includeIf(
    plan.orgScoped,
    `    {
      ...KEY_OPTIONS,
      configId: API_KEY_CONFIG.organization,
      references: "organization",
    },
`,
  );
  const options = includeIf(hasSchema, ", { schema: API_KEY_SCHEMA }");
  return `  apiKey([
    { ...KEY_OPTIONS, configId: API_KEY_CONFIG.user, references: "user" },
${organization}  ]${options}),
`;
}

/**
 * The backend's @better-auth/api-key plugin, imported by auth.ts, with every
 * default that would weaken a key overridden (index.mjs apiKey()).
 */
export function apiKeysSource(plan: ApiKeyPlan, names: SchemaNames): string {
  const schemaConstant = apiKeySchemaConstant(names);
  const hasSchema = schemaConstant !== "";
  return `import {
  API_KEY_OWNER_KIND,
  type ApiKeyOwnerKind,
  createApiKeyFormat,
} from "@anbase/auth";
import {
  API_KEY_TABLE_NAME,
  type ApiKeyConfigurationOptions,
${includeIf(hasSchema, "  type ApiKeyOptions,\n")}  apiKey,
} from "@better-auth/api-key";
import { APIError, type BetterAuthPlugin } from "better-auth";
import { createAuthMiddleware, getSessionFromCtx } from "better-auth/api";

export const API_KEY_SCOPES = [${quotedList(plan.scopes)}] as const;
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

// Least privilege: a key made without naming scopes, as every key made in the
// browser is, carries only these. Make a narrower or wider key server-side.
export const API_KEY_DEFAULT_SCOPES = [${quotedList(plan.defaultScopes)}] as const satisfies readonly ApiKeyScope[];

// better-auth keeps a key's permissions as statements; the scopes are one.
export const API_KEY_SCOPE_STATEMENT = "scope";

// "default" is the configuration better-auth uses when a request names none.
export const API_KEY_CONFIG = {
  user: "default",
  organization: "organization",
} as const;

export const API_KEY_FORMAT = createApiKeyFormat({ prefix: "${plan.prefix}" });

const MAX_EXPIRY_DAYS = ${plan.maxExpiryDays};
const SECONDS_PER_DAY = 86_400;
const DISPLAYED_KEY_CHARACTERS = 4;

const KEY_OPTIONS = {
  // Keys carry anbase's checksum, so a mistyped key is refused before a lookup.
  customKeyGenerator: async () => API_KEY_FORMAT.generate(),
  disableKeyHashing: false,
  // A key never stands in for a browser session.
  enableSessionForAPIKeys: false,
  // better-auth's own limit (10 a day) writes on every use; limit requests
  // at the route instead.
  rateLimit: { enabled: false },
  keyExpiration: {
    // Seconds at runtime (index.mjs createApiKey), whatever its type doc says.
    defaultExpiresIn: MAX_EXPIRY_DAYS * SECONDS_PER_DAY,
    maxExpiresIn: MAX_EXPIRY_DAYS,
  },
  startingCharactersConfig: {
    charactersLength: API_KEY_FORMAT.prefix.length + DISPLAYED_KEY_CHARACTERS,
  },
${defaultPermissions(plan)}} satisfies ApiKeyConfigurationOptions;

const CREATE_PATH = "/${API_KEY_ENDPOINTS}/create";
const UPDATE_PATH = "/${API_KEY_ENDPOINTS}/update";

function refuse(message: string): never {
  throw new APIError("BAD_REQUEST", { message });
}

function isKnownScope(scope: unknown): boolean {
  return API_KEY_SCOPES.some((known) => known === scope);
}

function assertKnownScopes(permissions: unknown): void {
  if (permissions === undefined || permissions === null) return;
  if (typeof permissions !== "object") refuse("permissions must be an object.");
  for (const [statement, scopes] of Object.entries(permissions)) {
    const known =
      statement === API_KEY_SCOPE_STATEMENT &&
      Array.isArray(scopes) &&
      scopes.every(isKnownScope);
    if (!known) refuse(\`Unknown API key scope in "\${statement}".\`);
  }
}

// A key's prefix belongs to the format, and every key keeps an expiry.
function assertKeyPolicy(path: string, body: object): void {
  if (path === CREATE_PATH && "prefix" in body && body.prefix !== undefined) {
    refuse("An API key's prefix is fixed.");
  }
  if (path === UPDATE_PATH && "expiresIn" in body && body.expiresIn === null) {
    refuse("An API key must keep an expiry.");
  }
  if ("permissions" in body) assertKnownScopes(body.permissions);
}

const apiKeyPolicy = {
  id: "api-key-policy",
  hooks: {
    before: [
      {
        matcher: (context) =>
          context.path === CREATE_PATH || context.path === UPDATE_PATH,
        handler: createAuthMiddleware(async (context) => {
          const body: unknown = context.body;
          if (typeof body !== "object" || body === null) return;
          assertKeyPolicy(context.path, body);
        }),
      },
    ],
  },
} satisfies BetterAuthPlugin;
${apiKeyBindingSource(plan, names)}${schemaConstant}
export const ${AUTH_API_KEYS_FILE.exported} = [
${configurations(plan, hasSchema)}  apiKeyPolicy,
  apiKeyBinding,
] as const;
`;
}
