import type { ProtectedResourceGuard } from "@anbase/auth";
import type { BetterAuthPlugin } from "better-auth";

export type Json = Record<string, unknown>;

export function pluginsOf(value: unknown): BetterAuthPlugin[] {
  if (!Array.isArray(value)) throw new Error("mcpOAuthPlugins is not a list");
  return value.filter(
    (plugin): plugin is BetterAuthPlugin =>
      typeof plugin === "object" && plugin !== null && "id" in plugin,
  );
}

export function isGuard(value: unknown): value is ProtectedResourceGuard {
  return (
    typeof value === "object" &&
    value !== null &&
    "authenticate" in value &&
    typeof value.authenticate === "function"
  );
}

// The rendered plugins arrive untyped, so the jwt plugin's server-only
// signJWT endpoint is found at run time.
export async function signJwt(api: object, payload: Json): Promise<string> {
  if (!("signJWT" in api) || typeof api.signJWT !== "function") {
    throw new Error("the jwt plugin is not loaded");
  }
  const result: unknown = await api.signJWT({ body: { payload } });
  if (typeof result !== "object" || result === null || !("token" in result)) {
    throw new Error("signJWT returned no token");
  }
  return String(result.token);
}

/** One empty table per model, keyed by its configured name as the memory adapter keys it. */
export function tablesFor(
  plugins: readonly BetterAuthPlugin[],
): Record<string, Json[]> {
  const models = ["user", "session", "account", "verification", "rateLimit"];
  for (const plugin of plugins) {
    for (const [key, table] of Object.entries(plugin.schema ?? {})) {
      models.push(table.modelName ?? key);
    }
  }
  return Object.fromEntries(models.map((model) => [model, []]));
}

export function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) throw new Error("expected a list of paths");
  return value.map(String);
}
