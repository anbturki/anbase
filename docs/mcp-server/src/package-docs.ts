import { PACKAGE_PAGE_KIND } from "./doc-page-kind";
import { splitFrontMatter } from "./front-matter";
import { lineAt, type SplitOptions, splitSections } from "./sections";

/**
 * The docs every `@anbase/*` tarball ships, read from `node_modules` by the
 * docs MCP and by agents directly. The build writes them; nothing else may
 * change their names or front matter keys without changing this module.
 */
export const PACKAGE_DOCS_DIR = "dist/docs";

export const PACKAGE_DOCS_FILES = {
  index: "index.md",
  llms: "llms.txt",
  llmsFull: "llms-full.txt",
} as const;

export type PackageDocsFile =
  (typeof PACKAGE_DOCS_FILES)[keyof typeof PACKAGE_DOCS_FILES];

export interface PackageDocsInput {
  /** The package name, e.g. `@anbase/auth`. */
  name: string;
  version: string;
  description: string;
  /** The package skill's SKILL.md, front matter included (it is dropped). */
  skill: string;
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function yamlSingleQuoted(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

function frontMatter(input: PackageDocsInput): string {
  return [
    "---",
    `package: ${yamlSingleQuoted(input.name)}`,
    `version: ${yamlSingleQuoted(input.version)}`,
    `title: ${yamlSingleQuoted(input.name)}`,
    `description: ${yamlSingleQuoted(oneLine(input.description))}`,
    `kind: ${PACKAGE_PAGE_KIND}`,
    "---",
    "",
  ].join("\n");
}

function sectionList(
  index: string,
  bodyStart: number,
  options: SplitOptions,
): string[] {
  const body = index.slice(bodyStart);
  const firstBodyLine = lineAt(index, bodyStart);
  return splitSections("index", body, options).map((section) => {
    const from = firstBodyLine + lineAt(body, section.offset) - 1;
    const to = firstBodyLine + lineAt(body, Math.max(section.end - 1, 0)) - 1;
    return `- [${section.heading}](${PACKAGE_DOCS_FILES.index}): lines ${from}-${to}`;
  });
}

function llmsIndex(
  input: PackageDocsInput,
  index: string,
  bodyStart: number,
  options: SplitOptions,
): string {
  const lineCount = lineAt(index, index.length - 1);
  return [
    `# ${input.name}`,
    "",
    `> ${oneLine(input.description)}`,
    "",
    `Documentation for ${input.name} ${input.version}, the version installed next to this file. Read one section of ${PACKAGE_DOCS_FILES.index} by its line range below, or the whole file.`,
    "",
    "## Docs",
    "",
    `- [${input.name} reference](${PACKAGE_DOCS_FILES.index}): ${lineCount} lines, with front matter naming the version`,
    "",
    "## Sections",
    "",
    ...sectionList(index, bodyStart, options),
    "",
    "## Optional",
    "",
    `- [Everything in one file](${PACKAGE_DOCS_FILES.llmsFull}): the reference without front matter`,
    "",
  ].join("\n");
}

/** The files `dist/docs/` holds, keyed by file name. */
export function renderPackageDocs(
  input: PackageDocsInput,
  options: SplitOptions = {},
): Record<PackageDocsFile, string> {
  const body = `${splitFrontMatter(input.skill).body.trim()}\n`;
  const head = frontMatter(input);
  const index = `${head}\n${body}`;
  const bodyStart = head.length + 1;
  const files: Record<PackageDocsFile, string> = {
    [PACKAGE_DOCS_FILES.index]: index,
    [PACKAGE_DOCS_FILES.llms]: llmsIndex(input, index, bodyStart, options),
    [PACKAGE_DOCS_FILES.llmsFull]: body,
  };
  return files;
}
