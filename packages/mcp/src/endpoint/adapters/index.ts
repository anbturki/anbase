/** The ways an endpoint is served; a new host adds one file here and one entry. */
export const MCP_ENDPOINT_ADAPTERS = [
  "fetch-handler",
  "elysia-plugin",
] as const;
export type McpEndpointAdapter = (typeof MCP_ENDPOINT_ADAPTERS)[number];
