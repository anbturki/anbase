import MiniSearch, { type SearchResult } from "minisearch";
import type { DocSection } from "../../sections";
import type { SearchIndex, SearchOptions } from "../search-index-port";

export interface MiniSearchIndexOptions {
  /** Edit distance allowed per term, as a fraction of its length. */
  fuzzy?: number;
  prefix?: boolean;
  /** How much a heading match outweighs a body match. */
  headingBoost?: number;
}

export const DEFAULT_MINISEARCH_OPTIONS = {
  fuzzy: 0.2,
  prefix: true,
  headingBoost: 2,
} as const satisfies Required<MiniSearchIndexOptions>;

export function createMiniSearchIndex(
  sections: readonly DocSection[],
  options: MiniSearchIndexOptions = {},
): SearchIndex {
  const settings = { ...DEFAULT_MINISEARCH_OPTIONS, ...options };
  const index = new MiniSearch<DocSection>({
    fields: ["heading", "content"],
    storeFields: ["pageId"],
  });
  index.addAll([...sections]);

  return {
    search(query: string, { limit, pageId }: SearchOptions): string[] {
      const filter =
        pageId === undefined
          ? undefined
          : (hit: SearchResult) => hit.pageId === pageId;
      const hits = index.search(query, {
        prefix: settings.prefix,
        fuzzy: settings.fuzzy,
        boost: { heading: settings.headingBoost },
        filter,
      });
      return hits.slice(0, limit).map((hit) => String(hit.id));
    },
  };
}
