import { describe, expect, test } from "bun:test";
import type { JSONContent } from "@tiptap/core";
import { Lexer, Marked } from "marked";
import { fromMarkdown, toMarkdown } from "../src/markdown";
import { withMentions } from "../src/markdown-manager";
import { DEFAULT_MARKDOWN_MENTIONS } from "../src/markdown-mentions";

const INPUT_LENGTH = 199_000;
// A ratio against plain marked lexing the same input in the same test, so a
// loaded machine slows both sides alike; the floor absorbs timer noise.
const LINEAR_SLOWDOWN = 10;
const NOISE_FLOOR_MS = 200;

function paragraphOf(text: string): JSONContent {
  return {
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  };
}

function timed(run: () => void): number {
  const started = performance.now();
  run();
  return performance.now() - started;
}

function lexWithEditor(markdown: string): void {
  withMentions({ mentions: DEFAULT_MARKDOWN_MENTIONS }, (manager) =>
    manager.instance.lexer(markdown),
  );
}

describe("ordered lists come from marked's own list rule", () => {
  test.each([
    "Mr. Smith arrived",
    "Hi. there",
    "IV. four",
    "a. b",
    "ii. roman",
  ])("%p stays a paragraph", (text) => {
    expect(fromMarkdown(text)).toEqual(paragraphOf(text));
  });

  test("typed sentence text survives a save and reload", () => {
    const doc = paragraphOf("Hi. there");
    expect(fromMarkdown(toMarkdown(doc))).toEqual(doc);
  });

  test("a numbered list keeps its start number", () => {
    const doc = fromMarkdown("3. x\n4. y");
    expect(doc.content?.[0]?.type).toBe("orderedList");
    expect(doc.content?.[0]?.attrs?.start).toBe(3);
    expect(fromMarkdown(toMarkdown(doc))).toEqual(doc);
  });

  test("a `)` delimiter is still a list", () => {
    expect(fromMarkdown("1) x").content?.[0]?.type).toBe("orderedList");
  });

  test("the private instance registers no working block tokenizer", () => {
    withMentions({ mentions: DEFAULT_MARKDOWN_MENTIONS }, (manager) => {
      const blocks = manager.instance.defaults.extensions?.block ?? [];
      for (const tokenizer of blocks) {
        expect(
          tokenizer.call({ lexer: new Lexer() }, "1. x\n", []),
        ).toBeUndefined();
      }
    });
  });
});

describe("block starts lex in linear time", () => {
  test.each(["a\n\n", "#\n"])("%p repeated", (unit) => {
    const markdown = unit.repeat(Math.floor(INPUT_LENGTH / unit.length));
    const plain = timed(() => new Marked({ gfm: true }).lexer(markdown));
    const measured = timed(() => lexWithEditor(markdown));
    const budget = Math.max(plain * LINEAR_SLOWDOWN, NOISE_FLOOR_MS);
    expect(measured).toBeLessThan(budget);
  });
});
