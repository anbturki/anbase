import { createLogger } from "@anbase/logger";
import {
  createMcpServer,
  MCP_TRANSPORT,
  type McpServer,
  serve,
} from "@anbase/mcp/server";
import { type DocsConfig, docsConfigFromEnv } from "./config";
import { createDocsCatalog, type DocsCatalog } from "./docs-catalog";
import { registerDocsResources } from "./resources";
import { SERVER_INFO } from "./server-info";
import { registerGetPackageDocs } from "./tools/get-package-docs";
import { registerGetSection } from "./tools/get-section";
import { registerListPackages } from "./tools/list-packages";
import { registerRegistryTools } from "./tools/registry-items";
import { registerSearchDocs } from "./tools/search-docs";

// stdout carries the MCP protocol; a log line there would corrupt it.
const logger = createLogger({ name: "docs-mcp", destination: process.stderr });

function buildServer(config: DocsConfig, catalog: DocsCatalog): McpServer {
  const server = createMcpServer(SERVER_INFO);
  registerSearchDocs(server, logger, catalog, config.tools);
  registerGetSection(server, logger, catalog, config.tools);
  registerGetPackageDocs(server, logger, catalog, config.tools);
  registerListPackages(server, logger, catalog, config.tools);
  registerRegistryTools(server, logger, config.tools, {
    defaultProjectDir: config.catalog.defaultProjectDir,
  });
  registerDocsResources(server, catalog);
  return server;
}

async function main(): Promise<void> {
  const config = docsConfigFromEnv(process.env, process.cwd(), logger);
  const catalog = createDocsCatalog(config.catalog, logger);
  await serve(MCP_TRANSPORT.stdio, () => buildServer(config, catalog), {
    principal: "local",
  });
}

main().catch((error: unknown) => {
  logger.fatal({ err: error }, "docs-mcp server failed");
  process.exit(1);
});
