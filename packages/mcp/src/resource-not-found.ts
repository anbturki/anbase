import { ResourceNotFoundError } from "@modelcontextprotocol/server";

export { ResourceNotFoundError } from "@modelcontextprotocol/server";

/**
 * A `resources/read` miss as MCP 2026-07-28 gives it: JSON-RPC -32602 with
 * `data` exactly `{ uri }`. Clients on the 2.x SDK rebuild it as a
 * `ResourceNotFoundError` only while `data` holds nothing else, so anything
 * more a caller should know goes in `message`.
 */
export function resourceNotFound(
  uri: string,
  message?: string,
): ResourceNotFoundError {
  return new ResourceNotFoundError(uri, message);
}
