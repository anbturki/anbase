import { API_KEY_VERIFIER_FILE } from "./api-key-verifier-source";
import { AUTH_API_KEYS_FILE } from "./api-keys";
import { MCP_GUARD_FILE } from "./mcp-resource-source";

export const MCP_AUTH_FILE = {
  file: "mcp-auth",
  exported: "createMcpAuth",
} as const;

/**
 * apps/backend/src/lib/mcp-auth.ts, written when auth.mcpOAuth and
 * auth.apiKeys are both on: one check for an MCP endpoint that takes an
 * OAuth access token or an API key in the same Authorization header. The
 * token's shape picks the check (a key's prefix and checksum, else a JWT),
 * so a well-formed key never falls through to the other.
 */
export const MCP_AUTH_SOURCE = `import {
  ACCESS_TOKEN_REFUSAL,
  type AccessTokenPrincipal,
  type AccessTokenRefusal,
  API_KEY_OWNER_KIND,
  API_KEY_VERIFY_CODE,
  type ApiKeyOwner,
  type ApiKeyPrincipal,
  type ApiKeyVerifierPort,
  type ApiKeyVerifyCode,
  BEARER_ERROR,
  bearerChallenge,
  bearerToken,
  type ProtectedResourceGuard,
} from "@anbase/auth";
import { API_KEY_FORMAT } from "./${AUTH_API_KEYS_FILE.file}";
import { ${MCP_GUARD_FILE.exported} } from "./${MCP_GUARD_FILE.file}";

export const MCP_AUTH_METHODS = ["oauth", "api-key"] as const;
export type McpAuthMethod = (typeof MCP_AUTH_METHODS)[number];
export const MCP_AUTH_METHOD = {
  oauth: "oauth",
  apiKey: "api-key",
} as const satisfies Record<string, McpAuthMethod>;

/** Who the request acts for, the same shape whichever way it authenticated. */
export interface McpPrincipal {
  readonly method: McpAuthMethod;
  /** The user, or null for a client or an organization key acting for itself. */
  readonly userId: string | null;
  /** The organization an organization or member key belongs to. */
  readonly organizationId: string | null;
  readonly scopes: readonly string[];
  readonly expiresAt: Date;
  /** What the OAuth guard returned, for an access token. */
  readonly accessToken?: AccessTokenPrincipal;
  /** What the API key verifier returned, for a key. */
  readonly apiKey?: ApiKeyPrincipal;
}

export type McpAuthRefusal = AccessTokenRefusal | ApiKeyVerifyCode;

export type McpAuthResult =
  | { readonly ok: true; readonly principal: McpPrincipal }
  | {
      readonly ok: false;
      readonly method: McpAuthMethod;
      readonly refusal: McpAuthRefusal;
      readonly status: number;
      /** The \`WWW-Authenticate\` value to answer with. */
      readonly wwwAuthenticate: string;
    };

export interface McpAuthenticateOptions {
  /** Scopes an access token needs. */
  readonly scopes?: readonly string[];
  /** Scopes an API key needs; defaults to \`scopes\`. */
  readonly apiKeyScopes?: readonly string[];
  /** The methods this endpoint takes; defaults to both. */
  readonly methods?: readonly McpAuthMethod[];
}

export interface McpAuthConfig {
  readonly apiKeys: ApiKeyVerifierPort;
  /** Defaults to the generated ${MCP_GUARD_FILE.exported}. */
  readonly guard?: ProtectedResourceGuard;
  /** Whether a token is an API key; defaults to the key format's prefix and checksum. */
  readonly isApiKey?: (token: string) => boolean;
  /** \`error_description\` per refused key, over the defaults. */
  readonly descriptions?: Readonly<Partial<Record<ApiKeyVerifyCode, string>>>;
}

export interface McpAuth {
  authenticate(
    source: Request | Headers,
    options?: McpAuthenticateOptions,
  ): Promise<McpAuthResult>;
}

const UNAUTHORIZED = 401;
const FORBIDDEN = 403;

// Never says which check failed beyond what the client can act on.
export const DEFAULT_API_KEY_DESCRIPTIONS = {
  malformed: "The API key is not valid.",
  unknown: "The API key is not valid.",
  disabled: "The API key is not valid.",
  no_expiry: "The API key is not valid.",
  expired: "The API key has expired.",
  owner_gone: "The API key is not valid.",
  insufficient_scope: "The API key lacks a scope this request needs.",
} as const satisfies Record<ApiKeyVerifyCode, string>;

function ownerIds(
  owner: ApiKeyOwner,
): Pick<McpPrincipal, "userId" | "organizationId"> {
  switch (owner.kind) {
    case API_KEY_OWNER_KIND.user:
      return { userId: owner.userId, organizationId: null };
    case API_KEY_OWNER_KIND.organization:
      return { userId: null, organizationId: owner.organizationId };
    case API_KEY_OWNER_KIND.member:
      return { userId: owner.userId, organizationId: owner.organizationId };
  }
}

function fromAccessToken(principal: AccessTokenPrincipal): McpPrincipal {
  return {
    method: MCP_AUTH_METHOD.oauth,
    userId: principal.subject,
    organizationId: null,
    scopes: principal.scopes,
    expiresAt: principal.expiresAt,
    accessToken: principal,
  };
}

function fromApiKey(principal: ApiKeyPrincipal): McpPrincipal {
  return {
    method: MCP_AUTH_METHOD.apiKey,
    ...ownerIds(principal.owner),
    scopes: principal.scopes,
    expiresAt: principal.expiresAt,
    apiKey: principal,
  };
}

/** Build it once at the composition root: createMcpAuth({ apiKeys: ${API_KEY_VERIFIER_FILE.exported}(logger) }). */
export function ${MCP_AUTH_FILE.exported}(config: McpAuthConfig): McpAuth {
  const guard = config.guard ?? ${MCP_GUARD_FILE.exported};
  const isApiKey = config.isApiKey ?? API_KEY_FORMAT.isWellFormed;
  const descriptions = {
    ...DEFAULT_API_KEY_DESCRIPTIONS,
    ...config.descriptions,
  };

  function refuseKey(
    refusal: ApiKeyVerifyCode,
    scopes: readonly string[],
  ): McpAuthResult {
    const insufficient = refusal === API_KEY_VERIFY_CODE.insufficient_scope;
    const error = insufficient
      ? BEARER_ERROR.insufficient_scope
      : BEARER_ERROR.invalid_token;
    const wwwAuthenticate = bearerChallenge({
      resourceMetadata: guard.metadataUrl,
      error,
      errorDescription: descriptions[refusal],
      scopes: insufficient ? scopes : [],
    });
    return {
      ok: false,
      method: MCP_AUTH_METHOD.apiKey,
      refusal,
      status: insufficient ? FORBIDDEN : UNAUTHORIZED,
      wwwAuthenticate,
    };
  }

  function refuseMissing(): McpAuthResult {
    return {
      ok: false,
      method: MCP_AUTH_METHOD.apiKey,
      refusal: ACCESS_TOKEN_REFUSAL.missing,
      status: UNAUTHORIZED,
      wwwAuthenticate: bearerChallenge({ resourceMetadata: guard.metadataUrl }),
    };
  }

  async function withApiKey(
    token: string,
    scopes: readonly string[],
  ): Promise<McpAuthResult> {
    const result = await config.apiKeys.verify(token, { scopes });
    if (!result.ok) return refuseKey(result.code, scopes);
    return { ok: true, principal: fromApiKey(result.principal) };
  }

  async function withAccessToken(
    source: Request | Headers,
    scopes: readonly string[],
  ): Promise<McpAuthResult> {
    const result = await guard.authenticate(source, { scopes });
    if (!result.ok) return { ...result, method: MCP_AUTH_METHOD.oauth };
    return { ok: true, principal: fromAccessToken(result.principal) };
  }

  return {
    async authenticate(source, options = {}) {
      const methods = options.methods ?? MCP_AUTH_METHODS;
      const scopes = options.scopes ?? [];
      const keyScopes = options.apiKeyScopes ?? scopes;
      const takesKeys = methods.includes(MCP_AUTH_METHOD.apiKey);
      const takesTokens = methods.includes(MCP_AUTH_METHOD.oauth);
      if (!takesKeys && !takesTokens) {
        throw new Error(
          \`methods must name one of \${MCP_AUTH_METHODS.join(", ")}.\`,
        );
      }
      const token = bearerToken(source);
      const isKey = token !== null && takesKeys && isApiKey(token);
      if (takesTokens && !isKey) return withAccessToken(source, scopes);
      if (token === null) return refuseMissing();
      return withApiKey(token, keyScopes);
    },
  };
}
`;
