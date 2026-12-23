import { describe, expect, test } from "bun:test";
import type { JSONContent } from "@tiptap/core";
import { DEFAULT_BLOCK_EDITOR_OPTIONS } from "../src/constants";
import { fromMarkdown } from "../src/markdown";
import { DEFAULT_MARKDOWN_LIMITS } from "../src/markdown-limits";

const LAZY_ITEM = `- ${"a\n".repeat(10_000)}`;
const MANY_HEADINGS = "# a\n\n".repeat(6_000);

function blockTypes(parsed: JSONContent): string[] {
  return (parsed.content ?? []).map((block) => block.type ?? "");
}

describe("list item and block limits", () => {
  test("the editor's list item cost comes from the shared limits table", () => {
    expect(DEFAULT_BLOCK_EDITOR_OPTIONS.maxMarkdownListItemCost).toBe(
      DEFAULT_MARKDOWN_LIMITS.maxListItemCost,
    );
  });

  test("a list item with thousands of lazy lines is kept as literal text", () => {
    expect(blockTypes(fromMarkdown(LAZY_ITEM))).not.toContain("bulletList");
  });

  test("maxMarkdownListItemCost can be raised per call", () => {
    const small = "- a\nb\nc\n";
    const parsed = fromMarkdown(small, undefined, {
      maxMarkdownListItemCost: Number.POSITIVE_INFINITY,
    });
    expect(blockTypes(parsed)).toEqual(["bulletList"]);
  });

  test("the editor sets no block count cap by default", () => {
    expect(DEFAULT_BLOCK_EDITOR_OPTIONS.maxMarkdownBlocks).toBe(
      Number.POSITIVE_INFINITY,
    );
    const headings = blockTypes(fromMarkdown(MANY_HEADINGS)).filter(
      (type) => type === "heading",
    );
    expect(headings).toHaveLength(6_000);
  });

  test("maxMarkdownBlocks turns a long document into literal text", () => {
    const parsed = fromMarkdown("# a\n\nb\n\nc\n", undefined, {
      maxMarkdownBlocks: 2,
    });
    expect(blockTypes(parsed)).not.toContain("heading");
  });
});
