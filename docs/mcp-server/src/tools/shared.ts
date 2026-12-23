import { z } from "zod";
import { PROJECT_DIR_CHAIN, type ToolSettings } from "../config";
import type { DocPage } from "../docs-store";
import { DOCS_SOURCE_KINDS, describeSources } from "../sources";

/** Linux's PATH_MAX, the longest projectDir a call may pass. */
const PATH_MAX_CHARS = 4096;

const HIGH_SURROGATE_START = 0xd800;
const HIGH_SURROGATE_END = 0xdbff;

export function boundedText(settings: ToolSettings) {
  return z.string().min(1).max(settings.inputMaxChars);
}

export function projectDirInput() {
  return z
    .string()
    .min(1)
    .max(PATH_MAX_CHARS)
    .optional()
    .describe(
      `Directory whose installed package versions the docs must match: the project root, or the workspace member you are editing (e.g. /work/app/apps/backend) for exactly the version its code imports. Defaults to ${PROJECT_DIR_CHAIN}.`,
    );
}

export function pageMetaShape() {
  return {
    version: z
      .string()
      .nullable()
      .describe("The package version these docs describe; null for a guide."),
    source: z
      .enum(DOCS_SOURCE_KINDS)
      .describe(
        `Where the page came from. ${describeSources(DOCS_SOURCE_KINDS)}.`,
      ),
    installedVersion: z
      .string()
      .optional()
      .describe(
        "Set when the project installs another version whose tarball ships no docs: these docs describe `version`, not this one.",
      ),
    otherVersions: z
      .array(z.string())
      .optional()
      .describe("Other versions found in the project tree."),
  };
}

export type PageMeta = Pick<
  DocPage,
  "version" | "source" | "installedVersion" | "otherVersions"
>;

export function pageMeta(page: DocPage): PageMeta {
  return {
    version: page.version,
    source: page.source,
    installedVersion: page.installedVersion,
    otherVersions: page.otherVersions,
  };
}

export interface Slice {
  content: string;
  truncated: boolean;
  nextOffset: number | null;
}

function endsInsidePair(text: string, end: number): boolean {
  const code = text.charCodeAt(end - 1);
  return code >= HIGH_SURROGATE_START && code <= HIGH_SURROGATE_END;
}

/** Up to `pageChars` characters from `offset`, never splitting a surrogate pair. */
export function sliceText(
  text: string,
  offset: number,
  pageChars: number,
): Slice {
  const limit = offset + pageChars;
  const backsOff = endsInsidePair(text, limit) && limit - 1 > offset;
  const end = backsOff ? limit - 1 : limit;
  const truncated = end < text.length;
  return {
    content: text.slice(offset, end),
    truncated,
    nextOffset: truncated ? end : null,
  };
}
