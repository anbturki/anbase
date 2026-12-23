import { NotFoundError } from "@anbase/errors";
import { MCP_ENDPOINT_DEFAULTS } from "../defaults";
import type { McpEndpoint } from "../endpoint";

export interface McpFetchHandlerOptions {
  /** The path the endpoint answers on. Default: `MCP_ENDPOINT_DEFAULTS.path`. */
  path?: string;
  /** The answer for any other path. Default: 404 `not_found`. */
  notFound?: (request: Request) => Response | Promise<Response>;
}

/** A module Worker's (or Bun's, Deno's) `fetch` export. */
export interface McpFetchHandler {
  fetch: (request: Request) => Promise<Response>;
}

function notFoundResponse(): Response {
  const error = new NotFoundError();
  return Response.json(
    { error: { code: error.code, message: error.message } },
    { status: error.status },
  );
}

/**
 * Serves the endpoint as a web-standard fetch handler, on one path. No
 * Node-only API: it runs on Cloudflare Workers as it is
 * (`export default mcpFetchHandler(endpoint)`).
 */
export function mcpFetchHandler(
  endpoint: McpEndpoint,
  options: McpFetchHandlerOptions = {},
): McpFetchHandler {
  const path = options.path ?? MCP_ENDPOINT_DEFAULTS.path;
  const notFound = options.notFound ?? notFoundResponse;
  return {
    async fetch(request) {
      if (new URL(request.url).pathname !== path) return notFound(request);
      return endpoint.fetch(request);
    },
  };
}
