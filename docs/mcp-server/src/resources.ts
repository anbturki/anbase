import { type McpServer, resourceNotFound } from "@anbase/mcp/server";
import { ResourceTemplate } from "@modelcontextprotocol/server";
import type { DocsCatalog } from "./docs-catalog";
import type { DocPage } from "./docs-store";

export const DOCS_URI_SCHEME = "anbase-docs";
const MARKDOWN = "text/markdown";

export function pageUri(pageId: string): string {
  return `${DOCS_URI_SCHEME}://pages/${pageId}`;
}

function versionLine(page: DocPage): string {
  const version = page.version ?? "unversioned";
  return `${page.title} ${version} (${page.source})`;
}

function notFound(uri: URL): Error {
  return resourceNotFound(
    uri.href,
    `Resource ${uri.href} not found. List anbase-docs://pages resources, or use the search_docs tool.`,
  );
}

function variable(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

/**
 * Pages and sections of the default project's docs as resources, for a client
 * that attaches docs rather than calling tools. Tools take a `projectDir`;
 * resources always read the default project.
 */
export function registerDocsResources(
  server: McpServer,
  catalog: DocsCatalog,
): void {
  const current = () => catalog.forProject().current();

  server.registerResource(
    "anbase-docs-page",
    new ResourceTemplate(`${DOCS_URI_SCHEME}://pages/{pageId}`, {
      list: async () => {
        const { pages } = await current();
        return {
          resources: pages.map((page) => ({
            uri: pageUri(page.id),
            name: page.id,
            title: versionLine(page),
            description: page.description,
            mimeType: MARKDOWN,
            size: page.content.length,
          })),
        };
      },
    }),
    {
      title: "anbase docs page",
      description:
        "A whole @anbase/* docs page at the version the project has installed. Pages run to hundreds of KB: prefer a section resource or the search_docs tool.",
      mimeType: MARKDOWN,
    },
    async (uri, variables) => {
      const { pagesById } = await current();
      const page = pagesById.get(variable(variables.pageId));
      if (page === undefined) throw notFound(uri);
      return {
        contents: [{ uri: uri.href, mimeType: MARKDOWN, text: page.content }],
      };
    },
  );

  server.registerResource(
    "anbase-docs-section",
    new ResourceTemplate(`${DOCS_URI_SCHEME}://pages/{pageId}/sections/{key}`, {
      list: undefined,
    }),
    {
      title: "anbase docs section",
      description:
        "One section of a @anbase/* docs page, the key being the part of a search_docs sectionId after #.",
      mimeType: MARKDOWN,
    },
    async (uri, variables) => {
      const { sectionsById } = await current();
      const id = `${variable(variables.pageId)}#${variable(variables.key)}`;
      const section = sectionsById.get(id);
      if (section === undefined) throw notFound(uri);
      return {
        contents: [
          { uri: uri.href, mimeType: MARKDOWN, text: section.content },
        ],
      };
    },
  );
}
