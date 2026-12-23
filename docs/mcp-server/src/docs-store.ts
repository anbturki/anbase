import { basename, dirname } from "node:path";
import { parse } from "yaml";
import { DOC_PAGE_KINDS, type DocPageKind } from "./doc-page-kind";
import { splitFrontMatter } from "./front-matter";
import type { DocsSourceKind } from "./sources/docs-source-port";

export {
  DOC_PAGE_KINDS,
  type DocPageKind,
  PACKAGE_PAGE_KIND,
} from "./doc-page-kind";

export interface DocPage {
  id: string;
  area: string;
  kind: DocPageKind;
  title: string;
  description: string;
  content: string;
  /** The package version the page describes; null for a guide. */
  version: string | null;
  source: DocsSourceKind;
  /**
   * The version the project has installed, when the page comes from another
   * source because the installed tarball ships no docs.
   */
  installedVersion?: string;
  /** Other versions found in the project tree. */
  otherVersions?: string[];
}

export interface FrontMatterFields {
  kind: DocPageKind;
  title: string;
  description: string;
}

export const CONTENT_GLOB = "**/*.mdx";
/** A package name without its scope (`@anbase/auth` -> `auth`), the page id. */
export function normalizePackageName(name: string, scope: string): string {
  const prefix = `${scope}/`;
  return name.startsWith(prefix) ? name.slice(prefix.length) : name;
}

function parseKind(value: unknown, id: string): DocPageKind {
  if (
    typeof value === "string" &&
    (DOC_PAGE_KINDS as readonly string[]).includes(value)
  ) {
    return value as DocPageKind;
  }
  throw new Error(
    `doc page "${id}" has a missing or invalid "kind" frontmatter field: ${value}`,
  );
}

// Own keys only: a `__proto__` key the parser turned into a prototype must
// not supply `kind` or `title`.
function frontMatterData(matter: string): Record<string, unknown> {
  const parsed: unknown = parse(matter);
  const isMapping =
    typeof parsed === "object" && parsed !== null && !Array.isArray(parsed);
  if (!isMapping) {
    return {};
  }
  return { ...parsed };
}

/** Front matter and body of one Markdown page, refusing a page with no valid `kind`. */
export function readPage(
  raw: string,
  id: string,
): FrontMatterFields & { content: string } {
  const { matter, body } = splitFrontMatter(raw);
  const data = frontMatterData(matter);
  return {
    kind: parseKind(data.kind, id),
    title: typeof data.title === "string" ? data.title : id,
    description: typeof data.description === "string" ? data.description : "",
    content: body.trim(),
  };
}

export async function loadDocPages(
  contentDir: string,
  source: DocsSourceKind,
  versionOf: (id: string) => Promise<string | null> = async () => null,
): Promise<DocPage[]> {
  const glob = new Bun.Glob(CONTENT_GLOB);
  const pages: DocPage[] = [];

  for await (const filePath of glob.scan({ cwd: contentDir, absolute: true })) {
    const id = basename(filePath, ".mdx");
    const page = readPage(await Bun.file(filePath).text(), id);
    pages.push({
      id,
      area: basename(dirname(filePath)),
      ...page,
      version: await versionOf(id),
      source,
    });
  }

  return pages;
}

export function toPagesById(
  pages: readonly DocPage[],
): ReadonlyMap<string, DocPage> {
  return new Map(pages.map((page) => [page.id, page]));
}
