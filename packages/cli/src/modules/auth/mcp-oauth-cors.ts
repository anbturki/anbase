import type {
  CORS_ANY_ORIGIN,
  DEFAULT_SENT_LINK_CORS,
} from "@anbase/sent-links";
import type { AnswerSpecs } from "../../answers";
import { AUTH_LIMITS } from "./defaults";
import {
  MCP_CLIENT_REGISTRATION,
  type McpClientRegistration,
  ORIGIN,
} from "./mcp-oauth-answers";
import { MCP_OAUTH_LINK_KEYS } from "./mcp-oauth-links";
import { integer } from "./security";

/**
 * Endpoints a browser-based MCP client calls with fetch(): OAuth 2.1
 * (draft-ietf-oauth-v2-1-13) section 3.2 says the token endpoint, and the
 * metadata, registration, revocation and introspection endpoints, need CORS
 * for such clients. The authorize endpoint is never one: section 3.1 says
 * CORS "MUST NOT be supported" there.
 */
export const MCP_CORS_ENDPOINT = {
  metadata: "metadata",
  register: "register",
  token: "token",
  revoke: "revoke",
  introspect: "introspect",
  jwks: "jwks",
} as const;
export type McpCorsEndpoint =
  (typeof MCP_CORS_ENDPOINT)[keyof typeof MCP_CORS_ENDPOINT];
export const MCP_CORS_ENDPOINTS: readonly McpCorsEndpoint[] =
  Object.values(MCP_CORS_ENDPOINT);

const ENDPOINT_LINK_KEYS = {
  metadata: MCP_OAUTH_LINK_KEYS.serverMetadata,
  register: MCP_OAUTH_LINK_KEYS.register,
  token: MCP_OAUTH_LINK_KEYS.token,
  revoke: MCP_OAUTH_LINK_KEYS.revoke,
  introspect: MCP_OAUTH_LINK_KEYS.introspect,
  jwks: MCP_OAUTH_LINK_KEYS.jwks,
} as const satisfies Record<McpCorsEndpoint, string>;

// @anbase/sent-links' CORS_ANY_ORIGIN; a type import keeps them equal
// without bundling the package into the CLI.
const ANY_ORIGIN = "*" satisfies typeof CORS_ANY_ORIGIN;

// The MCP SDK sends MCP-Protocol-Version on metadata discovery
// (@modelcontextprotocol/client 2.x discoverAuthorizationServerMetadata),
// which makes the browser preflight it.
const DEFAULT_ENDPOINTS: readonly McpCorsEndpoint[] = [
  MCP_CORS_ENDPOINT.metadata,
  MCP_CORS_ENDPOINT.register,
  MCP_CORS_ENDPOINT.token,
];

export const MCP_CORS_DEFAULTS = {
  mcpCorsOrigins: "",
  mcpCorsEndpoints: DEFAULT_ENDPOINTS,
  mcpCorsHeaders: "authorization,content-type,mcp-protocol-version",
  mcpCorsMaxAgeSeconds:
    600 satisfies typeof DEFAULT_SENT_LINK_CORS.maxAgeSeconds,
} as const;

const MAX_AGE_LIMIT = AUTH_LIMITS.mcpCorsMaxAgeSeconds;

export const CORS_ORIGIN_LIST = new RegExp(
  `^(?:\\${ANY_ORIGIN}|${ORIGIN}(?:,${ORIGIN})*)?$`,
);
const CORS_ORIGIN_FORMAT =
  "empty, * for any origin, or a comma-separated list of origins, https or http on localhost, 127.0.0.1 or [::1], such as https://inspector.example,http://localhost:6274";
const HEADER_LIST = /^[a-z0-9-]+(?:,[a-z0-9-]+)*$/;
const HEADER_LIST_FORMAT =
  "a comma-separated list of lowercase header names, such as authorization,content-type";

export interface McpCorsAnswers {
  mcpCorsOrigins?: string;
  mcpCorsEndpoints?: readonly McpCorsEndpoint[];
  mcpCorsHeaders?: string;
  mcpCorsMaxAgeSeconds?: number;
}

/** The forwarder's `cors` option for the published OAuth endpoints. */
export interface McpCorsPlan {
  readonly links: readonly string[];
  readonly origins: readonly string[];
  readonly allowedHeaders: readonly string[];
  readonly maxAgeSeconds: number;
}

export const MCP_CORS_ANSWER_SPECS: AnswerSpecs = {
  mcpCorsOrigins: {
    kind: "text",
    pattern: CORS_ORIGIN_LIST,
    format: CORS_ORIGIN_FORMAT,
    description:
      "Origins of browser-based MCP clients that may call the published OAuth endpoints with fetch(); * allows any, never with credentials. Empty sends no CORS headers (default: empty).",
    default: MCP_CORS_DEFAULTS.mcpCorsOrigins,
  },
  mcpCorsEndpoints: {
    kind: "choices",
    values: MCP_CORS_ENDPOINTS,
    description: `The OAuth endpoints that answer those origins; the authorize endpoint never does (default: ${MCP_CORS_DEFAULTS.mcpCorsEndpoints.join(",")}).`,
    default: MCP_CORS_DEFAULTS.mcpCorsEndpoints,
  },
  mcpCorsHeaders: {
    kind: "text",
    pattern: HEADER_LIST,
    format: HEADER_LIST_FORMAT,
    description: `Request headers a preflight allows (default: ${MCP_CORS_DEFAULTS.mcpCorsHeaders}).`,
    default: MCP_CORS_DEFAULTS.mcpCorsHeaders,
  },
  mcpCorsMaxAgeSeconds: {
    kind: "integer",
    ...MAX_AGE_LIMIT,
    description: `Seconds a browser may cache a preflight answer (default: ${MCP_CORS_DEFAULTS.mcpCorsMaxAgeSeconds}).`,
    default: MCP_CORS_DEFAULTS.mcpCorsMaxAgeSeconds,
  },
};

function textAnswer(
  key: string,
  value: unknown,
  pattern: RegExp,
  format: string,
): string {
  if (typeof value !== "string" || !pattern.test(value)) {
    throw new Error(`auth: ${key} must be ${format}, not "${String(value)}".`);
  }
  return value;
}

function endpoints(value: unknown): readonly McpCorsEndpoint[] {
  if (value === undefined) return MCP_CORS_DEFAULTS.mcpCorsEndpoints;
  const listed = Array.isArray(value) ? value : [];
  const known = MCP_CORS_ENDPOINTS.filter((endpoint) =>
    listed.includes(endpoint),
  );
  if (known.length !== listed.length || !known.length) {
    throw new Error(
      `auth: mcpCorsEndpoints must list one or more of ${MCP_CORS_ENDPOINTS.join(", ")}, not ${String(value)}.`,
    );
  }
  return known;
}

// Registration is only published with dynamic registration on, so the
// register endpoint has no entry to answer for otherwise.
function linkKeys(
  listed: readonly McpCorsEndpoint[],
  registration: McpClientRegistration,
): string[] {
  const registers = registration === MCP_CLIENT_REGISTRATION.dcr;
  return listed
    .filter((endpoint) => endpoint !== MCP_CORS_ENDPOINT.register || registers)
    .map((endpoint) => ENDPOINT_LINK_KEYS[endpoint]);
}

/** CORS for the published OAuth endpoints, or null while `mcpCorsOrigins` is empty. */
export function resolveMcpCors(
  answers: McpCorsAnswers,
  registration: McpClientRegistration,
): McpCorsPlan | null {
  const origins = textAnswer(
    "mcpCorsOrigins",
    answers.mcpCorsOrigins ?? MCP_CORS_DEFAULTS.mcpCorsOrigins,
    CORS_ORIGIN_LIST,
    CORS_ORIGIN_FORMAT,
  );
  const listed = endpoints(answers.mcpCorsEndpoints);
  const headers = textAnswer(
    "mcpCorsHeaders",
    answers.mcpCorsHeaders ?? MCP_CORS_DEFAULTS.mcpCorsHeaders,
    HEADER_LIST,
    HEADER_LIST_FORMAT,
  );
  const maxAgeSeconds = integer(
    "mcpCorsMaxAgeSeconds",
    answers.mcpCorsMaxAgeSeconds,
    MCP_CORS_DEFAULTS.mcpCorsMaxAgeSeconds,
    MAX_AGE_LIMIT,
  );
  if (origins === "") return null;
  return {
    links: linkKeys(listed, registration),
    origins: origins.split(","),
    allowedHeaders: headers.split(","),
    maxAgeSeconds,
  };
}

// The forwarder's own default is the same, so it is left out at the default.
function maxAgeLine(maxAgeSeconds: number): string {
  if (maxAgeSeconds === MCP_CORS_DEFAULTS.mcpCorsMaxAgeSeconds) return "";
  return `  maxAgeSeconds: ${maxAgeSeconds},\n`;
}

function quoted(values: readonly string[]): string {
  return values.map((value) => `"${value}"`).join(", ");
}

/** The `OAUTH_CORS` constant the generated forwarder passes as `cors`. */
export function oauthCorsSource(plan: McpCorsPlan): string {
  return `
// Browser-based MCP clients call these with fetch() (OAuth 2.1 section 3.2);
// the authorize endpoint never answers one (section 3.1). No credentials.
const OAUTH_CORS = {
  links: [${quoted(plan.links)}],
  origins: [${quoted(plan.origins)}],
  allowedHeaders: [${quoted(plan.allowedHeaders)}],
${maxAgeLine(plan.maxAgeSeconds)}};
`;
}
