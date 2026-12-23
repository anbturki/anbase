import { AnswerError } from "../../answers";
import {
  MCP_CLIENT_MANAGEMENTS,
  MCP_CLIENT_REGISTRATIONS,
  MCP_OAUTH_DEFAULTS,
  MCP_OAUTH_LIMITS,
  type McpClientManagement,
  type McpClientRegistration,
  ORIGIN_LIST,
  ORIGIN_LIST_FORMAT,
  PATH,
  SCOPE_LIST,
} from "./mcp-oauth-answers";
import {
  type McpCorsAnswers,
  type McpCorsPlan,
  resolveMcpCors,
} from "./mcp-oauth-cors";
import { choice, integer } from "./security";

export interface McpOAuthAnswers extends McpCorsAnswers {
  mcpOAuth?: boolean;
  mcpResourcePath?: string;
  mcpScopes?: string;
  mcpRefreshTokens?: boolean;
  mcpAccessTokenSeconds?: number;
  mcpRefreshTokenDays?: number;
  mcpRefreshReuseSeconds?: number;
  mcpClientRegistration?: string;
  mcpClientManagement?: string;
  mcpRegistrationMax?: number;
  mcpRegistrationWindowSeconds?: number;
  mcpRedirectOrigins?: string;
  mcpSignInPath?: string;
  mcpClientMetadataDocuments?: boolean;
}

export interface McpOAuthPlan {
  readonly resourcePath: string;
  readonly scopes: readonly string[];
  readonly refreshTokens: boolean;
  readonly accessTokenSeconds: number;
  readonly refreshTokenDays: number;
  readonly refreshReuseSeconds: number;
  readonly registration: McpClientRegistration;
  readonly clientManagement: McpClientManagement;
  readonly registrationMax: number;
  readonly registrationWindowSeconds: number;
  readonly redirectOrigins: readonly string[];
  readonly signInPath: string;
  /** Clients may use an https URL as their client id, resolved through @better-auth/cimd. */
  readonly clientMetadataDocuments: boolean;
  /** CORS for browser-based MCP clients, or null while no origin is allowed. */
  readonly cors: McpCorsPlan | null;
}

// @better-auth/mcp keeps these out of the resource's scopes_supported
// (AUTHORIZATION_SERVER_ONLY_SCOPES), and offline_access follows mcpRefreshTokens.
const RESERVED_SCOPES: readonly string[] = [
  "openid",
  "profile",
  "email",
  "phone",
  "address",
  "offline_access",
];

function flag(key: string, value: unknown, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") {
    throw new Error(
      `auth: ${key} must be true or false, not ${String(value)}.`,
    );
  }
  return value;
}

function text(key: string, value: unknown, fallback: string): string {
  if (value === undefined) return fallback;
  if (typeof value !== "string") {
    throw new Error(`auth: ${key} must be text, not ${String(value)}.`);
  }
  return value;
}

function path(key: string, value: unknown, fallback: string): string {
  const resolved = text(key, value, fallback);
  if (!PATH.test(resolved)) {
    throw new Error(
      `auth: ${key} must be a lowercase path such as ${fallback}, not "${resolved}".`,
    );
  }
  return resolved;
}

function scopes(value: unknown): string[] {
  const raw = text("mcpScopes", value, MCP_OAUTH_DEFAULTS.mcpScopes);
  if (!SCOPE_LIST.test(raw)) {
    throw new Error(
      `auth: mcpScopes must be a comma-separated list of scopes such as ${MCP_OAUTH_DEFAULTS.mcpScopes}, not "${raw}".`,
    );
  }
  const list = raw.split(",");
  const reserved = list.find((scope) => RESERVED_SCOPES.includes(scope));
  if (reserved !== undefined) {
    throw new Error(
      `auth: mcpScopes cannot list ${reserved}; ${RESERVED_SCOPES.join(", ")} belong to the authorization server (offline_access follows mcpRefreshTokens).`,
    );
  }
  return [...new Set(list)];
}

function origins(value: unknown): string[] {
  const raw = text(
    "mcpRedirectOrigins",
    value,
    MCP_OAUTH_DEFAULTS.mcpRedirectOrigins,
  );
  if (!ORIGIN_LIST.test(raw)) {
    throw new Error(
      `auth: mcpRedirectOrigins must be ${ORIGIN_LIST_FORMAT}, not "${raw}".`,
    );
  }
  if (raw === "") return [];
  return raw.split(",");
}

function limited(
  key: keyof typeof MCP_OAUTH_LIMITS,
  answers: McpOAuthAnswers,
): number {
  return integer(
    key,
    answers[key],
    MCP_OAUTH_DEFAULTS[key],
    MCP_OAUTH_LIMITS[key],
  );
}

// A client whose id is a URL names its redirect URIs in its own metadata
// document, which no registration endpoint (and so no allowlist hook) sees.
function clientMetadataDocuments(
  answers: McpOAuthAnswers,
  redirectOrigins: readonly string[],
): boolean {
  const on = flag(
    "mcpClientMetadataDocuments",
    answers.mcpClientMetadataDocuments,
    MCP_OAUTH_DEFAULTS.mcpClientMetadataDocuments,
  );
  if (on && redirectOrigins.length) {
    throw new AnswerError(
      "auth: mcpClientMetadataDocuments cannot run with mcpRedirectOrigins: a client whose id is a URL names its own redirect URIs, which the allowlist never sees. Clear one: --answer auth.mcpRedirectOrigins= or --answer auth.mcpClientMetadataDocuments=false.",
    );
  }
  return on;
}

/** Whether `answers` turned client metadata documents on, read without validating them (recorded answers). */
export function usesClientMetadataDocuments(answers: {
  readonly mcpOAuth?: unknown;
  readonly mcpClientMetadataDocuments?: unknown;
}): boolean {
  return (
    answers.mcpOAuth === true && answers.mcpClientMetadataDocuments === true
  );
}

/** The MCP OAuth settings, or null while `mcpOAuth` is off; bad answers throw naming the valid values. */
export function resolveMcpOAuth(answers: McpOAuthAnswers): McpOAuthPlan | null {
  const on = flag("mcpOAuth", answers.mcpOAuth, MCP_OAUTH_DEFAULTS.mcpOAuth);
  if (!on) return null;
  const registration = choice(
    "mcpClientRegistration",
    MCP_CLIENT_REGISTRATIONS,
    answers.mcpClientRegistration,
    MCP_OAUTH_DEFAULTS.mcpClientRegistration,
  );
  const redirectOrigins = origins(answers.mcpRedirectOrigins);
  return {
    resourcePath: path(
      "mcpResourcePath",
      answers.mcpResourcePath,
      MCP_OAUTH_DEFAULTS.mcpResourcePath,
    ),
    scopes: scopes(answers.mcpScopes),
    refreshTokens: flag(
      "mcpRefreshTokens",
      answers.mcpRefreshTokens,
      MCP_OAUTH_DEFAULTS.mcpRefreshTokens,
    ),
    accessTokenSeconds: limited("mcpAccessTokenSeconds", answers),
    refreshTokenDays: limited("mcpRefreshTokenDays", answers),
    refreshReuseSeconds: limited("mcpRefreshReuseSeconds", answers),
    registration,
    clientManagement: choice(
      "mcpClientManagement",
      MCP_CLIENT_MANAGEMENTS,
      answers.mcpClientManagement,
      MCP_OAUTH_DEFAULTS.mcpClientManagement,
    ),
    registrationMax: limited("mcpRegistrationMax", answers),
    registrationWindowSeconds: limited("mcpRegistrationWindowSeconds", answers),
    redirectOrigins,
    signInPath: path(
      "mcpSignInPath",
      answers.mcpSignInPath,
      MCP_OAUTH_DEFAULTS.mcpSignInPath,
    ),
    clientMetadataDocuments: clientMetadataDocuments(answers, redirectOrigins),
    cors: resolveMcpCors(answers, registration),
  };
}
