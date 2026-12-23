import { createLogger } from "@anbase/logger";
import {
  createMcpServer,
  MCP_TRANSPORT,
  type McpServer,
  serve,
} from "@anbase/mcp/server";
import { registerGeneratePackage } from "./tools/generate-package";

// import.meta.dir, not process.cwd(): MCP clients launch this server from
// their own working directory, not from within this package - mirrors
// docs/mcp-server/src/server.ts's CONTENT_DIR resolution.
const REPO_ROOT = process.env.ANBASE_REPO_ROOT ?? `${import.meta.dir}/../../..`;

// stdout carries the MCP protocol; a log line there would corrupt it.
const logger = createLogger({
  name: "generator-mcp",
  destination: process.stderr,
});

function buildServer(): McpServer {
  const server = createMcpServer({
    name: "anbase-generator",
    version: "0.1.0",
  });
  registerGeneratePackage(server, logger, REPO_ROOT);
  return server;
}

serve(MCP_TRANSPORT.stdio, buildServer, { principal: "local" }).catch(
  (error: unknown) => {
    logger.fatal({ err: error }, "generator-mcp server failed");
    process.exit(1);
  },
);
