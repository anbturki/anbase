import type { JSONContent } from "@tiptap/core";
import { BLOCK_KIND } from "./constants";
import { NODE_TYPE } from "./node-types";
import type { Children, WalkContext } from "./normalize-node";
import type { RawNode } from "./normalize-read";
import { asBlocks, asListItems } from "./normalize-shape";

const DEFAULT_LIST_START = 1;
// CommonMark 0.31.2 section 5.2: an ordered list marker has at most nine
// digits, so a larger start would be written as a paragraph.
const MAX_LIST_START = 999_999_999;

function isListStart(start: unknown): start is number {
  if (typeof start !== "number" || !Number.isInteger(start)) return false;
  return start >= DEFAULT_LIST_START;
}

// Tiptap writes each item's number as `start - 1 + index`, so a start that is
// not a whole number of at least 1 comes out as `NaN.` or `-2.`.
function listStart(start: unknown): number {
  if (!isListStart(start)) return DEFAULT_LIST_START;
  return Math.min(start, MAX_LIST_START);
}

function orderedAttrs(attrs: RawNode["attrs"]): RawNode["attrs"] {
  if (attrs?.start === undefined) return attrs;
  return { ...attrs, start: listStart(attrs.start) };
}

function ownAttrs(node: RawNode): RawNode["attrs"] {
  if (node.type === NODE_TYPE.bulletList) return node.attrs;
  return orderedAttrs(node.attrs);
}

export function list(
  node: RawNode,
  context: WalkContext,
  children: Children,
): JSONContent[] {
  const isBullet = node.type === NODE_TYPE.bulletList;
  const own = isBullet ? BLOCK_KIND.bulletList : BLOCK_KIND.orderedList;
  const other = isBullet ? BLOCK_KIND.orderedList : BLOCK_KIND.bulletList;
  const items = children(node);
  if (!context.blocks.has(own) && !context.blocks.has(other)) {
    return asBlocks(items, context.schema);
  }
  const type = context.blocks.has(own) ? own : other;
  const attrs = type === own ? ownAttrs(node) : undefined;
  const content = asListItems(items, context.schema);
  return content.length ? [{ type, attrs, content }] : [];
}
