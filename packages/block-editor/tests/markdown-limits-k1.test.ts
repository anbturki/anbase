import { describe, expect, test } from "bun:test";
import type { JSONContent } from "@tiptap/core";
import { DEFAULT_BLOCK_EDITOR_OPTIONS } from "../src/constants";
import { fromMarkdown } from "../src/markdown";
import { DEFAULT_MARKDOWN_LIMITS } from "../src/markdown-limits";

const SCAN_SLOWDOWN = 10;
const NOISE_FLOOR_MS = 50;
const DELIMITER_CELL = "|-|";

function wideTable(columns: number, rows: number): string {
  const header = `${"|a".repeat(columns)}|\n${"|-".repeat(columns)}|\n`;
  return header + "|1\n".repeat(rows);
}

// Kept as literal text, the delimiter row survives; parsed, it is gone.
function isLiteral(parsed: JSONContent): boolean {
  return JSON.stringify(parsed).includes(DELIMITER_CELL);
}

function timed(run: () => void): number {
  const started = performance.now();
  run();
  return performance.now() - started;
}

describe("table cell limit", () => {
  test("the editor's cell limit comes from the shared limits table", () => {
    expect(DEFAULT_BLOCK_EDITOR_OPTIONS.maxMarkdownTableCells).toBe(
      DEFAULT_MARKDOWN_LIMITS.maxTableCells,
    );
  });

  // marked pads each row to the header's width: 20,000 x 4,900 took 47 s.
  test("a wide table is kept as literal text, quickly, with no block cap", () => {
    const markdown = wideTable(20_000, 4_900);
    const plain = timed(() => fromMarkdown("a".repeat(markdown.length)));
    let literal = false;
    const measured = timed(() => {
      literal = isLiteral(fromMarkdown(markdown));
    });
    expect(literal).toBe(true);
    expect(measured).toBeLessThan(
      Math.max(plain * SCAN_SLOWDOWN, NOISE_FLOOR_MS),
    );
  });

  test("a table within the limit is parsed", () => {
    const cells = DEFAULT_MARKDOWN_LIMITS.maxTableCells;
    expect(isLiteral(fromMarkdown(wideTable(100, cells / 100 - 1)))).toBe(
      false,
    );
    expect(isLiteral(fromMarkdown(wideTable(100, cells / 100)))).toBe(true);
  });

  test("maxMarkdownTableCells can be set per call", () => {
    const small = wideTable(2, 1);
    const tight = { maxMarkdownTableCells: 3 };
    expect(isLiteral(fromMarkdown(small, undefined, tight))).toBe(true);
    expect(isLiteral(fromMarkdown(small))).toBe(false);
    const loose = { maxMarkdownTableCells: Number.POSITIVE_INFINITY };
    const wide = wideTable(1_000, 30);
    expect(isLiteral(fromMarkdown(wide, undefined, loose))).toBe(false);
  });
});
