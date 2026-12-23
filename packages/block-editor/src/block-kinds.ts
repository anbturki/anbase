export const BLOCK_KIND = {
  paragraph: "paragraph",
  heading1: "heading1",
  heading2: "heading2",
  heading3: "heading3",
  bulletList: "bulletList",
  orderedList: "orderedList",
  blockquote: "blockquote",
  codeBlock: "codeBlock",
  divider: "divider",
} as const;
export const BLOCK_KINDS = [
  BLOCK_KIND.paragraph,
  BLOCK_KIND.heading1,
  BLOCK_KIND.heading2,
  BLOCK_KIND.heading3,
  BLOCK_KIND.bulletList,
  BLOCK_KIND.orderedList,
  BLOCK_KIND.blockquote,
  BLOCK_KIND.codeBlock,
  BLOCK_KIND.divider,
] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];

export const HEADING_LEVELS = {
  [BLOCK_KIND.heading1]: 1,
  [BLOCK_KIND.heading2]: 2,
  [BLOCK_KIND.heading3]: 3,
} as const;
export const HEADING_KINDS = [
  BLOCK_KIND.heading1,
  BLOCK_KIND.heading2,
  BLOCK_KIND.heading3,
] as const;
export type HeadingKind = (typeof HEADING_KINDS)[number];
export type HeadingLevel = (typeof HEADING_LEVELS)[HeadingKind];

export const INLINE_MARK = {
  bold: "bold",
  italic: "italic",
  strike: "strike",
  code: "code",
  link: "link",
} as const;
export const INLINE_MARKS = [
  INLINE_MARK.bold,
  INLINE_MARK.italic,
  INLINE_MARK.strike,
  INLINE_MARK.code,
  INLINE_MARK.link,
] as const;
export type InlineMark = (typeof INLINE_MARKS)[number];
