import { describe, expect, test } from "bun:test";
import {
  DEFAULT_MARKDOWN_LIMITS,
  exceedsMarkdownLimits,
} from "../src/markdown-limits";

const NESTING = DEFAULT_MARKDOWN_LIMITS.maxNesting;

describe("emphasis nesting", () => {
  const unclosed = (count: number) => `${"*a ".repeat(count)}b`;

  test(`counts up to maxNesting (${NESTING}) openers per paragraph`, () => {
    expect(exceedsMarkdownLimits(unclosed(NESTING))).toBe(false);
    expect(exceedsMarkdownLimits(unclosed(NESTING + 1))).toBe(true);
  });

  test("a closer followed by punctuation is not an opener", () => {
    const closers = `${"**x**, ".repeat(NESTING)}`;
    expect(exceedsMarkdownLimits(closers)).toBe(false);
  });

  // marked nests two spans inside "**a)* * a**)" from one `**` run.
  test("a run counts one level per delimiter", () => {
    const runs = Math.floor(NESTING / 3);
    expect(exceedsMarkdownLimits("***a ".repeat(runs))).toBe(false);
    expect(exceedsMarkdownLimits("***a ".repeat(runs + 1))).toBe(true);
  });

  test("three or more tildes never open strikethrough", () => {
    expect(exceedsMarkdownLimits(`x ${"~~~a ".repeat(NESTING + 1)}`)).toBe(
      false,
    );
    expect(exceedsMarkdownLimits("~~a ".repeat(NESTING + 1))).toBe(true);
  });
});

describe("maxNesting", () => {
  test("counts quotes and list items alternating on one line", () => {
    const line = (pairs: number) => `${"> - ".repeat(pairs)}x`;
    expect(exceedsMarkdownLimits(line(NESTING / 2))).toBe(false);
    expect(exceedsMarkdownLimits(line(NESTING / 2 + 1))).toBe(true);
  });
});
