import {
  type AdvancedIndex,
  createSearchAPI,
} from "fumadocs-core/search/server";
import { ENTRIES } from "@/lib/packages";
import { OVERVIEW } from "@/lib/rehype-compact";
import { source } from "@/lib/source";
import { type Topic, topicsOf } from "@/lib/topics";

/** The start of each paragraph finds it; all of it would triple the download. */
const SEARCHED = 160;

type Page = (typeof source)["$inferPage"];

function topicIndex(page: Page, name: string, topic: Topic): AdvancedIndex {
  const { contents } = page.data.structuredData;
  const headings = topic.headings.map(({ id, title }) => ({
    id,
    content: title,
  }));
  const ids = new Set([topic.id, ...topic.parts]);
  return {
    id: topic.href,
    url: topic.href,
    title: topic.title,
    breadcrumbs: [name],
    structuredData: {
      headings,
      contents: contents
        .filter(({ heading }) => ids.has(heading ?? OVERVIEW))
        .map(({ heading, content }) => ({
          heading: headings.find(({ id }) => id === heading)?.id,
          content: content.slice(0, SEARCHED),
        })),
    },
  };
}

// The dialog lists the packages themselves by name.
const indexes = source.getPages().flatMap((page) => {
  const entry = ENTRIES.find(({ href }) => href === page.url);
  if (!entry) return [];
  return topicsOf(page).map((topic) => topicIndex(page, entry.name, topic));
});

// The export has no server: the browser downloads this index and searches it.
export const revalidate = false;
export const { staticGET: GET } = createSearchAPI("advanced", {
  indexes,
  // Search ranks by relevance; the sort index would add a quarter to the download.
  sort: { enabled: false },
});
