import { NotFoundError } from "@anbase/errors";
import { createLogger } from "@anbase/logger";
import { TOOL_EFFECT } from "@anbase/mcp";
import { createMcpEndpoint, mcpTool } from "@anbase/mcp/http";
import MiniSearch from "minisearch";
import { z } from "zod";
import {
  DOCS_INDEX_PATH,
  type DocsIndex,
  type DocsSection,
  SEARCH_OPTIONS,
} from "../lib/docs-index";
import { docsContentRoute, liveSite, markdownFile } from "../lib/shared";

export type Assets = { fetch(request: Request | URL): Promise<Response> };

const PART_CHARS = 20_000;
const QUERY_CHARS = 200;
const HITS = { default: 8, max: 20 } as const;
const DOCS_PATH = /^[a-z0-9-]+(\/[a-z0-9-]+){1,2}$/;

const READER = "reader";
const READS = { effect: TOOL_EFFECT.read } as const;

const urlOf = (path: string) => `${liveSite}${markdownFile(`/docs/${path}`)}`;

/** Takes what a caller has at hand: a path, or the address of the page. */
const docsPath = z
  .string()
  .max(300)
  .transform((value) =>
    value
      .replace(/^https?:\/\/[^/]+/, "")
      .replace(/[#?].*$/, "")
      .replace(/^\/?(docs\/)?/, "")
      .replace(/(\.md|\/)$/, ""),
  )
  .pipe(z.string().regex(DOCS_PATH));

function loadOnce(assets: Assets) {
  async function load() {
    const file = await assets.fetch(new URL(DOCS_INDEX_PATH, liveSite));
    if (!file.ok) throw new Error(`docs index answered ${file.status}`);
    const { packages, search }: DocsIndex = await file.json();
    const index = MiniSearch.loadJSON<DocsSection>(search, SEARCH_OPTIONS);
    return { packages, index };
  }

  let loading: ReturnType<typeof load> | undefined;
  return () => {
    loading ??= load().catch((error: unknown) => {
      loading = undefined;
      throw error;
    });
    return loading;
  };
}

function docsTools(assets: Assets) {
  const docs = loadOnce(assets);

  const listPackages = mcpTool(
    {
      name: "list_packages",
      title: "List anbase packages",
      description:
        "Every @anbase/* package and CLI module with its version, one line on what it does, and the path read_docs takes.",
      input: z.object({}),
      output: z.object({
        packages: z.array(
          z.object({
            name: z.string(),
            npm: z.string().optional(),
            version: z.string().optional(),
            area: z.string(),
            text: z.string(),
            path: z.string(),
          }),
        ),
      }),
      behaviour: READS,
    },
    async () => ({ packages: (await docs()).packages }),
  );

  const searchDocs = mcpTool(
    {
      name: "search_docs",
      title: "Search the anbase docs",
      description:
        "Finds sections of the anbase docs by words. Pass a hit's path and offset to read_docs to read it.",
      input: z.object({
        query: z.string().min(1).max(QUERY_CHARS),
        limit: z.number().int().min(1).max(HITS.max).default(HITS.default),
      }),
      output: z.object({
        hits: z.array(
          z.object({
            package: z.string(),
            heading: z.string(),
            path: z.string(),
            offset: z.number(),
            url: z.string(),
          }),
        ),
      }),
      behaviour: READS,
    },
    async ({ query, limit }) => {
      const { index } = await docs();
      const hits = index.search(query).slice(0, limit);
      return {
        hits: hits.map((hit) => ({
          package: String(hit.package),
          heading: String(hit.heading),
          path: String(hit.path),
          offset: Number(hit.offset),
          url: urlOf(hit.path),
        })),
      };
    },
  );

  const readDocs = mcpTool(
    {
      name: "read_docs",
      title: "Read an anbase docs page",
      description: `Returns a docs page as Markdown. "data/cache" is a whole package, which starts with a list of its sections; "data/cache/usage" is one section. A page comes in parts of ${PART_CHARS} characters: while nextOffset is set, call again with it as offset.`,
      input: z.object({
        path: docsPath.describe(
          'A path from list_packages or search_docs, such as "data/cache/usage", or the address of the page.',
        ),
        offset: z.number().int().nonnegative().default(0),
      }),
      output: z.object({
        path: z.string(),
        url: z.string(),
        content: z.string(),
        nextOffset: z.number().nullable(),
      }),
      behaviour: READS,
    },
    async ({ path, offset }) => {
      const file = await assets.fetch(
        new URL(`${docsContentRoute}/${path}/content.md`, liveSite),
      );
      if (!file.ok) {
        throw new NotFoundError(
          `No page at "${path}". Find one with search_docs or list_packages.`,
        );
      }
      const text = await file.text();
      const end = offset + PART_CHARS;
      return {
        path,
        url: urlOf(path),
        content: text.slice(offset, end),
        nextOffset: end < text.length ? end : null,
      };
    },
  );

  return [searchDocs, readDocs, listPackages];
}

export function docsEndpoint(assets: Assets) {
  const tools = docsTools(assets);
  return createMcpEndpoint<typeof READER>({
    info: {
      name: "anbase-docs",
      version: "1.0.0",
      instructions:
        "The documentation of anbase, a full-stack TypeScript framework for coding agents. Search first, then read the section you need. These docs describe the latest release: in a project that has anbase installed, `bunx anbase mcp` serves the docs of the installed versions.",
    },
    // The docs are public, so any site and any client may read them.
    authenticate: () => READER,
    checkOrigin: () => undefined,
    tools: () => tools,
    logger: createLogger({ name: "docs-mcp" }),
  });
}
