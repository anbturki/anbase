import type { JSONContent } from "@tiptap/core";
import { MENTION_KIND_PATTERN } from "./markdown-mentions";
import { mentionAttributes, mentionTrigger } from "./mention-node";
import { NODE_TYPE } from "./node-types";
import { type RawNode, readNode } from "./normalize-read";
import type { MentionRef, MentionSource } from "./types";

export type MentionText = (mention: MentionRef) => string;
export type MentionTriggers = ReadonlyMap<
  string,
  Pick<MentionSource, "trigger">
>;

export interface TextContext {
  mentionText: MentionText;
  sources?: MentionTriggers;
}

const LINE_BREAK = "\n";
const TRAILING_BREAKS = /\n+$/;
const BLOCK_END = Symbol("blockEnd");

export function validMention(node: RawNode): MentionRef | null {
  const { id, kind } = mentionAttributes(node.attrs);
  if (id === null || id === "" || kind === null) return null;
  return MENTION_KIND_PATTERN.test(kind) ? { kind, id } : null;
}

export function mentionLabelText(
  node: RawNode,
  sources: MentionTriggers | undefined,
): string {
  const { id, kind, label } = mentionAttributes(node.attrs);
  const name = label ?? id ?? "";
  if (name === "") return "";
  const source = kind === null ? undefined : sources?.get(kind);
  return `${mentionTrigger(node.attrs, source)}${name}`;
}

function mentionAsText(node: RawNode, context: TextContext): string {
  const mention = validMention(node);
  if (mention === null) return mentionLabelText(node, context.sources);
  return context.mentionText(mention);
}

function inlineText(node: RawNode, context: TextContext): string | null {
  switch (node.type) {
    case NODE_TYPE.text:
      return node.text ?? "";
    case NODE_TYPE.hardBreak:
      return LINE_BREAK;
    case NODE_TYPE.mention:
      return mentionAsText(node, context);
    default:
      return null;
  }
}

function endBlock(parts: string[]): void {
  const last = parts.at(-1);
  if (last !== undefined && !last.endsWith(LINE_BREAK)) parts.push(LINE_BREAK);
}

// Iterative, so a subtree nested deeper than the call stack still yields its
// text; every block ends a line.
export function plainText(root: unknown, context: TextContext): string {
  const parts: string[] = [];
  const stack: unknown[] = [root];
  while (stack.length) {
    const item = stack.pop();
    if (item === BLOCK_END) {
      endBlock(parts);
      continue;
    }
    const node = readNode(item);
    if (node === null) continue;
    const text = inlineText(node, context);
    if (text !== null) {
      parts.push(text);
      continue;
    }
    stack.push(BLOCK_END);
    for (let index = node.content.length - 1; index >= 0; index -= 1) {
      stack.push(node.content[index]);
    }
  }
  return parts.join("").replace(TRAILING_BREAKS, "");
}

export function textToInline(text: string): JSONContent[] {
  const content: JSONContent[] = [];
  text.split(LINE_BREAK).forEach((line, index) => {
    if (index > 0) content.push({ type: NODE_TYPE.hardBreak });
    if (line !== "") content.push({ type: NODE_TYPE.text, text: line });
  });
  return content;
}
