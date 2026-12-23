import type { JSONContent } from "@tiptap/core";
import { fromMarkdown, toMarkdown } from "../src/markdown";
import type { MarkdownMentions } from "../src/types";

export const text = (
  value: string,
  marks?: JSONContent["marks"],
): JSONContent => ({
  type: "text",
  text: value,
  marks,
});
export const paragraph = (...content: JSONContent[]): JSONContent => ({
  type: "paragraph",
  content,
});
export const doc = (...content: JSONContent[]): JSONContent => ({
  type: "doc",
  content,
});
export const mention = (kind: string, id: string): JSONContent => ({
  type: "mention",
  attrs: { kind, id },
});

export function roundTrip(
  markdown: string,
  mentions?: MarkdownMentions,
): string {
  return toMarkdown(fromMarkdown(markdown, mentions), mentions);
}

export function texts(node: JSONContent): string[] {
  if (node.type === "text") return [node.text ?? ""];
  return (node.content ?? []).flatMap(texts);
}

export function types(node: JSONContent): string[] {
  return [node.type ?? "", ...(node.content ?? []).flatMap(types)];
}
