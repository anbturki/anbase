import type { JSONContent } from "@tiptap/core";
import type { Schema } from "@tiptap/pm/model";
import { INLINE_NODE_TYPES, NODE_TYPE, OWNED_NODE_TYPES } from "./node-types";

const HARD_BREAK: JSONContent = { type: NODE_TYPE.hardBreak };

export function isInline(node: JSONContent, schema: Schema | undefined) {
  const type = node.type ?? "";
  if (INLINE_NODE_TYPES.has(type)) return true;
  if (OWNED_NODE_TYPES.has(type)) return false;
  return schema?.nodes[type]?.isInline ?? false;
}

export function sameMarks(left: JSONContent, right: JSONContent): boolean {
  return JSON.stringify(left.marks ?? []) === JSON.stringify(right.marks ?? []);
}

function mergeText(nodes: readonly JSONContent[]): JSONContent[] {
  const merged: JSONContent[] = [];
  for (const node of nodes) {
    const previous = merged.at(-1);
    const mergeable =
      previous?.type === NODE_TYPE.text &&
      node.type === NODE_TYPE.text &&
      sameMarks(previous, node);
    if (mergeable) {
      merged[merged.length - 1] = {
        ...previous,
        text: `${previous.text ?? ""}${node.text ?? ""}`,
      };
    } else {
      merged.push(node);
    }
  }
  return merged;
}

export function paragraph(inline: readonly JSONContent[]): JSONContent {
  const content = mergeText(inline);
  return content.length
    ? { type: NODE_TYPE.paragraph, content }
    : { type: NODE_TYPE.paragraph };
}

// A block where only inline content fits (a paragraph holding a list) keeps
// its text: each nested block becomes a line.
export function asInline(
  nodes: readonly JSONContent[],
  schema: Schema | undefined,
): JSONContent[] {
  const inline: JSONContent[] = [];
  let afterBlock = false;
  for (const node of nodes) {
    const isBlock = !isInline(node, schema);
    const needsBreak = inline.length > 0 && (isBlock || afterBlock);
    if (needsBreak) inline.push(HARD_BREAK);
    const parts = isBlock ? asInline(node.content ?? [], schema) : [node];
    for (const part of parts) inline.push(part);
    afterBlock = isBlock;
  }
  return mergeText(inline);
}

// Inline runs where blocks belong are wrapped in a paragraph; a list item
// outside a list gives up its blocks.
export function asBlocks(
  nodes: readonly JSONContent[],
  schema: Schema | undefined,
): JSONContent[] {
  const blocks: JSONContent[] = [];
  let run: JSONContent[] = [];
  const flush = () => {
    if (run.length) blocks.push(paragraph(run));
    run = [];
  };
  for (const node of nodes) {
    if (isInline(node, schema)) {
      run.push(node);
      continue;
    }
    flush();
    const unwrapped =
      node.type === NODE_TYPE.listItem
        ? asBlocks(node.content ?? [], schema)
        : [node];
    for (const block of unwrapped) blocks.push(block);
  }
  flush();
  return blocks;
}

// Tiptap's list item content is `paragraph block*`.
function listItem(
  attrs: JSONContent["attrs"],
  content: readonly JSONContent[],
  schema: Schema | undefined,
): JSONContent {
  const blocks = asBlocks(content, schema);
  if (blocks[0]?.type !== NODE_TYPE.paragraph) blocks.unshift(paragraph([]));
  return { type: NODE_TYPE.listItem, attrs, content: blocks };
}

export function asListItems(
  nodes: readonly JSONContent[],
  schema: Schema | undefined,
): JSONContent[] {
  const items: JSONContent[] = [];
  let run: JSONContent[] = [];
  const flush = () => {
    if (run.length) items.push(listItem(undefined, run, schema));
    run = [];
  };
  for (const node of nodes) {
    if (node.type !== NODE_TYPE.listItem) {
      run.push(node);
      continue;
    }
    flush();
    items.push(listItem(node.attrs, node.content ?? [], schema));
  }
  flush();
  return items;
}
