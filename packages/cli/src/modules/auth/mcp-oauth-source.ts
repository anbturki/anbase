import { WEB_APP_URL_ENV } from "../paths";
import { CIMD_PACKAGE } from "./better-auth";
import { SECONDS_PER_DAY } from "./defaults";
import { AUTH_EXTENSION_FILE } from "./files";
import { AUTH_MCP_CLIENTS_FILE, registers } from "./mcp-oauth-clients-source";
import {
  MCP_OAUTH_LINK_KEYS,
  METADATA_ENDPOINT_KEYS,
  SERVER_METADATA_ENDPOINT,
} from "./mcp-oauth-links";
import type { McpOAuthPlan } from "./mcp-oauth-plan";
import { MCP_SEED_WRAPPER, mcpSeedGuardSource } from "./mcp-oauth-seed-source";
import { modelNameOf } from "./schema-lookup";
import { AUTH_MODEL, MCP_OAUTH_MODELS } from "./schema-models";
import type { SchemaNames } from "./schema-names";
import { pluginSchemaOption } from "./schema-names-source";
import { sentLinksSpecifier } from "./sent-links";
import { includeIf, quotedList } from "./source";

export const AUTH_MCP_FILE = {
  file: "auth-mcp",
  exported: "mcpOAuthPlugins",
} as const;

export const MCP_RESOURCE_URL_ENV = "MCP_RESOURCE_URL";

const OFFLINE_ACCESS = "offline_access";

/**
 * @better-auth/cimd's profile for the MCP 2026-07-28 authorization spec
 * (client_name and redirect_uris required); the extension file can replace it.
 */
const CIMD_METADATA_PROFILE = "mcp-2026-07-28";

/** The option the extension file sets @better-auth/cimd's options through. */
export const CIMD_EXTENSION_FIELD = "clientMetadataDocuments";

export interface McpOAuthSourceOptions {
  readonly plan: McpOAuthPlan;
  readonly scope: string;
  readonly prefix: string;
  readonly webUrl: string;
  readonly apiUrl: string;
  readonly names: SchemaNames;
}

function endpointKeys(plan: McpOAuthPlan): string {
  return Object.entries(METADATA_ENDPOINT_KEYS)
    .filter(
      ([, key]) => key !== MCP_OAUTH_LINK_KEYS.register || registers(plan),
    )
    .map(([field, key]) => `  ${field}: "${key}",\n`)
    .join("");
}

// The register limit counts per client address (better-auth's rate limiter,
// which @better-auth/oauth-provider's rateLimit.register feeds).
function registrationOptions(plan: McpOAuthPlan): string {
  return includeIf(
    registers(plan),
    `  allowDynamicClientRegistration: true,
  allowUnauthenticatedClientRegistration: true,
  rateLimit: {
    register: { window: ${plan.registrationWindowSeconds}, max: ${plan.registrationMax} },
  },
`,
  );
}

function grantTypes(plan: McpOAuthPlan): string {
  const grants = plan.refreshTokens
    ? ["authorization_code", "refresh_token"]
    : ["authorization_code"];
  return quotedList(grants);
}

function scopesField(plan: McpOAuthPlan): string {
  if (!plan.refreshTokens) return "[...MCP_SCOPES]";
  return `[...MCP_SCOPES, "${OFFLINE_ACCESS}"]`;
}

function cimdImports(plan: McpOAuthPlan): string {
  return includeIf(
    plan.clientMetadataDocuments,
    `import { type CimdOptions, createCimdClientDiscovery } from "${CIMD_PACKAGE}";
import { fetchClientMetadataResource } from "${CIMD_PACKAGE}/node";
`,
  );
}

function extensionImport(plan: McpOAuthPlan): string {
  const { exported, file, type } = AUTH_EXTENSION_FILE;
  return includeIf(
    plan.clientMetadataDocuments,
    `import { type ${type}, ${exported} } from "./${file}";\n`,
  );
}

// The node transport resolves the host once, refuses any answer that is not
// public, connects to the address it checked and follows no redirect.
function cimdDiscovery(plan: McpOAuthPlan): string {
  const { exported, type } = AUTH_EXTENSION_FILE;
  return includeIf(
    plan.clientMetadataDocuments,
    `
const extension: ${type} = ${exported};

/** Clients whose id is an https URL, resolved from the metadata document there. */
const clientMetadataDocuments = createCimdClientDiscovery({
  fetchClientMetadataResource,
  metadataProfile: "${CIMD_METADATA_PROFILE}",
  ...extension.${CIMD_EXTENSION_FIELD},
} satisfies CimdOptions);
`,
  );
}

function cimdExtension(plan: McpOAuthPlan): string {
  return includeIf(
    plan.clientMetadataDocuments,
    "  extensions: [{ clientDiscovery: clientMetadataDocuments }],\n",
  );
}

function jwtPlugin(names: SchemaNames): string {
  const schema = pluginSchemaOption(names, [AUTH_MODEL.jwks], 2);
  if (schema === "") return "jwt({ jwt: { issuer: MCP_ISSUER } })";
  return `jwt({
    jwt: { issuer: MCP_ISSUER },
${schema}  })`;
}

/** apps/backend/src/lib/auth-mcp.ts: the authorization server MCP clients sign in through. */
export function authMcpSource(options: McpOAuthSourceOptions): string {
  const { plan, prefix } = options;
  const clients = AUTH_MCP_CLIENTS_FILE;
  return `import { loadEnv } from "@anbase/env";
${cimdImports(plan)}import { type McpOptions, mcp } from "@better-auth/mcp";
import { oauthAuthorizationServerMetadata } from "@better-auth/oauth-provider";
import { publishedUrl, SENT_LINKS } from "${sentLinksSpecifier(options.scope)}";
import type { BetterAuthPlugin, DBAdapter } from "better-auth";
import { createAuthEndpoint } from "better-auth/api";
import { jwt } from "better-auth/plugins";
import { z } from "zod";
${extensionImport(plan)}import { ${clients.actions}, ${clients.exported} } from "./${clients.file}";

const env = loadEnv(
  z.object({
    ${WEB_APP_URL_ENV}: z.string().default("${options.webUrl}"),
    ${MCP_RESOURCE_URL_ENV}: z.string().default("${options.apiUrl}${plan.resourcePath}"),
  }),
);

export const MCP_SCOPES = [${quotedList(plan.scopes)}] as const;

/** The issuer MCP clients discover: the web origin plus the published prefix. */
export const MCP_ISSUER = \`\${new URL(env.${WEB_APP_URL_ENV}).origin}${prefix}\`;

/** The MCP endpoint's URL: the resource tokens are issued for. */
export const MCP_RESOURCE = env.${MCP_RESOURCE_URL_ENV};
${cimdDiscovery(plan)}
const providerOptions = {
  resource: MCP_RESOURCE,
  loginPage: SENT_LINKS.${MCP_OAUTH_LINK_KEYS.continuePage}.published,
  consentPage: SENT_LINKS.${MCP_OAUTH_LINK_KEYS.consentPage}.published,
  scopes: ${scopesField(plan)},
  grantTypes: [${grantTypes(plan)}],
  accessTokenExpiresIn: ${plan.accessTokenSeconds},
  refreshTokenExpiresIn: ${plan.refreshTokenDays} * ${SECONDS_PER_DAY},
  refreshTokenReuseInterval: ${plan.refreshReuseSeconds},
  clientPrivileges: ({ action }) => ${clients.actions}.includes(action),
${cimdExtension(plan)}${registrationOptions(plan)}${pluginSchemaOption(options.names, MCP_OAUTH_MODELS, 1)}} satisfies McpOptions;

// better-auth writes its own mount into every endpoint URL of the metadata
// (@better-auth/oauth-provider authServerMetadata); each moves to its
// published path, and any other URL on the mount is left out.
const METADATA_ENDPOINTS = {
${endpointKeys(plan)}} as const;

// A DPoP proof signs the URL it is sent to (RFC 9449 section 4.3, htu); the
// forwarder sends each request on to its internal URL, so a proof made for
// the published one would never match. DPoP is not advertised.
const UNPUBLISHED_FIELDS: readonly string[] = [
  "dpop_signing_alg_values_supported",
];

function isMetadataEndpoint(
  field: string,
): field is keyof typeof METADATA_ENDPOINTS {
  return Object.hasOwn(METADATA_ENDPOINTS, field);
}

/** The metadata better-auth answers with, its internal URLs moved to published ones or left out. */
export function publishedMetadata(
  metadata: object,
  authBaseUrl: string,
): Record<string, unknown> {
  const fields: [string, unknown][] = Object.entries(metadata);
  const published: Record<string, unknown> = {};
  for (const [field, value] of fields) {
    if (isMetadataEndpoint(field) && typeof value === "string") {
      published[field] = publishedUrl(
        METADATA_ENDPOINTS[field],
        value,
        env.${WEB_APP_URL_ENV},
      );
      continue;
    }
    const internal = typeof value === "string" && value.startsWith(authBaseUrl);
    if (!internal && !UNPUBLISHED_FIELDS.includes(field)) {
      published[field] = value;
    }
  }
  return published;
}

const publishedMetadataPlugin = {
  id: "mcp-oauth-published-metadata",
  endpoints: {
    mcpOAuthServerMetadata: createAuthEndpoint(
      "${SERVER_METADATA_ENDPOINT}",
      { method: "GET" },
      async (ctx) =>
        ctx.json(
          publishedMetadata(
            oauthAuthorizationServerMetadata(ctx, providerOptions),
            ctx.context.baseURL,
          ),
        ),
    ),
  },
} satisfies BetterAuthPlugin;
${mcpSeedGuardSource(modelNameOf(options.names, AUTH_MODEL.oauthResource))}
// mcp() is the OAuth provider itself: never register oauthProvider() beside it.
export const ${AUTH_MCP_FILE.exported} = [
  ${jwtPlugin(options.names)},
  ${MCP_SEED_WRAPPER}(mcp(providerOptions)),
  publishedMetadataPlugin,
  ${clients.exported},
] as const;
`;
}
