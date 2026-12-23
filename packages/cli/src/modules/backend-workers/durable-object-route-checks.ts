import type { Manifest } from "@anbase/scaffold";
import { AUTH_MODULE_ID } from "../auth/files";
import { MCP_OAUTH_DEFAULTS } from "../auth/mcp-oauth-answers";
import { generatedMountCollision, isRoutePath } from "../backend/health";
import {
  DURABLE_OBJECT_ROUTE_AUTH,
  DURABLE_OBJECT_ROUTE_AUTH_VALUES,
  type DurableObjectRouteAuth,
  type DurableObjectSpec,
} from "./durable-object-kinds";
import type { BindingOptions } from "./durable-object-options";

// auth's answer turning on its MCP OAuth authorization server.
const MCP_OAUTH_ANSWER =
  "mcpOAuth" as const satisfies keyof typeof MCP_OAUTH_DEFAULTS;

/** Each prefix is a lowercase path outside generated mounts, and none is inside another. */
export function checkRoutes(
  label: string,
  routes: BindingOptions,
  manifest: Manifest | undefined,
): void {
  const prefixes = [...routes.overrides.values()];
  for (const prefix of prefixes) {
    const collision = isRoutePath(prefix)
      ? generatedMountCollision(prefix, manifest)
      : "it is not a lowercase path of letters, digits, ., _ and - segments";
    if (collision !== undefined) {
      throw new Error(`${label}: durableObjectRoutes ${prefix}: ${collision}.`);
    }
    const nested = prefixes.some(
      (other) => other !== prefix && prefix.startsWith(`${other}/`),
    );
    const repeated = prefixes.indexOf(prefix) !== prefixes.lastIndexOf(prefix);
    if (nested || repeated) {
      throw new Error(
        `${label}: durableObjectRoutes ${prefix} overlaps another route; give each its own prefix.`,
      );
    }
  }
}

// The generated routes call the auth module's better-auth instance, or the
// MCP guard it generates with auth.mcpOAuth.
function routeAuthRequirement(
  auth: DurableObjectRouteAuth,
  manifest: Manifest | undefined,
): string | undefined {
  const authModule = manifest?.modules[AUTH_MODULE_ID];
  if (auth === DURABLE_OBJECT_ROUTE_AUTH.session && authModule === undefined) {
    return "needs the auth module (anbase add auth)";
  }
  const mcpOn = authModule?.answers?.[MCP_OAUTH_ANSWER] === true;
  if (auth === DURABLE_OBJECT_ROUTE_AUTH.mcpToken && !mcpOn) {
    return `needs auth.${MCP_OAUTH_ANSWER}`;
  }
  return undefined;
}

const MCP_SCOPES_ANSWER =
  "mcpScopes" as const satisfies keyof typeof MCP_OAUTH_DEFAULTS;

// Each scope a route requires must be one MCP clients can be granted.
function checkRouteScopes(
  label: string,
  scopes: readonly string[],
  manifest: Manifest | undefined,
): void {
  const recorded =
    manifest?.modules[AUTH_MODULE_ID]?.answers?.[MCP_SCOPES_ANSWER];
  const granted = String(recorded ?? MCP_OAUTH_DEFAULTS.mcpScopes).split(",");
  const unknown = scopes.filter((scope) => !granted.includes(scope));
  if (unknown.length) {
    throw new Error(
      `${label}: durableObjectRouteScopes names ${unknown.join(", ")}, which auth.${MCP_SCOPES_ANSWER} (${granted.join(", ")}) does not list.`,
    );
  }
}

export function checkRouteAuth(
  label: string,
  objects: readonly DurableObjectSpec[],
  manifest: Manifest | undefined,
  routeScopes: readonly string[] | undefined,
): void {
  const tokenRoutes = objects.some(
    ({ route }) => route?.auth === DURABLE_OBJECT_ROUTE_AUTH.mcpToken,
  );
  if (tokenRoutes && routeScopes !== undefined) {
    checkRouteScopes(label, routeScopes, manifest);
  }
  for (const { binding, route } of objects) {
    if (route === undefined) continue;
    const missing = routeAuthRequirement(route.auth, manifest);
    if (missing === undefined) continue;
    throw new Error(
      `${label}: durableObjectRouteAuth ${route.auth} on ${binding}'s route ${missing}; add it first, or pass --answer ${label}.durableObjectRouteAuth=${binding}=<another of ${DURABLE_OBJECT_ROUTE_AUTH_VALUES.join(", ")}>.`,
    );
  }
}
