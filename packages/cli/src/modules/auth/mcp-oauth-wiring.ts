import type { BuiltInModuleId } from "../../module-ids";
import { OAUTH_PROVIDER_PACKAGE } from "./better-auth";
import { AUTH_MCP_CLIENTS_FILE } from "./mcp-oauth-clients-source";
import type { McpOAuthPlan } from "./mcp-oauth-plan";
import { AUTH_MCP_FILE } from "./mcp-oauth-source";

/** auth observes it, so turning its same-origin proxy off is checked against mcpOAuth. */
export const CLIENT_MODULE_ID = "client" as const satisfies BuiltInModuleId;

const OAUTH_PROVIDER_CLIENT = "oauthProviderClient";

/** The lines auth.ts imports MCP OAuth's plugins and disabled paths with. */
export function mcpOAuthConfigImports(plan: McpOAuthPlan | null): string {
  if (plan === null) return "";
  const clients = AUTH_MCP_CLIENTS_FILE;
  return `import { ${AUTH_MCP_FILE.exported} } from "./${AUTH_MCP_FILE.file}";
import { ${clients.disabledPaths} } from "./${clients.file}";
`;
}

/** The entry auth.ts spreads into `plugins`. */
export function mcpOAuthPluginSpread(plan: McpOAuthPlan | null): string {
  if (plan === null) return "";
  return `    ...${AUTH_MCP_FILE.exported},\n`;
}

/** The lists auth.ts spreads into `disabledPaths`. */
export function mcpOAuthDisabledPathSpreads(
  plan: McpOAuthPlan | null,
): readonly string[] {
  if (plan === null) return [];
  return [AUTH_MCP_CLIENTS_FILE.disabledPaths];
}

export interface ClientPlugins {
  readonly imports: string;
  readonly calls: readonly string[];
}

/** The auth client's plugin that carries the signed authorization request from the page's address to better-auth. */
export function mcpOAuthClientPlugins(
  plan: McpOAuthPlan | null,
): ClientPlugins {
  if (plan === null) return { imports: "", calls: [] };
  return {
    imports: `import { ${OAUTH_PROVIDER_CLIENT} } from "${OAUTH_PROVIDER_PACKAGE}/client";\n`,
    calls: [OAUTH_PROVIDER_CLIENT],
  };
}
