import type { Logger } from "@anbase/logger";
import { z } from "zod";
import type { DocsCatalogConfig } from "./docs-catalog";
import { MINISEARCH_INDEX, SEARCH_INDEX_KINDS } from "./search-index";
import { DEFAULT_SECTION_MAX_LEVEL, SECTION_MIN_LEVEL } from "./sections";
import {
  DEFAULT_SOURCE_ORDER,
  DOCS_SOURCE_KINDS,
  DOCS_SOURCES,
  type DocsSourceKind,
  type Env,
} from "./sources";

const MAX_HEADING_LEVEL = 6;
const LIST_SEPARATOR = ",";
const MEBIBYTE = 1024 * 1024;
const SCOPE_RE = /^@[a-z0-9-~][a-z0-9-._~]*$/;

/** Every default the server runs with; each has an environment override. */
export const DOCS_DEFAULTS = {
  sources: DEFAULT_SOURCE_ORDER,
  scope: "@anbase",
  sectionMaxLevel: DEFAULT_SECTION_MAX_LEVEL,
  maxProjects: 8,
  searchIndex: MINISEARCH_INDEX,
  pageChars: 4000,
  maxResults: 10,
  snippetRadius: 200,
  inputMaxChars: 512,
  maxDocBytes: 4 * MEBIBYTE,
} as const;

/** How the default project is chosen, as tool descriptions state it. */
export const PROJECT_DIR_CHAIN =
  "ANBASE_DOCS_PROJECT_DIR, else CLAUDE_PROJECT_DIR, else the server's working directory";

/** The resolved values tools validate and describe themselves with. */
export interface ToolSettings {
  sources: readonly DocsSourceKind[];
  scope: string;
  sectionMaxLevel: number;
  pageChars: number;
  maxResults: number;
  snippetRadius: number;
  inputMaxChars: number;
}

export interface DocsConfig {
  catalog: DocsCatalogConfig;
  tools: ToolSettings;
}

const positiveInt = z.coerce.number().int().min(1);

const sourceList = z
  .string()
  .transform((value) => value.split(LIST_SEPARATOR).map((kind) => kind.trim()))
  .pipe(z.array(z.enum(DOCS_SOURCE_KINDS)).min(1));

const envSchema = z.object({
  ANBASE_DOCS_PROJECT_DIR: z.string().min(1).optional(),
  // Claude Code sets it on every stdio server it starts, to the session's
  // project root (code.claude.com/docs/en/mcp).
  CLAUDE_PROJECT_DIR: z.string().min(1).optional(),
  ANBASE_DOCS_SOURCES: sourceList.optional(),
  ANBASE_DOCS_SCOPE: z.string().regex(SCOPE_RE).optional(),
  ANBASE_DOCS_SECTION_DEPTH: z.coerce
    .number()
    .int()
    .min(SECTION_MIN_LEVEL)
    .max(MAX_HEADING_LEVEL)
    .optional(),
  ANBASE_DOCS_MAX_PROJECTS: positiveInt.optional(),
  ANBASE_DOCS_SEARCH_INDEX: z.enum(SEARCH_INDEX_KINDS).optional(),
  ANBASE_DOCS_PAGE_CHARS: positiveInt.optional(),
  ANBASE_DOCS_MAX_RESULTS: positiveInt.optional(),
  ANBASE_DOCS_SNIPPET_RADIUS: positiveInt.optional(),
  ANBASE_DOCS_INPUT_MAX_CHARS: positiveInt.optional(),
  ANBASE_DOCS_MAX_DOC_BYTES: positiveInt.optional(),
});

/** The server's configuration from its environment, over `DOCS_DEFAULTS`. */
export function docsConfigFromEnv(
  env: Env,
  cwd: string,
  logger: Logger,
): DocsConfig {
  const parsed = envSchema.parse(env);
  const sources = parsed.ANBASE_DOCS_SOURCES ?? DOCS_DEFAULTS.sources;
  const scope = parsed.ANBASE_DOCS_SCOPE ?? DOCS_DEFAULTS.scope;
  const sectionMaxLevel =
    parsed.ANBASE_DOCS_SECTION_DEPTH ?? DOCS_DEFAULTS.sectionMaxLevel;
  const maxDocBytes =
    parsed.ANBASE_DOCS_MAX_DOC_BYTES ?? DOCS_DEFAULTS.maxDocBytes;
  const context = { env, scope, maxDocBytes, logger };

  return {
    catalog: {
      sources: sources.map((kind) => DOCS_SOURCES[kind].resolve(context)),
      defaultProjectDir:
        parsed.ANBASE_DOCS_PROJECT_DIR ?? parsed.CLAUDE_PROJECT_DIR ?? cwd,
      sections: { maxLevel: sectionMaxLevel },
      maxProjects: parsed.ANBASE_DOCS_MAX_PROJECTS ?? DOCS_DEFAULTS.maxProjects,
      searchIndex: {
        kind: parsed.ANBASE_DOCS_SEARCH_INDEX ?? DOCS_DEFAULTS.searchIndex,
      },
    },
    tools: {
      sources,
      scope,
      sectionMaxLevel,
      pageChars: parsed.ANBASE_DOCS_PAGE_CHARS ?? DOCS_DEFAULTS.pageChars,
      maxResults: parsed.ANBASE_DOCS_MAX_RESULTS ?? DOCS_DEFAULTS.maxResults,
      snippetRadius:
        parsed.ANBASE_DOCS_SNIPPET_RADIUS ?? DOCS_DEFAULTS.snippetRadius,
      inputMaxChars:
        parsed.ANBASE_DOCS_INPUT_MAX_CHARS ?? DOCS_DEFAULTS.inputMaxChars,
    },
  };
}
