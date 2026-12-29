import type { Options } from "minisearch";

export const DOCS_INDEX_PATH = "/docs-index.json";

export type PackageLine = {
  name: string;
  npm?: string;
  version?: string;
  area: string;
  text: string;
  path: string;
};

/** One heading of a Markdown page, and where it starts in that file. */
export type DocsSection = {
  id: number;
  path: string;
  package: string;
  heading: string;
  offset: number;
  text: string;
};

export type DocsIndex = { packages: PackageLine[]; search: string };

/** The build writes the index and the Worker loads it, with the same options. */
export const SEARCH_OPTIONS: Options<DocsSection> = {
  fields: ["package", "heading", "text"],
  storeFields: ["path", "package", "heading", "offset"],
  searchOptions: {
    boost: { package: 3, heading: 2 },
    prefix: true,
    fuzzy: 0.2,
  },
};
