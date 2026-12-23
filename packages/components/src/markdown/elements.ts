import {
  createHeading,
  MarkdownCodeBlock,
  MarkdownImage,
  MarkdownInlineCode,
  MarkdownTable,
} from "./blocks";
import type { MarkdownComponents } from "./context";
import { MarkdownLink } from "./link";

export const MARKDOWN_COMPONENTS = {
  a: MarkdownLink,
  h1: createHeading(0),
  h2: createHeading(1),
  h3: createHeading(2),
  h4: createHeading(3),
  h5: createHeading(4),
  h6: createHeading(5),
  table: MarkdownTable,
  img: MarkdownImage,
  code: MarkdownCodeBlock,
  inlineCode: MarkdownInlineCode,
  blockquote: "blockquote",
  hr: "hr",
  li: "li",
  ol: "ol",
  strong: "strong",
  sub: "sub",
  sup: "sup",
  tbody: "tbody",
  td: "td",
  th: "th",
  thead: "thead",
  tr: "tr",
  ul: "ul",
} satisfies MarkdownComponents;
