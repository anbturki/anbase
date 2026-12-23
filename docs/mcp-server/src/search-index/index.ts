import type { DocSection } from "../sections";
import {
  createMiniSearchIndex,
  type MiniSearchIndexOptions,
} from "./adapters/minisearch";
import { MINISEARCH_INDEX, type SearchIndex } from "./search-index-port";

export * from "./search-index-port";

export type SearchIndexConfig = {
  kind: typeof MINISEARCH_INDEX;
} & MiniSearchIndexOptions;

export function createSearchIndex(
  config: SearchIndexConfig,
  sections: readonly DocSection[],
): SearchIndex {
  switch (config.kind) {
    case MINISEARCH_INDEX:
      return createMiniSearchIndex(sections, config);
  }
}
