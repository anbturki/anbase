import type { JSONContent } from "@tiptap/core";
import { BLOCK_KIND, type BlockKind, CODE_LANGUAGE_PATTERN } from "./constants";
import { NODE_TYPE } from "./node-types";
import { normalizeCustom } from "./normalize-custom";
import { list } from "./normalize-list";
import { cleanMarks, type MarkContext } from "./normalize-marks";
import { type RawNode, readNode } from "./normalize-read";
import { asBlocks, asInline, paragraph } from "./normalize-shape";
import {
  mentionLabelText,
  plainText,
  type TextContext,
  textToInline,
  validMention,
} from "./normalize-text";

export interface WalkContext extends MarkContext, TextContext {
  blocks: ReadonlySet<BlockKind>;
  levels: readonly number[];
  maxDepth: number;
}

export type Children = (node: RawNode) => JSONContent[];

function nearestLevel(level: unknown, levels: readonly number[]): number {
  const wanted = typeof level === "number" ? level : 1;
  const atOrAbove = levels.filter((allowed) => allowed <= wanted);
  return atOrAbove.at(-1) ?? levels[0] ?? wanted;
}

function textNode(text: string, node: RawNode, context: WalkContext) {
  if (text === "") return [];
  const marks = cleanMarks(node.marks, context);
  return [{ type: NODE_TYPE.text, text, marks }];
}

function mention(node: RawNode, context: WalkContext): JSONContent[] {
  if (validMention(node) === null) {
    return textNode(mentionLabelText(node, context.sources), node, context);
  }
  const marks = cleanMarks(node.marks, context);
  return [{ type: NODE_TYPE.mention, attrs: node.attrs, marks }];
}

function heading(node: RawNode, context: WalkContext, children: Children) {
  const content = asInline(children(node), context.schema);
  if (!context.levels.length) return [paragraph(content)];
  const level = nearestLevel(node.attrs?.level, context.levels);
  return [{ type: node.type, attrs: { ...node.attrs, level }, content }];
}

function container(node: RawNode, context: WalkContext, children: Children) {
  const content = asBlocks(children(node), context.schema);
  if (!content.length) content.push(paragraph([]));
  return [{ type: node.type, attrs: node.attrs, content }];
}

function isSafeLanguage(language: unknown): boolean {
  if (language === undefined || language === null) return true;
  return typeof language === "string" && CODE_LANGUAGE_PATTERN.test(language);
}

function codeBlockAttrs(attrs: RawNode["attrs"]): RawNode["attrs"] {
  if (isSafeLanguage(attrs?.language)) return attrs;
  return { ...attrs, language: null };
}

function codeBlock(node: RawNode, context: WalkContext): JSONContent[] {
  const text = plainText(
    { type: NODE_TYPE.doc, content: node.content },
    context,
  );
  if (!context.blocks.has(BLOCK_KIND.codeBlock)) {
    return [paragraph(textToInline(text))];
  }
  const content = text === "" ? undefined : [{ type: NODE_TYPE.text, text }];
  return [{ type: node.type, attrs: codeBlockAttrs(node.attrs), content }];
}

function owned(
  node: RawNode,
  context: WalkContext,
  children: Children,
): JSONContent[] | null {
  switch (node.type) {
    case NODE_TYPE.text:
      return textNode(node.text ?? "", node, context);
    case NODE_TYPE.mention:
      return mention(node, context);
    case NODE_TYPE.hardBreak:
      return [{ type: node.type, marks: cleanMarks(node.marks, context) }];
    case NODE_TYPE.paragraph:
      return [paragraph(asInline(children(node), context.schema))];
    case NODE_TYPE.heading:
      return heading(node, context, children);
    case NODE_TYPE.bulletList:
    case NODE_TYPE.orderedList:
      return list(node, context, children);
    case NODE_TYPE.listItem:
      return [{ type: node.type, attrs: node.attrs, content: children(node) }];
    case NODE_TYPE.blockquote:
      return context.blocks.has(BLOCK_KIND.blockquote)
        ? container(node, context, children)
        : children(node);
    case NODE_TYPE.codeBlock:
      return codeBlock(node, context);
    case NODE_TYPE.horizontalRule:
      return context.blocks.has(BLOCK_KIND.divider)
        ? [{ type: node.type }]
        : [];
    case NODE_TYPE.doc:
      return children(node);
    default:
      return null;
  }
}

export function normalizeNode(
  value: unknown,
  context: WalkContext,
  depth: number,
): JSONContent[] {
  const node = readNode(value);
  if (node === null) return [];
  if (depth > context.maxDepth) {
    return textToInline(plainText(value, context));
  }
  const children: Children = (parent) =>
    parent.content.flatMap((child) => normalizeNode(child, context, depth + 1));
  return (
    owned(node, context, children) ?? normalizeCustom(node, context, children)
  );
}
