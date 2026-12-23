import type { Logger } from "@anbase/logger";
import { defineTool, TOOL_EFFECT } from "@anbase/mcp";
import type { McpServer } from "@anbase/mcp/server";
import { z } from "zod";
import type { ToolSettings } from "../config";
import type { DocsCatalog } from "../docs-catalog";
import { PACKAGE_PAGE_KIND } from "../docs-store";
import { DOCS_SOURCE_KINDS } from "../sources";
import { pageMeta, pageMetaShape, projectDirInput } from "./shared";

export function registerListPackages(
  server: McpServer,
  logger: Logger,
  catalog: DocsCatalog,
  settings: ToolSettings,
): void {
  const inputSchema = z.object({ projectDir: projectDirInput() });

  const outputSchema = z.object({
    sources: z.array(z.enum(DOCS_SOURCE_KINDS)),
    packages: z.array(
      z.object({
        name: z.string(),
        area: z.string(),
        description: z.string(),
        ...pageMetaShape(),
      }),
    ),
  });

  defineTool(
    server,
    logger,
    {
      name: "list_packages",
      title: "List anbase packages",
      description: `Lists every ${settings.scope}/* package with documentation, one line each, with the version each page describes and the source it came from (sources are consulted in this order: ${settings.sources.join(", ")}). For browsing the catalog only: prefer search_docs when you know what you are looking for.`,
      input: inputSchema,
      output: outputSchema,
      behaviour: { effect: TOOL_EFFECT.read },
    },
    async () => {},
    async ({ projectDir }) => {
      const { pages, order } = await catalog.forProject(projectDir).current();
      return {
        sources: order,
        packages: pages
          .filter((page) => page.kind === PACKAGE_PAGE_KIND)
          .map((page) => ({
            name: page.title,
            area: page.area,
            description: page.description,
            ...pageMeta(page),
          })),
      };
    },
  );
}
