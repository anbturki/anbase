import { Elysia } from "elysia";
import { MCP_ENDPOINT_DEFAULTS } from "../defaults";
import type { McpEndpoint } from "../endpoint";

export interface McpElysiaPluginOptions {
  /** The route the endpoint answers on, every method. Default: `MCP_ENDPOINT_DEFAULTS.path`. */
  path?: string;
  /** Elysia deduplicates plugins by name. Default: `anbase-mcp:<path>`. */
  name?: string;
}

/**
 * Mounts the endpoint on an Elysia app. The body is left unparsed
 * (`parse: "none"`), since the SDK reads the request itself.
 */
export function mcpElysiaPlugin(
  endpoint: McpEndpoint,
  options: McpElysiaPluginOptions = {},
) {
  const path = options.path ?? MCP_ENDPOINT_DEFAULTS.path;
  const name = options.name ?? `${MCP_ENDPOINT_DEFAULTS.pluginName}:${path}`;
  return new Elysia({ name }).all(
    path,
    ({ request }) => endpoint.fetch(request),
    { parse: "none" },
  );
}
