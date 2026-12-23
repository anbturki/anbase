import type { Logger } from "@anbase/logger";
import { defineTool, TOOL_EFFECT } from "@anbase/mcp";
import type { McpServer } from "@anbase/mcp/server";
import { z } from "zod";
import type { ToolSettings } from "../config";
import type { DocsCatalog } from "../docs-catalog";
import { normalizePackageName } from "../docs-store";
import {
  boundedText,
  pageMeta,
  pageMetaShape,
  projectDirInput,
  sliceText,
} from "./shared";

export function registerGetPackageDocs(
  server: McpServer,
  logger: Logger,
  catalog: DocsCatalog,
  settings: ToolSettings,
): void {
  const inputSchema = z.object({
    name: boundedText(settings),
    offset: z.number().int().nonnegative().default(0),
    projectDir: projectDirInput(),
  });

  const outputSchema = z.discriminatedUnion("found", [
    z.object({
      found: z.literal(true),
      name: z.string(),
      area: z.string(),
      title: z.string(),
      description: z.string(),
      content: z.string(),
      truncated: z.boolean(),
      nextOffset: z.number().int().nonnegative().nullable(),
      ...pageMetaShape(),
    }),
    z.object({
      found: z.literal(false),
      name: z.string(),
    }),
  ]);

  defineTool(
    server,
    logger,
    {
      name: "get_package_docs",
      title: "Get anbase package docs",
      description: `Returns the documentation page for one ${settings.scope}/* package, by name (with or without the ${settings.scope}/ prefix), at the version the project has installed. Prefer search_docs then get_section: a page can take dozens of calls. Pages come in parts of up to ${settings.pageChars} characters; while "truncated" is true, call again with "offset" set to "nextOffset". A search hit's "offset" opens the page at that section.`,
      input: inputSchema,
      output: outputSchema,
      behaviour: { effect: TOOL_EFFECT.read },
    },
    async () => {},
    async ({ name, offset, projectDir }) => {
      const { pagesById } = await catalog.forProject(projectDir).current();
      const normalized = normalizePackageName(name, settings.scope);
      const page = pagesById.get(normalized);
      if (!page) {
        return { found: false as const, name };
      }
      return {
        found: true as const,
        name: normalized,
        area: page.area,
        title: page.title,
        description: page.description,
        ...sliceText(page.content, offset, settings.pageChars),
        ...pageMeta(page),
      };
    },
  );
}
