import { CLIENT_DIR } from "../paths";
import {
  MCP_CLIENT_REGISTRATION,
  type McpClientRegistration,
} from "./mcp-oauth-answers";

/** RFC 8414 section 3.1: the metadata of an issuer with a path sits at this suffix plus that path, on its host. */
export const AUTHORIZATION_SERVER_METADATA_PATH =
  "/.well-known/oauth-authorization-server";

/** A generated table entry with its paths already whole: `internal` absolute, `published` on the web origin. */
export interface ResolvedSentLink {
  readonly published: string;
  readonly internal: string | null;
}

export const MCP_OAUTH_LINK_KEYS = {
  authorize: "oauthAuthorize",
  token: "oauthToken",
  register: "oauthRegister",
  revoke: "oauthRevoke",
  introspect: "oauthIntrospect",
  jwks: "oauthJwks",
  serverMetadata: "oauthServerMetadata",
  continuePage: "oauthContinue",
  consentPage: "oauthConsent",
} as const;

type McpOAuthLinkKey =
  (typeof MCP_OAUTH_LINK_KEYS)[keyof typeof MCP_OAUTH_LINK_KEYS];

/**
 * better-auth's own paths under its mount (@better-auth/oauth-provider
 * endpoints; the jwt plugin's jwksPath "/jwks"), published under the prefix.
 * The metadata entry forwards to the endpoint the generated plugin adds,
 * which answers with these published URLs in place of the internal ones.
 */
export const FORWARDED = {
  [MCP_OAUTH_LINK_KEYS.authorize]: "/oauth2/authorize",
  [MCP_OAUTH_LINK_KEYS.token]: "/oauth2/token",
  [MCP_OAUTH_LINK_KEYS.register]: "/oauth2/register",
  [MCP_OAUTH_LINK_KEYS.revoke]: "/oauth2/revoke",
  [MCP_OAUTH_LINK_KEYS.introspect]: "/oauth2/introspect",
  [MCP_OAUTH_LINK_KEYS.jwks]: "/jwks",
} as const;

export const SERVER_METADATA_ENDPOINT = "/oauth-server-metadata";

/**
 * @better-auth/oauth-provider's session-backed client endpoints
 * (createOAuthClient, updateOAuthClient, rotateClientSecret,
 * deleteOAuthClient). None is published; with mcpClientManagement=off they
 * are disabled outright.
 */
export const CLIENT_MANAGEMENT_PATHS = {
  create: "/oauth2/create-client",
  update: "/oauth2/update-client",
  rotate: "/oauth2/client/rotate-secret",
  delete: "/oauth2/delete-client",
} as const;

const PAGES = {
  [MCP_OAUTH_LINK_KEYS.continuePage]: "/oauth/continue",
  [MCP_OAUTH_LINK_KEYS.consentPage]: "/oauth/consent",
} as const;

/** The metadata fields better-auth fills with its internal URLs, and the table key each moves to. */
export const METADATA_ENDPOINT_KEYS = {
  authorization_endpoint: MCP_OAUTH_LINK_KEYS.authorize,
  token_endpoint: MCP_OAUTH_LINK_KEYS.token,
  registration_endpoint: MCP_OAUTH_LINK_KEYS.register,
  revocation_endpoint: MCP_OAUTH_LINK_KEYS.revoke,
  introspection_endpoint: MCP_OAUTH_LINK_KEYS.introspect,
  jwks_uri: MCP_OAUTH_LINK_KEYS.jwks,
} as const satisfies Record<string, McpOAuthLinkKey>;

function registers(registration: McpClientRegistration): boolean {
  return registration === MCP_CLIENT_REGISTRATION.dcr;
}

function forwardedLinks(
  prefix: string,
  authMount: string,
  registration: McpClientRegistration,
): [string, ResolvedSentLink][] {
  return Object.entries(FORWARDED)
    .filter(
      ([key]) =>
        key !== MCP_OAUTH_LINK_KEYS.register || registers(registration),
    )
    .map(([key, path]) => [
      key,
      { published: `${prefix}${path}`, internal: `${authMount}${path}` },
    ]);
}

/** The table entries MCP OAuth adds, in the order they are written. */
export function mcpOAuthLinks(
  prefix: string,
  authMount: string,
  registration: McpClientRegistration,
): Record<string, ResolvedSentLink> {
  const pages = Object.entries(PAGES).map(
    ([key, path]): [string, ResolvedSentLink] => [
      key,
      { published: `${prefix}${path}`, internal: null },
    ],
  );
  const metadata: [string, ResolvedSentLink] = [
    MCP_OAUTH_LINK_KEYS.serverMetadata,
    {
      published: `${AUTHORIZATION_SERVER_METADATA_PATH}${prefix}`,
      internal: `${authMount}${SERVER_METADATA_ENDPOINT}`,
    },
  ];
  return Object.fromEntries([
    ...forwardedLinks(prefix, authMount, registration),
    metadata,
    ...pages,
  ]);
}

export function continuePagePath(prefix: string): string {
  return `${CLIENT_DIR}/src/app${prefix}${PAGES[MCP_OAUTH_LINK_KEYS.continuePage]}/page.tsx`;
}

export function consentPagePath(prefix: string): string {
  return `${CLIENT_DIR}/src/app${prefix}${PAGES[MCP_OAUTH_LINK_KEYS.consentPage]}/page.tsx`;
}

/** Next's App Router serves the metadata path from its own route file; the catch-all covers only the prefix. */
export function serverMetadataRoutePath(prefix: string): string {
  return `${CLIENT_DIR}/src/app${AUTHORIZATION_SERVER_METADATA_PATH}${prefix}/route.ts`;
}
