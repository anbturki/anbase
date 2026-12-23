import type { JSONContent } from "@tiptap/core";
import { exceedsMarkdownLimits, type MarkdownLimits } from "./markdown-limits";
import { NODE_TYPE } from "./node-types";
import { paragraph } from "./normalize-shape";
import { textToInline } from "./normalize-text";

const BLANK_LINES = /\n\s*\n/;
// Firefox reports a blown stack as `InternalError: too much recursion`, a
// non-standard class with no global to test with `instanceof`.
const INTERNAL_ERROR_NAME = "InternalError";

// Markdown as its own characters, one paragraph per blank-line block: nothing
// in it is read as syntax, so no mention or link can come out of it.
function literalDocument(markdown: string): JSONContent {
  const blocks = markdown.split(BLANK_LINES);
  const content = blocks.map((block) => paragraph(textToInline(block)));
  return { type: NODE_TYPE.doc, content };
}

function isStackOverflow(error: unknown): boolean {
  if (error instanceof RangeError) return true;
  return error instanceof Error && error.name === INTERNAL_ERROR_NAME;
}

// The limits keep known-costly input away from the parser; the catch remains
// for nesting shapes the pre-scan does not model that still overflow.
export function parseOrLiteral(
  markdown: string,
  limits: MarkdownLimits,
  parse: (markdown: string) => JSONContent,
): JSONContent {
  if (exceedsMarkdownLimits(markdown, limits)) return literalDocument(markdown);
  try {
    return parse(markdown);
  } catch (error) {
    if (!isStackOverflow(error)) throw error;
    return literalDocument(markdown);
  }
}
