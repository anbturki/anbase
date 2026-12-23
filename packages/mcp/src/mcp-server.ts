import { McpServer } from "@modelcontextprotocol/server";

export interface McpServerInfo {
  name: string;
  version: string;
  /** Sent to the client at connect time: how to use the server's tools, cheapest first. */
  instructions?: string;
}

export function createMcpServer(info: McpServerInfo): McpServer {
  return new McpServer(
    { name: info.name, version: info.version },
    { instructions: info.instructions },
  );
}
