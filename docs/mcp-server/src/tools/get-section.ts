import type { Logger } from "@anbase/logger";
import { defineTool, TOOL_EFFECT } from "@anbase/mcp";
import type { McpServer } from "@anbase/mcp/server";
import { z } from "zod";
import type { ToolSettings } from "../config";
import type { DocsCatalog } from "../docs-catalog";
import {
  boundedText,
  pageMeta,
  pageMetaShape,
  projectDirInput,
  sliceText,
} from "./shared";

export function registerGetSection(
  server: McpServer,
  logger: Logger,
  catalog: DocsCatalog,
  settings: ToolSettings,
): void {
  const inputSchema = z.object({
    sectionId: boundedText(settings).describe(
      'A search_docs hit\'s sectionId, e.g. "cli#commands".',
    ),
    offset: z.number().int().nonnegative().default(0),
    projectDir: projectDirInput(),
  });

  const outputSchema = z.discriminatedUnion("found", [
    z.object({
      found: z.literal(true),
      sectionId: z.string(),
      package: z.string(),
      section: z.string(),
      pageOffset: z.number().int().nonnegative(),
      content: z.string(),
      truncated: z.boolean(),
      nextOffset: z.number().int().nonnegative().nullable(),
      ...pageMetaShape(),
    }),
    z.object({
      found: z.literal(false),
      sectionId: z.string(),
    }),
  ]);

  defineTool(
    server,
    logger,
    {
      name: "get_section",
      title: "Get one anbase docs section",
      description: `Returns one section of a ${settings.scope}/* docs page by the sectionId search_docs returned, without its sub-sections (they are sections of their own). Up to ${settings.pageChars} characters at a time; while "truncated" is true, call again with "offset" set to "nextOffset". "pageOffset" is where the section starts in get_package_docs.`,
      input: inputSchema,
      output: outputSchema,
      behaviour: { effect: TOOL_EFFECT.read },
    },
    async () => {},
    async ({ sectionId, offset, projectDir }) => {
      const { sectionsById, pagesById } = await catalog
        .forProject(projectDir)
        .current();
      const section = sectionsById.get(sectionId);
      const page = section && pagesById.get(section.pageId);
      if (section === undefined || page === undefined) {
        return { found: false as const, sectionId };
      }
      return {
        found: true as const,
        sectionId,
        package: page.title,
        section: section.heading,
        pageOffset: section.offset,
        ...sliceText(section.content, offset, settings.pageChars),
        ...pageMeta(page),
      };
    },
  );
}
