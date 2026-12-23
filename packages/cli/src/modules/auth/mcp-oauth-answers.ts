import { MCP_ENDPOINT_DEFAULTS } from "@anbase/mcp/defaults";
import type { AnswerSpecs } from "../../answers";
import { SECONDS_PER_DAY } from "./defaults";

/** How MCP clients get a client id: dynamic registration (RFC 7591), or only clients the project creates itself. */
export const MCP_CLIENT_REGISTRATIONS = ["dcr", "none"] as const;
export type McpClientRegistration = (typeof MCP_CLIENT_REGISTRATIONS)[number];
export const MCP_CLIENT_REGISTRATION = {
  dcr: "dcr",
  none: "none",
} as const satisfies Record<McpClientRegistration, McpClientRegistration>;

/**
 * Who may create, change, rotate or delete OAuth clients through the
 * session-backed client endpoints: nobody (off), or a signed-in user on the
 * clients they own (owner). better-auth 1.7.6 lets any signed-in user do it
 * unless clientPrivileges says otherwise.
 */
export const MCP_CLIENT_MANAGEMENTS = ["off", "owner"] as const;
export type McpClientManagement = (typeof MCP_CLIENT_MANAGEMENTS)[number];
export const MCP_CLIENT_MANAGEMENT = {
  off: "off",
  owner: "owner",
} as const satisfies Record<McpClientManagement, McpClientManagement>;

/**
 * Every static default of the MCP OAuth answers. The token lifetimes are
 * @better-auth/oauth-provider's own (accessTokenExpiresIn 3600,
 * refreshTokenExpiresIn 30 days) and the registration limit is the
 * provider's rateLimit.register (5 per 60 seconds), kept because Anthropic
 * documents Claude's egress range but not how its connections spread across
 * it, so no other per-address figure follows from the evidence. The refresh
 * reuse window is 0, strict rotation (RFC 9700 section 4.14.2), where
 * @better-auth/mcp would allow 30 seconds.
 */
export const MCP_OAUTH_DEFAULTS = {
  mcpOAuth: false,
  mcpResourcePath: MCP_ENDPOINT_DEFAULTS.path,
  mcpScopes: "read,write",
  mcpRefreshTokens: true,
  mcpAccessTokenSeconds: 3600,
  mcpRefreshTokenDays: 30,
  mcpRefreshReuseSeconds: 0,
  mcpClientRegistration: MCP_CLIENT_REGISTRATION.dcr,
  mcpClientManagement: MCP_CLIENT_MANAGEMENT.off,
  mcpRegistrationMax: 5,
  mcpRegistrationWindowSeconds: 60,
  mcpRedirectOrigins: "",
  mcpSignInPath: "/sign-in",
  mcpClientMetadataDocuments: false,
} as const;

export const MCP_OAUTH_LIMITS = {
  mcpAccessTokenSeconds: { min: 60, max: SECONDS_PER_DAY },
  mcpRefreshTokenDays: { min: 1, max: 365 },
  mcpRefreshReuseSeconds: { min: 0, max: 300 },
  mcpRegistrationMax: { min: 1, max: 10_000 },
  mcpRegistrationWindowSeconds: { min: 1, max: SECONDS_PER_DAY },
} as const;

export const PATH = /^(\/[a-z0-9-]+)+$/;
const SCOPE = "[a-z][a-z0-9_:.-]{0,63}";
export const SCOPE_LIST = new RegExp(`^${SCOPE}(?:,${SCOPE})*$`);
// http only on a loopback host, as better-auth allows it only there. An
// origin is compared as URL.origin spells it, which drops a default port
// and keeps a trailing dot, so neither is accepted in the answer.
const HOST = "[a-z0-9-]+(?:\\.[a-z0-9-]+)*";
const LOOPBACK = "(?:localhost|127\\.0\\.0\\.1|\\[::1\\])";
const END = "(?=,|$)";
const HTTPS_PORT = `(?::(?!443${END})[0-9]{1,5})?`;
const HTTP_PORT = `(?::(?!80${END})[0-9]{1,5})?`;
export const ORIGIN = `(?:https://${HOST}${HTTPS_PORT}|http://${LOOPBACK}${HTTP_PORT})`;
export const ORIGIN_LIST = new RegExp(`^(?:${ORIGIN}(?:,${ORIGIN})*)?$`);
export const ORIGIN_LIST_FORMAT =
  "empty or a comma-separated list of origins, https or http on localhost, 127.0.0.1 or [::1], with no default port (:443, :80) or trailing dot, such as https://claude.ai,http://localhost";

export const MCP_OAUTH_ANSWER_SPECS: AnswerSpecs = {
  mcpOAuth: {
    kind: "boolean",
    description:
      "Makes the app an OAuth 2.1 authorization server for MCP clients (Claude, Claude Desktop, claude.ai): published discovery, registration, sign-in and consent on the web origin, and a token guard for the MCP endpoint. Needs client.sameOriginApiProxy (default: false).",
    default: MCP_OAUTH_DEFAULTS.mcpOAuth,
  },
  mcpResourcePath: {
    kind: "text",
    pattern: PATH,
    format: "a lowercase path such as /mcp",
    description: `Path of the MCP endpoint on the backend; with MCP_RESOURCE_URL unset, the resource is the backend's URL plus this path (default: ${MCP_OAUTH_DEFAULTS.mcpResourcePath}).`,
    default: MCP_OAUTH_DEFAULTS.mcpResourcePath,
  },
  mcpScopes: {
    kind: "text",
    pattern: SCOPE_LIST,
    format:
      "a comma-separated list of scopes (lowercase letters, digits, _ : . -)",
    description: `Scopes MCP clients may ask for; not openid, profile, email or offline_access (default: ${MCP_OAUTH_DEFAULTS.mcpScopes}).`,
    default: MCP_OAUTH_DEFAULTS.mcpScopes,
  },
  mcpRefreshTokens: {
    kind: "boolean",
    description: `Issues refresh tokens (the offline_access scope), so clients stay connected past the access token's lifetime (default: ${MCP_OAUTH_DEFAULTS.mcpRefreshTokens}).`,
    default: MCP_OAUTH_DEFAULTS.mcpRefreshTokens,
  },
  mcpAccessTokenSeconds: {
    kind: "integer",
    ...MCP_OAUTH_LIMITS.mcpAccessTokenSeconds,
    description: `Access token lifetime in seconds (default: ${MCP_OAUTH_DEFAULTS.mcpAccessTokenSeconds}).`,
    default: MCP_OAUTH_DEFAULTS.mcpAccessTokenSeconds,
  },
  mcpRefreshTokenDays: {
    kind: "integer",
    ...MCP_OAUTH_LIMITS.mcpRefreshTokenDays,
    description: `Refresh token lifetime in days (default: ${MCP_OAUTH_DEFAULTS.mcpRefreshTokenDays}).`,
    default: MCP_OAUTH_DEFAULTS.mcpRefreshTokenDays,
  },
  mcpRefreshReuseSeconds: {
    kind: "integer",
    ...MCP_OAUTH_LIMITS.mcpRefreshReuseSeconds,
    description: `Seconds a used refresh token still answers with the same tokens, so a client that retries a refresh is not signed out; a replay inside the window is not detected. 0 refuses any reuse (default: ${MCP_OAUTH_DEFAULTS.mcpRefreshReuseSeconds}).`,
    default: MCP_OAUTH_DEFAULTS.mcpRefreshReuseSeconds,
  },
  mcpClientRegistration: {
    kind: "choice",
    values: MCP_CLIENT_REGISTRATIONS,
    description: `dcr: clients register themselves (RFC 7591), rate limited; none: only clients the project creates (default: ${MCP_OAUTH_DEFAULTS.mcpClientRegistration}).`,
    default: MCP_OAUTH_DEFAULTS.mcpClientRegistration,
  },
  mcpClientManagement: {
    kind: "choice",
    values: MCP_CLIENT_MANAGEMENTS,
    description: `off: the session-backed create, update, rotate-secret and delete client endpoints are disabled; owner: a signed-in user may manage the clients they own, for a project whose users register their own integrations (default: ${MCP_OAUTH_DEFAULTS.mcpClientManagement}).`,
    default: MCP_OAUTH_DEFAULTS.mcpClientManagement,
  },
  mcpRegistrationMax: {
    kind: "integer",
    ...MCP_OAUTH_LIMITS.mcpRegistrationMax,
    description: `Client registrations one client address may make before it waits mcpRegistrationWindowSeconds after its last one. Hosted MCP clients such as Claude register a new client on every fresh connection from a shared egress range, so one address can carry many users: raise it if your registration endpoint answers that range with 429s, or prefer mcpClientMetadataDocuments (see anbase-auth, "Sizing the registration limit"; default: ${MCP_OAUTH_DEFAULTS.mcpRegistrationMax}).`,
    default: MCP_OAUTH_DEFAULTS.mcpRegistrationMax,
  },
  mcpRegistrationWindowSeconds: {
    kind: "integer",
    ...MCP_OAUTH_LIMITS.mcpRegistrationWindowSeconds,
    description: `Seconds an address that reached mcpRegistrationMax waits, counted from its last admitted registration (default: ${MCP_OAUTH_DEFAULTS.mcpRegistrationWindowSeconds}).`,
    default: MCP_OAUTH_DEFAULTS.mcpRegistrationWindowSeconds,
  },
  mcpRedirectOrigins: {
    kind: "text",
    pattern: ORIGIN_LIST,
    format: ORIGIN_LIST_FORMAT,
    description:
      "Origins a registered client's redirect URIs may use; http://localhost and http://127.0.0.1 match any port. Empty allows what better-auth allows: https for web clients, loopback http for native ones (default: empty).",
    default: MCP_OAUTH_DEFAULTS.mcpRedirectOrigins,
  },
  mcpSignInPath: {
    kind: "text",
    pattern: PATH,
    format: "a lowercase path such as /sign-in",
    description: `The web app's sign-in page, where the authorization flow sends a signed-out user; it returns to the flow through the auth config's redirect parameter (default: ${MCP_OAUTH_DEFAULTS.mcpSignInPath}).`,
    default: MCP_OAUTH_DEFAULTS.mcpSignInPath,
  },
  mcpClientMetadataDocuments: {
    kind: "boolean",
    description: `Lets an MCP client use an https URL as its client id: the server fetches the client's metadata document from it (@better-auth/cimd), resolving the host once, refusing a non-public address, connecting to the checked address and following no redirect. Bun only: refused with backend-workers, and with mcpRedirectOrigins, which such clients bypass (default: ${MCP_OAUTH_DEFAULTS.mcpClientMetadataDocuments}).`,
    default: MCP_OAUTH_DEFAULTS.mcpClientMetadataDocuments,
  },
};
