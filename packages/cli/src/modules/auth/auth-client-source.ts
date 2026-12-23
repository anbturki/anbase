import { API_URL_ENV, WEB_APP_URL_ENV } from "../paths";
import {
  ADMIN_CLIENT,
  CLIENT_EXTENSION_IMPORT,
  CLIENT_EXTENSION_SPREAD,
  clientPluginCall,
  ORGANIZATION_CLIENT,
} from "./access-wiring";
import { API_KEY_PACKAGE } from "./better-auth";
import type { AuthConfigOptions } from "./config-options";
import { enabledEmailPlugins } from "./email-plugins";
import { mcpOAuthClientPlugins } from "./mcp-oauth-wiring";
import { passkeyClientCalls, passkeyClientImport } from "./passkey-wiring";
import { includeIf } from "./source";

// Proxied, the browser calls /api/auth on its own origin and the client's
// rewrite forwards it, so the session cookie lands on the web host. Left
// unset, better-auth's client falls back to BETTER_AUTH_URL - the api origin -
// during SSR (dist/utils/url.mjs getBaseURL), so it is always set here.
function baseUrlSetup(options: AuthConfigOptions): string {
  if (!options.publishedLinks) return "";
  return `
function webOrigin(): string {
  if (typeof window !== "undefined") return window.location.origin;
  return process.env.${WEB_APP_URL_ENV} ?? "${options.urls.web}";
}
`;
}

function baseUrlField(options: AuthConfigOptions): string {
  if (options.publishedLinks) return "webOrigin()";
  return `process.env.${API_URL_ENV} ?? "${options.urls.api}"`;
}

const API_KEY_CLIENT = "apiKeyClient";

export function authClientSource(options: AuthConfigOptions): string {
  const { methods } = options;
  const names = enabledEmailPlugins(methods).map((plugin) => plugin.client);
  if (options.organizations !== null) names.push(ORGANIZATION_CLIENT);
  if (options.admin) names.push(ADMIN_CLIENT);
  const apiKeyImport = includeIf(
    options.apiKeys !== null,
    `import { ${API_KEY_CLIENT} } from "${API_KEY_PACKAGE}/client";\n`,
  );
  const pluginsImportLine = includeIf(
    names.length > 0,
    `import { ${names.join(", ")} } from "better-auth/client/plugins";\n`,
  );
  const oauth = mcpOAuthClientPlugins(options.mcpOAuth);
  const keyCalls =
    options.apiKeys === null ? names : [...names, API_KEY_CLIENT];
  const calls = [
    ...keyCalls,
    ...oauth.calls,
    ...passkeyClientCalls(options.passkey),
  ];
  const pluginCalls = [...calls.map(clientPluginCall), CLIENT_EXTENSION_SPREAD];
  const pluginsLine = `  plugins: [${pluginCalls.join(", ")}],\n`;

  return `${apiKeyImport}${passkeyClientImport(options.passkey)}${oauth.imports}${pluginsImportLine}import { createAuthClient } from "better-auth/react";
${CLIENT_EXTENSION_IMPORT}${baseUrlSetup(options)}
export const authClient = createAuthClient({
  baseURL: ${baseUrlField(options)},
${pluginsLine}});
`;
}
