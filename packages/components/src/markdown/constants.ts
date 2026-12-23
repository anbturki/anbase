import type { StreamdownProps } from "streamdown";
import { DEFAULT_CODE_BLOCK_COPY_LABEL } from "../code-block";
import { DEFAULT_NEW_TAB_HINT } from "../external-link";
import { DEFAULT_MARKDOWN_LIMITS } from "../markdown-limits";

export type MarkdownHealOptions = NonNullable<StreamdownProps["remend"]>;

export const MARKDOWN_BLOCK_POLICY = {
  textOnly: "text-only",
  remove: "remove",
} as const;
export const MARKDOWN_BLOCK_POLICIES = [
  MARKDOWN_BLOCK_POLICY.textOnly,
  MARKDOWN_BLOCK_POLICY.remove,
] as const;
export type MarkdownBlockPolicy = (typeof MARKDOWN_BLOCK_POLICIES)[number];

export const MARKDOWN_NEW_TAB_TARGET = "_blank";
export const MARKDOWN_LINK_TARGETS = [
  MARKDOWN_NEW_TAB_TARGET,
  "_self",
  "_parent",
  "_top",
] as const;
export type MarkdownLinkTarget = (typeof MARKDOWN_LINK_TARGETS)[number];

export const MARKDOWN_DIRECTIONS = ["auto", "ltr", "rtl"] as const;
export type MarkdownDirection = (typeof MARKDOWN_DIRECTIONS)[number];
export const MARKDOWN_AUTO_DIRECTION = "auto" satisfies MarkdownDirection;

export const MARKDOWN_DEEPEST_HEADING = "h6";
export const MARKDOWN_HEADING_TAGS = [
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  MARKDOWN_DEEPEST_HEADING,
] as const;
export type MarkdownHeadingTag = (typeof MARKDOWN_HEADING_TAGS)[number];

export const MARKDOWN_ANY_ORIGIN = "*";
export const MARKDOWN_WEB_PROTOCOLS = ["http", "https"] as const;
export const MARKDOWN_IMAGE_PROTOCOLS = MARKDOWN_WEB_PROTOCOLS;
// Never allowed as an image source, whatever `imageProtocols` says.
export const MARKDOWN_BLOCKED_IMAGE_PROTOCOLS = ["data"] as const;

export interface MarkdownLabels {
  copyCode: string;
  newTabHint: string;
  confirmTitle: string;
  confirmDescription: (url: string) => string;
  confirmOpen: string;
  confirmCancel: string;
  footnotes: string;
  footnoteBack: string;
  table: (index: number) => string;
}

export const DEFAULT_MARKDOWN_LABELS: MarkdownLabels = {
  copyCode: DEFAULT_CODE_BLOCK_COPY_LABEL,
  newTabHint: DEFAULT_NEW_TAB_HINT,
  confirmTitle: "Open external link?",
  confirmDescription: (url) => url,
  confirmOpen: "Open link",
  confirmCancel: "Cancel",
  footnotes: "Footnotes",
  footnoteBack: "Back to reference",
  table: (index) => `Table ${index}`,
};

export const DEFAULT_MARKDOWN = {
  streaming: false,
  heal: { linkMode: "text-only" },
  gfm: true,
  linkProtocols: [...MARKDOWN_WEB_PROTOCOLS, "mailto"],
  linkOrigins: [MARKDOWN_ANY_ORIGIN],
  relativeLinks: false,
  linkTarget: MARKDOWN_NEW_TAB_TARGET,
  linkRel: "noopener noreferrer nofollow",
  blockedLinks: MARKDOWN_BLOCK_POLICY.textOnly,
  imageOrigins: [],
  imageProtocols: MARKDOWN_IMAGE_PROTOCOLS,
  blockedImages: MARKDOWN_BLOCK_POLICY.textOnly,
  confirmExternalLinks: false,
  headingOffset: 0,
  dir: MARKDOWN_AUTO_DIRECTION,
  // Each instance appends its own id, so footnotes in two messages on one
  // page never share an id.
  idPrefix: "user-content-",
  linkComponent: "a",
  limits: DEFAULT_MARKDOWN_LIMITS,
} as const satisfies Record<string, unknown> & {
  heal: MarkdownHealOptions;
  linkTarget: MarkdownLinkTarget;
  blockedLinks: MarkdownBlockPolicy;
  blockedImages: MarkdownBlockPolicy;
  dir: MarkdownDirection;
};
