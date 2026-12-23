import type { Logger } from "@anbase/logger";
import { defineTool, TOOL_EFFECT } from "@anbase/mcp";
import type { McpServer } from "@anbase/mcp/server";
import { z } from "zod";
import type { ToolSettings } from "../config";
import type { DocsCatalog } from "../docs-catalog";
import { normalizePackageName } from "../docs-store";
import { HEADING_PATH_SEPARATOR, SECTION_MIN_LEVEL } from "../sections";
import {
  boundedText,
  pageMeta,
  pageMetaShape,
  projectDirInput,
} from "./shared";

const ELLIPSIS = "...";

function buildSnippet(content: string, query: string, radius: number): string {
  const lowerContent = content.toLowerCase();
  const queryWords = query.toLowerCase().split(/\s+/).filter(Boolean);

  let matchIndex = -1;
  for (const word of queryWords) {
    const found = lowerContent.indexOf(word);
    if (found !== -1 && (matchIndex === -1 || found < matchIndex)) {
      matchIndex = found;
    }
  }

  if (matchIndex === -1) {
    return content
      .slice(0, radius * 2)
      .replace(/\s+/g, " ")
      .trim();
  }

  const start = Math.max(0, matchIndex - radius);
  const end = Math.min(content.length, matchIndex + radius);
  const prefix = start > 0 ? ELLIPSIS : "";
  const suffix = end < content.length ? ELLIPSIS : "";
  return `${prefix}${content.slice(start, end).replace(/\s+/g, " ").trim()}${suffix}`;
}

function headingLevels(maxLevel: number): string {
  const marks = [];
  for (let level = SECTION_MIN_LEVEL; level <= maxLevel; level += 1) {
    marks.push("#".repeat(level));
  }
  return marks.join(", ");
}

export function registerSearchDocs(
  server: McpServer,
  logger: Logger,
  catalog: DocsCatalog,
  settings: ToolSettings,
): void {
  const inputSchema = z.object({
    query: boundedText(settings),
    package: boundedText(settings)
      .optional()
      .describe(
        `Only this package's sections (with or without ${settings.scope}/).`,
      ),
    limit: z
      .number()
      .int()
      .min(1)
      .max(settings.maxResults)
      .default(settings.maxResults),
    projectDir: projectDirInput(),
  });

  const outputSchema = z.object({
    results: z.array(
      z.object({
        sectionId: z.string(),
        package: z.string(),
        section: z.string(),
        snippet: z.string(),
        offset: z.number().int().nonnegative(),
        ...pageMetaShape(),
      }),
    ),
  });

  defineTool(
    server,
    logger,
    {
      name: "search_docs",
      title: "Search anbase docs",
      description: `Start here: search the ${settings.scope}/* documentation for the versions the project has installed and get back the matching sections, split at ${headingLevels(settings.sectionMaxLevel)} headings ("Parent${HEADING_PATH_SEPARATOR}Child"), each with a snippet, its sectionId, the version it describes and its offset in the page. Read a hit whole with get_section(sectionId); get_package_docs and list_packages cost far more.`,
      input: inputSchema,
      output: outputSchema,
      behaviour: { effect: TOOL_EFFECT.read },
    },
    async () => {},
    async ({ query, package: packageName, limit, projectDir }) => {
      const { search, sectionsById, pagesById } = await catalog
        .forProject(projectDir)
        .current();
      const pageId =
        packageName === undefined
          ? undefined
          : normalizePackageName(packageName, settings.scope);
      const results = search
        .search(query, { limit, pageId })
        .flatMap((sectionId) => {
          const section = sectionsById.get(sectionId);
          const page = section && pagesById.get(section.pageId);
          if (section === undefined || page === undefined) return [];
          return [
            {
              sectionId,
              package: page.title,
              section: section.heading,
              snippet: buildSnippet(
                section.content,
                query,
                settings.snippetRadius,
              ),
              offset: section.offset,
              ...pageMeta(page),
            },
          ];
        });
      return { results };
    },
  );
}
