export const SEARCH_INDEX_KINDS = ["minisearch"] as const;
export type SearchIndexKind = (typeof SEARCH_INDEX_KINDS)[number];

export const MINISEARCH_INDEX = "minisearch" satisfies SearchIndexKind;

export interface SearchOptions {
  limit: number;
  /** Only sections of this page. */
  pageId?: string;
}

export interface SearchIndex {
  /** Section ids, best match first. */
  search(query: string, options: SearchOptions): string[];
}
