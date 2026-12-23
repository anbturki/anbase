import {
  MCP_CLIENT_MANAGEMENT,
  MCP_CLIENT_REGISTRATION,
} from "./mcp-oauth-answers";
import { CLIENT_MANAGEMENT_PATHS, FORWARDED } from "./mcp-oauth-links";
import type { McpOAuthPlan } from "./mcp-oauth-plan";
import { quotedList } from "./source";

export const AUTH_MCP_CLIENTS_FILE = {
  file: "auth-mcp-clients",
  exported: "mcpClientRules",
  disabledPaths: "MCP_OAUTH_DISABLED_PATHS",
  actions: "MCP_CLIENT_ACTIONS",
} as const;

// @better-auth/oauth-provider's clientPrivileges actions (OAuthOptions).
const READ_ACTIONS = ["read", "list"] as const;
const OWNER_ACTIONS = ["create", "update", "rotate", "delete"] as const;

export function registers(plan: McpOAuthPlan): boolean {
  return plan.registration === MCP_CLIENT_REGISTRATION.dcr;
}

function managesClients(plan: McpOAuthPlan): boolean {
  return plan.clientManagement === MCP_CLIENT_MANAGEMENT.owner;
}

// Laid out as the project's biome formats it, so an unedited file stays
// equal to what anbase generated.
const LINE_WIDTH = 80;

function listConstant(head: string, items: readonly string[]): string {
  const inline = `${head} = [${quotedList(items)}];`;
  if (inline.length <= LINE_WIDTH) return inline;
  const lines = items.map((item) => `  "${item}",\n`).join("");
  return `${head} = [\n${lines}];`;
}

function disabledPaths(plan: McpOAuthPlan): readonly string[] {
  if (managesClients(plan)) return [];
  return Object.values(CLIENT_MANAGEMENT_PATHS);
}

function clientActions(plan: McpOAuthPlan): readonly string[] {
  if (!managesClients(plan)) return READ_ACTIONS;
  return [...READ_ACTIONS, ...OWNER_ACTIONS];
}

/** apps/backend/src/lib/auth-mcp-clients.ts: who may register and change OAuth clients, and to which redirect URIs. */
export function authMcpClientsSource(plan: McpOAuthPlan): string {
  return `import { LOOPBACK_HOSTS } from "@anbase/auth";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";

// better-auth lets any signed-in user create, update, rotate the secret of
// and delete OAuth clients unless clientPrivileges refuses; these routes
// answer 404 when listed in auth.ts's disabledPaths.
${listConstant(`export const ${AUTH_MCP_CLIENTS_FILE.disabledPaths}: readonly string[]`, disabledPaths(plan))}

/** The clientPrivileges actions a signed-in user may take on the clients they own. */
${listConstant(`export const ${AUTH_MCP_CLIENTS_FILE.actions}: readonly string[]`, clientActions(plan))}

const REGISTER_PATH = "${FORWARDED.oauthRegister}";
const CLIENT_WRITE_PATHS: readonly string[] = [
  REGISTER_PATH,
  "${CLIENT_MANAGEMENT_PATHS.create}",
  "${CLIENT_MANAGEMENT_PATHS.update}",
];
const PUBLIC_CLIENT_AUTH = "none";
// URIs a client's metadata names that the answer or the user is sent to.
const URI_FIELDS: readonly string[] = [
  "redirect_uris",
  "post_logout_redirect_uris",
];
// Back-channel logout makes the server POST to a URL the client chose (an
// outbound request anyone who registers can aim); MCP clients do not use it.
const REFUSED_FIELDS: readonly string[] = [
  "backchannel_logout_uri",
  "backchannel_logout_session_required",
];

// Origins a client's redirect URIs may use; empty keeps better-auth's own
// rules. A loopback entry matches any port (RFC 8252 section 7.3).
${listConstant("const REDIRECT_ORIGINS: readonly string[]", plan.redirectOrigins)}

function field(value: unknown, name: string): unknown {
  if (typeof value !== "object" || value === null) return undefined;
  return Object.hasOwn(value, name) ? Reflect.get(value, name) : undefined;
}

// update-client stores the metadata under \`update\`; register and
// create-client take it at the top. Both places are read on every path, so
// a value in the place a route ignores can never stand in for the other.
function metadataOf(body: unknown): unknown[] {
  return [body, field(body, "update")];
}

function uris(metadata: unknown[]): unknown[] {
  return metadata.flatMap((entry) =>
    URI_FIELDS.flatMap((name) => {
      const value = field(entry, name);
      if (value === undefined) return [];
      return Array.isArray(value) ? value : [value];
    }),
  );
}

function namesRefused(metadata: unknown[]): boolean {
  return metadata.some((entry) =>
    REFUSED_FIELDS.some((name) => field(entry, name) !== undefined),
  );
}

function allowedRedirect(uri: unknown): boolean {
  if (!REDIRECT_ORIGINS.length) return true;
  if (typeof uri !== "string" || !URL.canParse(uri)) return false;
  const url = new URL(uri);
  if (REDIRECT_ORIGINS.includes(url.origin)) return true;
  const anyPort = \`\${url.protocol}//\${url.hostname}\`;
  return (
    LOOPBACK_HOSTS.includes(url.hostname) && REDIRECT_ORIGINS.includes(anyPort)
  );
}

function refusal(error: string, description: string): APIError {
  return new APIError("BAD_REQUEST", { error, error_description: description });
}

/** Registration takes public clients only (RFC 7591 defaults to a client secret); every client write keeps to REDIRECT_ORIGINS and names no back-channel logout. */
export const ${AUTH_MCP_CLIENTS_FILE.exported} = {
  id: "mcp-oauth-client-rules",
  hooks: {
    before: [
      {
        matcher: (ctx) => CLIENT_WRITE_PATHS.includes(ctx.path ?? ""),
        handler: createAuthMiddleware(async (ctx) => {
          const method = field(ctx.body, "token_endpoint_auth_method");
          if (ctx.path === REGISTER_PATH && method !== PUBLIC_CLIENT_AUTH) {
            throw refusal(
              "invalid_client_metadata",
              "Registration takes public clients only: token_endpoint_auth_method none.",
            );
          }
          const metadata = metadataOf(ctx.body);
          if (namesRefused(metadata)) {
            throw refusal(
              "invalid_client_metadata",
              "Back-channel logout is not supported.",
            );
          }
          if (uris(metadata).every(allowedRedirect)) return;
          throw refusal(
            "invalid_redirect_uri",
            "A redirect URI uses an origin this server does not accept.",
          );
        }),
      },
    ],
  },
} satisfies BetterAuthPlugin;
`;
}
