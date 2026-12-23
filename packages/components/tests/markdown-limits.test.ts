import { describe, expect, test } from "bun:test";
import {
  exceedsMarkdownLimits,
  resolveMarkdownLimits,
} from "../src/markdown-limits";

const LENGTH = 199_000;
// Each unit repeated to LENGTH costs marked seconds (bun and node, marked
// 17.0.6): link and image openers, bare URL starts, intraword `_`, code span
// openers, `!`, escapes, inline HTML, and a paragraph of one-character lines.
const COSTLY_UNITS = [
  "![a](",
  "[](",
  "_a",
  "`a",
  "http",
  "!a",
  "~a",
  "*a",
  "\\*",
  "`a` ",
  "<a> ",
  "[a](b) ",
  "![](<",
  "*a ",
  "a\n",
];
const SCAN_SLOWDOWN = 10;
const NOISE_FLOOR_MS = 50;

function fill(unit: string, length = LENGTH): string {
  return unit.repeat(Math.floor(length / unit.length));
}

function timed(run: () => void): number {
  const started = performance.now();
  run();
  return performance.now() - started;
}

describe("costly shapes", () => {
  for (const unit of COSTLY_UNITS) {
    test(`${JSON.stringify(unit)} at ${LENGTH} characters exceeds, in linear time`, () => {
      const markdown = fill(unit);
      const plain = timed(() => exceedsMarkdownLimits("a".repeat(LENGTH)));
      let exceeds = false;
      const measured = timed(() => {
        exceeds = exceedsMarkdownLimits(markdown);
      });
      expect(exceeds).toBe(true);
      const budget = Math.max(plain * SCAN_SLOWDOWN, NOISE_FLOOR_MS);
      expect(measured).toBeLessThan(budget);
    });
  }

  test("inline cost is summed across paragraphs", () => {
    const paragraph = `${"[](".repeat(1_000)}${"a".repeat(57_000)}`;
    expect(exceedsMarkdownLimits(paragraph)).toBe(false);
    const document = [paragraph, paragraph, paragraph].join("\n\n");
    expect(exceedsMarkdownLimits(document)).toBe(true);
  });
});

describe("ordinary Markdown stays parsed", () => {
  test("forty bold terms followed by commas in one paragraph", () => {
    const terms = Array.from({ length: 40 }, (_, i) => `**term${i}**, then`);
    expect(exceedsMarkdownLimits(`# Title\n\n${terms.join(" ")}`)).toBe(false);
  });

  test("bold and underscore emphasis followed by punctuation", () => {
    const items = Array.from(
      { length: 20 },
      (_, i) => `**item${i}**, then _x_.`,
    );
    expect(exceedsMarkdownLimits(items.join(" "))).toBe(false);
  });

  test("snake_case words do not open emphasis", () => {
    const words = Array.from({ length: 200 }, () => "snake_case_name");
    expect(exceedsMarkdownLimits(words.join(" "))).toBe(false);
  });

  test("a long table is costed row by row", () => {
    const rows = Array.from(
      { length: 3_000 },
      (_, i) => `| \`k${i}\` | **v** |`,
    );
    const table = ["| key | value |", "| --- | --- |", ...rows].join("\n");
    expect(exceedsMarkdownLimits(table)).toBe(false);
  });

  test('an HTML block with attributes like target="_blank"', () => {
    const line =
      '<a href="https://example.com/x" target="_blank"><img src="y"></a>';
    const block = ["<div>", ...Array.from({ length: 2_000 }, () => line)];
    expect(exceedsMarkdownLimits(block.join("\n"))).toBe(false);
  });

  test("inline tags in a paragraph do not count their attributes", () => {
    const line = 'see <a href="x" target="_blank">x</a>';
    const lines = Array.from({ length: 100 }, () => line);
    expect(exceedsMarkdownLimits(lines.join("\n"))).toBe(false);
  });
});

describe("block shapes marked never reads as one paragraph", () => {
  const tight = resolveMarkdownLimits({ maxInlineCost: 20_000 });
  const rows = Array.from({ length: 50 }, () => "| `a` | `b` |").join("\n");

  test("a table needs a header with as many cells as the delimiter row", () => {
    const table = `| a | b |\n| - | - |\n${rows}`;
    const mismatched = `| a | b |\n| - | - | - |\n${rows}`;
    expect(exceedsMarkdownLimits(table, tight)).toBe(false);
    expect(exceedsMarkdownLimits(mismatched, tight)).toBe(true);
  });

  test("a line that may start a block ends the table", () => {
    const ended = `| a | b |\n| - | - |\n| x | y |\n- list\n${rows}`;
    expect(exceedsMarkdownLimits(ended, tight)).toBe(true);
  });

  test("only a lowercase tag at column 0 interrupts a paragraph", () => {
    const body = Array.from({ length: 50 }, () => "`a` `b`").join("\n");
    expect(exceedsMarkdownLimits(`text\n<div>\n${body}`, tight)).toBe(false);
    expect(exceedsMarkdownLimits(`text\n<DIV>\n${body}`, tight)).toBe(true);
    expect(exceedsMarkdownLimits(`text\n <div>\n${body}`, tight)).toBe(true);
  });

  test("an HTML block ends at a blank line", () => {
    const after = Array.from({ length: 50 }, () => "`a` `b`").join("\n");
    expect(exceedsMarkdownLimits(`<div>\nx\n\n${after}`, tight)).toBe(true);
  });
});

describe("paragraph lines", () => {
  test("a paragraph past fifty thousand lines exceeds", () => {
    const limits = resolveMarkdownLimits({ maxLength: Infinity });
    expect(exceedsMarkdownLimits(fill("a\n", 100_000), limits)).toBe(false);
    expect(exceedsMarkdownLimits(fill("a\n", 100_004), limits)).toBe(true);
  });
});
