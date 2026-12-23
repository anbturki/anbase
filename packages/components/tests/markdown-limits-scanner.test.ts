import { describe, expect, test } from "bun:test";
import {
  createMarkdownLimitsScanner,
  DEFAULT_MARKDOWN_LIMITS,
  exceedsMarkdownLimits,
  resolveMarkdownLimits,
} from "../src/markdown-limits";

const LENGTH = 199_000;
const NESTING = DEFAULT_MARKDOWN_LIMITS.maxNesting;
const SCAN_SLOWDOWN = 10;
const NOISE_FLOOR_MS = 50;
const STREAM_DELTA = 200;

function fill(unit: string, length = LENGTH): string {
  return unit.repeat(Math.floor(length / unit.length));
}

function timed(run: () => void): number {
  const started = performance.now();
  run();
  return performance.now() - started;
}

describe("limits", () => {
  test("default to DEFAULT_MARKDOWN_LIMITS, key by key", () => {
    expect(resolveMarkdownLimits()).toEqual(DEFAULT_MARKDOWN_LIMITS);
    expect(
      resolveMarkdownLimits({ maxNesting: 3, maxLength: undefined }),
    ).toEqual({
      ...DEFAULT_MARKDOWN_LIMITS,
      maxNesting: 3,
    });
  });

  test("maxLength counts characters", () => {
    const limits = resolveMarkdownLimits({ maxLength: 5 });
    expect(exceedsMarkdownLimits("abcde", limits)).toBe(false);
    expect(exceedsMarkdownLimits("abcdef", limits)).toBe(true);
  });

  test("Infinity turns a limit off", () => {
    const off = resolveMarkdownLimits({
      maxLength: Infinity,
      maxNesting: Infinity,
      maxInlineCost: Infinity,
      maxListItemCost: Infinity,
      maxBlocks: Infinity,
    });
    expect(exceedsMarkdownLimits(fill("[]("), off)).toBe(false);
    expect(exceedsMarkdownLimits(fill("*a "), off)).toBe(false);
    expect(exceedsMarkdownLimits(`- ${fill("a\n", 20_000)}`, off)).toBe(false);
    expect(exceedsMarkdownLimits(fill("a\n\n"), off)).toBe(false);
  });
});

describe("createMarkdownLimitsScanner", () => {
  const sample = [
    "# Title",
    "",
    "Some **bold** text with `code` and [a link](https://example.com).",
    "",
    "| a | b |",
    "| - | - |",
    "| `x` | *y* |",
    "",
    "```",
    "*a ".repeat(NESTING + 1),
    "```",
    "",
    "*a ".repeat(NESTING / 2 + 1),
    "*a ".repeat(NESTING / 2 + 1),
  ].join("\r\n");

  test("agrees with a fresh scan on every prefix of a growing text", () => {
    const scan = createMarkdownLimitsScanner();
    for (let end = 0; end <= sample.length; end += 1) {
      const prefix = sample.slice(0, end);
      expect(scan(prefix)).toBe(exceedsMarkdownLimits(prefix));
    }
  });

  test("starts over when the text is edited rather than extended", () => {
    const scan = createMarkdownLimitsScanner();
    expect(scan(`${"*a ".repeat(NESTING + 1)}\nmore`)).toBe(true);
    expect(scan("fine\nmore")).toBe(false);
  });

  test("a text streamed in small deltas costs about one scan in total", () => {
    const text = fill("a line of *prose*\n\n", LENGTH);
    const fresh = timed(() => exceedsMarkdownLimits(text));
    const scan = createMarkdownLimitsScanner();
    const streamed = timed(() => {
      for (let end = STREAM_DELTA; end <= text.length; end += STREAM_DELTA) {
        scan(text.slice(0, end));
      }
    });
    const budget = Math.max(fresh * SCAN_SLOWDOWN, NOISE_FLOOR_MS);
    expect(streamed).toBeLessThan(budget);
  });
});

describe("createMarkdownLimitsScanner at a CR", () => {
  test("a CR read as a whole line break restarts when it becomes CRLF", () => {
    const limits = resolveMarkdownLimits({ maxInlineCost: 800 });
    const half = "*a ".repeat(10);
    const scan = createMarkdownLimitsScanner(limits);
    expect(scan(`${half}\ry`)).toBe(false);
    const edited = `${half}\r\n${half}`;
    expect(exceedsMarkdownLimits(edited, limits)).toBe(true);
    expect(scan(edited)).toBe(true);
  });
});
