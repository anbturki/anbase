import { splitSections } from "@anbase/docs-mcp/sections";
import MiniSearch from "minisearch";
import {
  type DocsIndex,
  type DocsSection,
  SEARCH_OPTIONS,
} from "@/lib/docs-index";
import { topicMarkdown } from "@/lib/markdown";
import { AREAS, findPackage } from "@/lib/packages";
import { OVERVIEW } from "@/lib/rehype-compact";
import { docsRoute } from "@/lib/shared";
import { source } from "@/lib/source";
import { topicsOf } from "@/lib/topics";

export const revalidate = false;

/** The start of a section finds it. The whole of it is in the page. */
const SEARCHED = 600;

const docsPath = (href: string) => href.slice(docsRoute.length + 1);

async function sectionsOf(name: string, href: string) {
  const page = source.getPage(docsPath(href).split("/"));
  if (!page) return [];
  const topics = topicsOf(page).map(async (topic) => {
    const path = docsPath(topic.href);
    const markdown = await topicMarkdown(page, topic);
    const sections = splitSections(path, markdown);
    // Above the first heading there is only the title, except in an overview.
    const titled = topic.id === OVERVIEW ? sections : sections.slice(1);
    return titled.map((section) => ({
      path,
      package: name,
      heading: section.heading,
      offset: section.offset,
      text: section.content.slice(0, SEARCHED),
    }));
  });
  return (await Promise.all(topics)).flat();
}

export async function GET() {
  const entries = AREAS.flatMap((area) =>
    area.entries.map((entry) => ({ ...entry, area: area.name })),
  );
  const packages = entries.map(({ id, name, text, href, area }) => {
    const pkg = findPackage(id);
    return {
      name,
      npm: pkg && `@anbase/${id}`,
      version: pkg?.version,
      area,
      text,
      path: docsPath(href),
    };
  });
  const found = await Promise.all(
    entries.map(({ name, href }) => sectionsOf(name, href)),
  );
  const search = new MiniSearch<DocsSection>(SEARCH_OPTIONS);
  search.addAll(found.flat().map((section, id) => ({ id, ...section })));

  const index: DocsIndex = { packages, search: JSON.stringify(search) };
  return Response.json(index);
}
