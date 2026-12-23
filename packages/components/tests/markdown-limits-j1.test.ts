import { describe, expect, test } from "bun:test";
import {
  DEFAULT_MARKDOWN_LIMITS,
  exceedsMarkdownLimits,
  resolveMarkdownLimits,
} from "../src/markdown-limits";

const LENGTH = 20_000;
const SCAN_SLOWDOWN = 10;
const NOISE_FLOOR_MS = 50;
const BLOCKS = DEFAULT_MARKDOWN_LIMITS.maxBlocks;
const anyBlocks = resolveMarkdownLimits({ maxBlocks: Infinity });
// Each shape at LENGTH characters took marked 17.0.6 seconds (JavaScriptCore
// and V8) and passed the scan before list items and quotes were costed.
const COSTLY_SHAPES: Array<[string, string]> = [
  ["- ", "a\n"],
  ["1. ", "a\n"],
  ["> - ", "a\n"],
  ["- ", "a\n  "],
  ["- a\n  - ", "a\n"],
  ["", "> - a\nb\n"],
  ["", "> > a\nb\n"],
  ["", "> > > > a\nb\n"],
];

function fill(prefix: string, unit: string, length = LENGTH): string {
  return (
    prefix + unit.repeat(Math.floor((length - prefix.length) / unit.length))
  );
}

function timed(run: () => void): number {
  const started = performance.now();
  run();
  return performance.now() - started;
}

describe("list item paragraphs and quote continuations", () => {
  for (const [prefix, unit] of COSTLY_SHAPES) {
    test(`${JSON.stringify(prefix + unit)} exceeds, in linear time`, () => {
      const markdown = fill(prefix, unit);
      const plain = timed(() => exceedsMarkdownLimits("a".repeat(LENGTH)));
      let exceeds = false;
      const measured = timed(() => {
        exceeds = exceedsMarkdownLimits(markdown);
      });
      expect(exceeds).toBe(true);
      expect(measured).toBeLessThan(
        Math.max(plain * SCAN_SLOWDOWN, NOISE_FLOOR_MS),
      );
    });
  }

  test("a paragraph past its fast length costs ten times as much", () => {
    const lines = `${"x".repeat(4_999)}\n`.repeat(30);
    expect(exceedsMarkdownLimits(`- ${lines}`)).toBe(true);
    expect(exceedsMarkdownLimits(`- ${lines.replaceAll("\n", "\n\n")}`)).toBe(
      false,
    );
  });

  test("a quote costs its continuations times its length and depth", () => {
    expect(exceedsMarkdownLimits("> > > > a\nb\n".repeat(600))).toBe(true);
    expect(exceedsMarkdownLimits("> a\nb\n".repeat(600))).toBe(false);
  });

  test("a short lazy list item and plain quoted lines pass", () => {
    expect(exceedsMarkdownLimits(fill("- ", "a\n", 2_000))).toBe(false);
    expect(exceedsMarkdownLimits(fill("", "> a\n> b\n", 199_000))).toBe(false);
  });

  test("cost is summed over every item in the document", () => {
    const item = fill("- ", "a\n", 2_000);
    expect(exceedsMarkdownLimits(item)).toBe(false);
    expect(exceedsMarkdownLimits(`${item}\n`.repeat(20), anyBlocks)).toBe(true);
  });

  test("a blank line ends the item's paragraph", () => {
    const lines = "  b\n".repeat(1_100);
    const split = `- a\n${[lines, lines, lines].join("\n")}`;
    expect(exceedsMarkdownLimits(split)).toBe(false);
    expect(exceedsMarkdownLimits(`- a\n${lines.repeat(3)}`)).toBe(true);
  });

  test("a fenced code block inside an item is not its paragraph", () => {
    const code = "   x = 1\n".repeat(3_000);
    expect(exceedsMarkdownLimits(`1. a\n\n   \`\`\`\n${code}   \`\`\`\n`)).toBe(
      false,
    );
    expect(exceedsMarkdownLimits(`1. a\n\n${code}`)).toBe(true);
  });

  test("a nested item starts a new paragraph, indented code does not", () => {
    const nested = `- a\n${"  - b\n    c\n".repeat(3_000)}`;
    expect(exceedsMarkdownLimits(nested, anyBlocks)).toBe(false);
    const deeper = `- a\n  - b\n${"    - c\n      d\n".repeat(3_000)}`;
    expect(exceedsMarkdownLimits(deeper, anyBlocks)).toBe(false);
    const code = `- a\n${"      - b\n".repeat(3_000)}`;
    expect(exceedsMarkdownLimits(code, anyBlocks)).toBe(true);
  });

  test("a paragraph after the list is not the item's", () => {
    const after = "b\n".repeat(20_000);
    expect(exceedsMarkdownLimits(`- a\n\n${after}`)).toBe(false);
    expect(exceedsMarkdownLimits(`- a\n${after}`)).toBe(true);
  });
});

describe("maxBlocks", () => {
  test(`counts paragraphs up to ${BLOCKS}`, () => {
    expect(exceedsMarkdownLimits("a\n\n".repeat(BLOCKS))).toBe(false);
    expect(exceedsMarkdownLimits("a\n\n".repeat(BLOCKS + 1))).toBe(true);
  });

  test("counts list items, headings, setext headings and table rows", () => {
    expect(exceedsMarkdownLimits("- a\n".repeat(BLOCKS + 1))).toBe(true);
    expect(exceedsMarkdownLimits("# a\n".repeat(BLOCKS + 1))).toBe(true);
    expect(exceedsMarkdownLimits("a\n===\n".repeat(BLOCKS))).toBe(true);
    const rows = "| x |\n".repeat(BLOCKS);
    expect(exceedsMarkdownLimits(`| a |\n| - |\n${rows}`)).toBe(true);
  });

  test("counts every quote and list a line opens, not a continued quote", () => {
    // The first line opens a quote, a list, a quote and a list; each later
    // line continues the outer quote and opens the other three again.
    const lines = Math.floor((BLOCKS - 1) / 3);
    const nested = "> - > - x\n".repeat(lines);
    expect(exceedsMarkdownLimits(nested)).toBe(false);
    expect(exceedsMarkdownLimits(`${nested}> - > - x\n`)).toBe(true);
    expect(exceedsMarkdownLimits("> a\n".repeat(BLOCKS * 4))).toBe(false);
  });

  test("Infinity turns the new limits off", () => {
    const off = resolveMarkdownLimits({
      maxBlocks: Infinity,
      maxListItemCost: Infinity,
    });
    expect(exceedsMarkdownLimits("a\n\n".repeat(BLOCKS + 1), off)).toBe(false);
    expect(exceedsMarkdownLimits(fill("- ", "a\n"), off)).toBe(false);
  });
});
