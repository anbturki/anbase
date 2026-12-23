import { INLINE_MARKS } from "./constants";
import { MENTION_NODE_NAME } from "./mention-node";

export const NODE_TYPE = {
  doc: "doc",
  paragraph: "paragraph",
  text: "text",
  hardBreak: "hardBreak",
  heading: "heading",
  bulletList: "bulletList",
  orderedList: "orderedList",
  listItem: "listItem",
  blockquote: "blockquote",
  codeBlock: "codeBlock",
  horizontalRule: "horizontalRule",
  mention: MENTION_NODE_NAME,
} as const;

export const OWNED_NODE_TYPES: ReadonlySet<string> = new Set(
  Object.values(NODE_TYPE),
);
export const OWNED_MARK_TYPES: ReadonlySet<string> = new Set(INLINE_MARKS);

export const INLINE_NODE_TYPES: ReadonlySet<string> = new Set([
  NODE_TYPE.text,
  NODE_TYPE.hardBreak,
  NODE_TYPE.mention,
]);
