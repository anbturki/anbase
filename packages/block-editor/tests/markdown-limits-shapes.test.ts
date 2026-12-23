import { describe, expect, test } from "bun:test";
import type { JSONContent } from "@tiptap/core";
import { fromMarkdown } from "../src/markdown";
import { DEFAULT_MARKDOWN_LIMITS } from "../src/markdown-limits";

const LENGTH = 199_000;
// marked's own inline rules backtrack on these: link and image destinations,
// the bare e-mail scan inside a word, and code span openers.
const COSTLY_UNITS = ["![a](", "[](", "_a", "`a", "http", "!a", "a\n"];
const LINEAR_SLOWDOWN = 10;
const NOISE_FLOOR_MS = 50;

function texts(node: JSONContent): string[] {
  if (node.type === "text") return [node.text ?? ""];
  return (node.content ?? []).flatMap(texts);
}

function marks(node: JSONContent): string[] {
  const own = (node.marks ?? []).map((mark) => mark.type);
  return [...own, ...(node.content ?? []).flatMap(marks)];
}

function isLiteral(parsed: JSONContent, markdown: string): boolean {
  const onlyParagraphs = (parsed.content ?? []).every(
    (block) => block.type === "paragraph",
  );
  return onlyParagraphs && texts(parsed).join("") === markdown;
}

function timed(run: () => void): number {
  const started = performance.now();
  run();
  return performance.now() - started;
}

describe("costly inline shapes", () => {
  for (const unit of COSTLY_UNITS) {
    test(`${JSON.stringify(unit)} at ${LENGTH} characters stays literal, in linear time`, () => {
      const markdown = unit.repeat(Math.floor(LENGTH / unit.length));
      const plainText = "a".repeat(markdown.length);
      const plain = timed(() => fromMarkdown(plainText));
      let parsed: JSONContent = {};
      const measured = timed(() => {
        parsed = fromMarkdown(markdown);
      });
      expect(marks(parsed)).toEqual([]);
      expect(texts(parsed).join("").length).toBeGreaterThan(0);
      const budget = Math.max(plain * LINEAR_SLOWDOWN, NOISE_FLOOR_MS);
      expect(measured).toBeLessThan(budget);
    });
  }
});

describe("emphasis counts", () => {
  test("forty bold terms followed by commas keep their marks", () => {
    const terms = Array.from({ length: 40 }, (_, i) => `**term${i}**, then`);
    const parsed = fromMarkdown(`# Title\n\n${terms.join(" ")}`);
    expect(parsed.content?.[0]?.type).toBe("heading");
    expect(marks(parsed).filter((mark) => mark === "bold")).toHaveLength(40);
  });

  test("adversarial nesting still stays literal", () => {
    const depth = DEFAULT_MARKDOWN_LIMITS.maxNesting + 1;
    const nested = `${"*a ".repeat(depth)}b${"*".repeat(depth)}`;
    expect(isLiteral(fromMarkdown(nested), nested)).toBe(true);
  });
});

describe("maxMarkdownInlineCost", () => {
  const links = "[a](https://example.com) ".repeat(20);

  test("is configurable per conversion", () => {
    expect(marks(fromMarkdown(links))).toContain("link");
    const tight = fromMarkdown(links, undefined, {
      maxMarkdownInlineCost: 100,
    });
    expect(isLiteral(tight, links)).toBe(true);
  });
});
