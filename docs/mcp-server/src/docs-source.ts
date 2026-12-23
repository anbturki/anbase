import type { Logger } from "@anbase/logger";
import { type DocPage, toPagesById } from "./docs-store";
import {
  createSearchIndex,
  type SearchIndex,
  type SearchIndexConfig,
} from "./search-index";
import { type DocSection, type SplitOptions, splitSections } from "./sections";
import type { DocsSourceKind, LayeredDocs } from "./sources";

export interface DocsSnapshot {
  pages: readonly DocPage[];
  pagesById: ReadonlyMap<string, DocPage>;
  sectionsById: ReadonlyMap<string, DocSection>;
  search: SearchIndex;
  /** The sources consulted, first wins. */
  order: readonly DocsSourceKind[];
}

export interface DocsSource {
  current(): Promise<DocsSnapshot>;
}

export interface DocsSourceOptions {
  sections?: SplitOptions;
  searchIndex: SearchIndexConfig;
}

function buildSnapshot(
  pages: readonly DocPage[],
  docs: LayeredDocs,
  options: DocsSourceOptions,
): DocsSnapshot {
  const sections = pages.flatMap((page) =>
    splitSections(page.id, page.content, options.sections),
  );
  return {
    pages,
    pagesById: toPagesById(pages),
    sectionsById: new Map(sections.map((section) => [section.id, section])),
    search: createSearchIndex(options.searchIndex, sections),
    order: docs.order,
  };
}

/**
 * Rebuilds whenever the sources' fingerprint changes. An MCP server process
 * outlives the docs it serves by days, and a boot-time snapshot means a
 * session is told an export does not exist long after it landed - a
 * confident wrong answer aimed squarely at the consult-the-docs-first habit.
 */
export function createDocsSource(
  docs: LayeredDocs,
  options: DocsSourceOptions,
  logger: Logger,
): DocsSource {
  let cached: { fingerprint: string; snapshot: DocsSnapshot } | undefined;
  let inFlight:
    | { fingerprint: string; snapshot: Promise<DocsSnapshot> }
    | undefined;

  async function rebuild(fingerprint: string): Promise<DocsSnapshot> {
    try {
      const snapshot = buildSnapshot(await docs.load(), docs, options);
      cached = { fingerprint, snapshot };
      return snapshot;
    } catch (error) {
      // A half-written file or a momentarily absent content dir must not take
      // every tool call down with it: serve the last good snapshot, and say so.
      if (cached === undefined) throw error;
      logger.error(
        { err: error },
        "docs reload failed; serving the last good snapshot",
      );
      return cached.snapshot;
    } finally {
      inFlight = undefined;
    }
  }

  return {
    async current(): Promise<DocsSnapshot> {
      const fingerprint = await docs.fingerprint();
      if (cached?.fingerprint === fingerprint) return cached.snapshot;
      if (inFlight?.fingerprint === fingerprint) return inFlight.snapshot;

      // Registered before the rebuild is awaited, so concurrent callers that
      // arrive during it join this one instead of each re-reading every file.
      const snapshot = rebuild(fingerprint);
      inFlight = { fingerprint, snapshot };
      return snapshot;
    },
  };
}
