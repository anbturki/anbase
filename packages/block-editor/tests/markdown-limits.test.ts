import { describe, expect, test } from "bun:test";
import type { JSONContent } from "@tiptap/core";
import { DEFAULT_BLOCK_EDITOR_OPTIONS } from "../src/constants";
import { fromMarkdown } from "../src/markdown";
import { DEFAULT_MARKDOWN_LIMITS } from "../src/markdown-limits";

function quoteDepth(node: JSONContent | undefined): number {
  if (node?.type !== "blockquote") return 0;
  return 1 + quoteDepth(node.content?.[0]);
}

function texts(node: JSONContent): string[] {
  if (node.type === "text") return [node.text ?? ""];
  return (node.content ?? []).flatMap(texts);
}

function nodeTypes(node: JSONContent): string[] {
  const marks = (node.marks ?? []).map((mark) => mark.type);
  const own = [node.type ?? "", ...marks];
  return [...own, ...(node.content ?? []).flatMap(nodeTypes)];
}

function isLiteral(parsed: JSONContent, markdown: string): boolean {
  const onlyParagraphs = (parsed.content ?? []).every(
    (block) => block.type === "paragraph",
  );
  return onlyParagraphs && texts(parsed).join("") === markdown;
}

describe("maxMarkdownNesting", () => {
  const limit = DEFAULT_BLOCK_EDITOR_OPTIONS.maxMarkdownNesting;
  const quotes = (depth: number) => `${"> ".repeat(depth)}x`;
  const emphasis = (depth: number) =>
    `${"*a ".repeat(depth)}b${"*".repeat(depth)}`;

  test("parses quotes up to the default and keeps deeper ones literal", () => {
    expect(quoteDepth(fromMarkdown(quotes(limit)).content?.[0])).toBe(limit);
    expect(isLiteral(fromMarkdown(quotes(limit + 1)), quotes(limit + 1))).toBe(
      true,
    );
  });

  test("counts emphasis openers per paragraph against the same limit", () => {
    expect(isLiteral(fromMarkdown(emphasis(limit)), emphasis(limit))).toBe(
      false,
    );
    const over = emphasis(limit + 1);
    expect(isLiteral(fromMarkdown(over), over)).toBe(true);
  });

  test("list items, ordered items and code fences start a fresh count", () => {
    const item = "**Label:** text";
    const markdown = [
      Array.from({ length: limit }, () => `- ${item}`).join("\n"),
      Array.from({ length: limit }, (_, index) => `${index + 1}. ${item}`).join(
        "\n",
      ),
      `\`\`\`\n${"*a ".repeat(limit * 2)}\n\`\`\``,
    ].join("\n\n");
    const types = nodeTypes(fromMarkdown(markdown));
    expect(types).toContain("bulletList");
    expect(types).toContain("orderedList");
    expect(types).toContain("codeBlock");
  });

  test("is configurable per conversion", () => {
    expect(
      isLiteral(
        fromMarkdown(quotes(3), undefined, { maxMarkdownNesting: 2 }),
        quotes(3),
      ),
    ).toBe(true);
    const deep = fromMarkdown(quotes(limit + 1), undefined, {
      maxMarkdownNesting: limit + 1,
    });
    expect(quoteDepth(deep.content?.[0])).toBe(limit + 1);
  });
});

describe("maxMarkdownLength", () => {
  const limit = DEFAULT_BLOCK_EDITOR_OPTIONS.maxMarkdownLength;
  const bold = "**b**";
  const sized = (length: number) => bold + "a".repeat(length - bold.length);

  test("parses up to the default length and keeps longer input literal", () => {
    expect(nodeTypes(fromMarkdown(sized(limit)))).toContain("bold");
    const over = sized(limit + 1);
    expect(isLiteral(fromMarkdown(over), over)).toBe(true);
  });

  test("is configurable per conversion", () => {
    const parsed = fromMarkdown("**hello** world", undefined, {
      maxMarkdownLength: 10,
    });
    expect(isLiteral(parsed, "**hello** world")).toBe(true);
  });
});

describe("literal fallback", () => {
  const syntax =
    '[x](https://example.com) <https://example.org> [tool id="search"] **b**';

  test("never yields a link, a mention or a mark", () => {
    const parsed = fromMarkdown(syntax, undefined, { maxMarkdownLength: 1 });
    expect(isLiteral(parsed, syntax)).toBe(true);
    expect(nodeTypes(parsed)).toEqual(["doc", "paragraph", "text"]);
  });

  test("the editor's defaults are the shared Markdown limits", () => {
    expect(DEFAULT_BLOCK_EDITOR_OPTIONS.maxMarkdownLength).toBe(
      DEFAULT_MARKDOWN_LIMITS.maxLength,
    );
    expect(DEFAULT_BLOCK_EDITOR_OPTIONS.maxMarkdownNesting).toBe(
      DEFAULT_MARKDOWN_LIMITS.maxNesting,
    );
  });
});
