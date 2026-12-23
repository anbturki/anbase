import { describe, expect, test } from "bun:test";
import {
  createMarkdownLimitsScanner,
  DEFAULT_MARKDOWN_LIMITS,
  exceedsMarkdownLimits,
  type MarkdownLimits,
  resolveMarkdownLimits,
} from "../src/markdown-limits";

const CELLS = DEFAULT_MARKDOWN_LIMITS.maxTableCells;
const ROWS_THAT_STAY_ROWS = ["**k** | [x]", "`k` | [x]", "-1 | [x] *a*"];
const LINES_THAT_END_ROWS = [
  "2. x",
  "10) x",
  "-",
  "* x",
  "***",
  "> x",
  "    x",
];
const SCAN_SLOWDOWN = 10;
const NOISE_FLOOR_MS = 50;
const anyBlocks = resolveMarkdownLimits({ maxBlocks: Infinity });

function wideTable(columns: number, rows: number, prefix = ""): string {
  const header = `${prefix}${"|a".repeat(columns)}|\n`;
  const delimiter = `${prefix}${"|-".repeat(columns)}|\n`;
  return header + delimiter + `${prefix}|1\n`.repeat(rows);
}

function timed(run: () => void): number {
  const started = performance.now();
  run();
  return performance.now() - started;
}

function linear(
  markdown: string,
  limits: MarkdownLimits = DEFAULT_MARKDOWN_LIMITS,
) {
  const plain = timed(() => exceedsMarkdownLimits("a".repeat(markdown.length)));
  let exceeds = false;
  const measured = timed(() => {
    exceeds = exceedsMarkdownLimits(markdown, limits);
  });
  expect(measured).toBeLessThan(
    Math.max(plain * SCAN_SLOWDOWN, NOISE_FLOOR_MS),
  );
  return exceeds;
}

describe("table cells", () => {
  // marked pads every row to the header's cell count: 10 KB of this took
  // 20 s to render and 20,000 x 4,900 took 47 s in fromMarkdown.
  test("a row costs the header's cell count however short it is", () => {
    expect(exceedsMarkdownLimits(wideTable(1_000, CELLS / 1_000 - 1))).toBe(
      false,
    );
    expect(exceedsMarkdownLimits(wideTable(1_000, CELLS / 1_000))).toBe(true);
  });

  test("a wide table exceeds in linear time, with blocks uncapped too", () => {
    expect(linear(wideTable(1_000, 2_000), anyBlocks)).toBe(true);
    expect(linear(wideTable(20_000, 4_900), anyBlocks)).toBe(true);
  });

  test("a header alone counts its cells", () => {
    expect(exceedsMarkdownLimits(wideTable(CELLS, 0))).toBe(false);
    expect(exceedsMarkdownLimits(wideTable(CELLS + 1, 0))).toBe(true);
  });

  test("cells add up across tables", () => {
    const table = wideTable(100, 99);
    const tables = Array.from(
      { length: Math.floor(CELLS / 10_000) + 1 },
      () => table,
    );
    expect(exceedsMarkdownLimits(tables.slice(1).join("\n"))).toBe(false);
    expect(exceedsMarkdownLimits(tables.join("\n"))).toBe(true);
  });

  test("a quoted table counts its cells", () => {
    expect(linear(wideTable(26, 49_000, ">"), anyBlocks)).toBe(true);
    expect(linear(wideTable(2_000, 2_000, "> "), anyBlocks)).toBe(true);
    const small = resolveMarkdownLimits({ maxTableCells: 5 });
    expect(exceedsMarkdownLimits(wideTable(2, 1, "> "), small)).toBe(false);
    expect(exceedsMarkdownLimits(wideTable(2, 2, "> "), small)).toBe(true);
  });

  test("lazy rows and delimiter rows outside the quote still count", () => {
    const small = resolveMarkdownLimits({ maxTableCells: 5 });
    const lazyRows = "> - |a|b|\n>   |-|-|\n|1|\n|2|";
    const lazyDelimiter = "> - |a|b|\n|-|-|\n|1|\n|2|";
    expect(exceedsMarkdownLimits(lazyRows, small)).toBe(true);
    expect(exceedsMarkdownLimits(lazyDelimiter, small)).toBe(true);
  });

  test("a table in a list item counts as blocks and cells", () => {
    const item = "- |a|b|\n  |-|-|\n  |1|2|\n\n";
    const blocks = resolveMarkdownLimits({ maxBlocks: 3 });
    expect(exceedsMarkdownLimits(item, blocks)).toBe(false);
    expect(exceedsMarkdownLimits(`${item}- x\n`, blocks)).toBe(true);
    const cells = resolveMarkdownLimits({ maxTableCells: 3 });
    expect(exceedsMarkdownLimits(item, cells)).toBe(true);
    expect(exceedsMarkdownLimits(item.replace("|-|-|", "|-|"), cells)).toBe(
      false,
    );
  });

  test("rows starting with bold, code or a dash stay rows", () => {
    const nesting = DEFAULT_MARKDOWN_LIMITS.maxNesting;
    for (const row of ROWS_THAT_STAY_ROWS) {
      const rows = Array.from({ length: nesting + 1 }, () => `${row} *b*`);
      const table = ["Key | Value", "--- | ---", ...rows].join("\n");
      expect([row, exceedsMarkdownLimits(table)]).toEqual([row, false]);
    }
  });

  // micromark ends a table at any ordered list marker, marked only at `1.`:
  // the lines after `2. x` are one list item paragraph in micromark.
  test("a line either parser reads as a new block ends the rows", () => {
    const nesting = DEFAULT_MARKDOWN_LIMITS.maxNesting;
    const openers = Array.from({ length: nesting + 1 }, () => "a *a");
    const closers = Array.from({ length: nesting + 1 }, () => "b* b");
    for (const end of LINES_THAT_END_ROWS) {
      const lines = ["A | B", "--- | ---", end, ...openers, ...closers];
      const text = lines.join("\n");
      expect([end, exceedsMarkdownLimits(text)]).toEqual([end, true]);
    }
  });

  test("maxTableCells resolves like every other limit", () => {
    expect(resolveMarkdownLimits().maxTableCells).toBe(CELLS);
    const off = resolveMarkdownLimits({
      maxTableCells: Infinity,
      maxBlocks: Infinity,
    });
    expect(exceedsMarkdownLimits(wideTable(1_000, 2_000), off)).toBe(false);
  });
});

describe("a fence on the unfinished last line", () => {
  const tight = resolveMarkdownLimits({ maxInlineCost: 1_000_000 });
  const costly = "[](".repeat(20_000);

  // marked lets a fence interrupt a paragraph only when a line break
  // follows it, so this is one 60 KB paragraph (1.8 s in marked).
  test("stays paragraph text after a paragraph", () => {
    expect(linear(`a\n~~~${costly}`, tight)).toBe(true);
    expect(linear(`a\n\`\`\`x${costly}`, tight)).toBe(true);
  });

  test("still opens a fence once its line ends or a block has ended", () => {
    expect(exceedsMarkdownLimits(`a\n~~~\n${costly}`, tight)).toBe(false);
    expect(exceedsMarkdownLimits(`a\n\n~~~${costly}`, tight)).toBe(false);
  });

  test("a streamed text agrees with a fresh scan", () => {
    const text = `a\n~~~${"[](".repeat(40)}\n${costly}`;
    const scan = createMarkdownLimitsScanner(tight);
    for (let end = 0; end <= 200; end += 1) {
      const prefix = text.slice(0, end);
      expect(scan(prefix)).toBe(exceedsMarkdownLimits(prefix, tight));
    }
  });
});

describe("createMarkdownLimitsScanner at a trailing CR", () => {
  const oneBlock = resolveMarkdownLimits({ maxBlocks: 1 });

  // marked turns every CR into a line break, so " \r" is a blank line.
  test("a trailing CR is a line break, never text", () => {
    expect(exceedsMarkdownLimits("a\n\n \r", oneBlock)).toBe(false);
    expect(exceedsMarkdownLimits("a\n\n \rb", oneBlock)).toBe(true);
  });

  test("a text cut back to a trailing CR agrees with a fresh scan", () => {
    const scan = createMarkdownLimitsScanner(oneBlock);
    expect(scan("a\n\n \rb")).toBe(true);
    expect(scan("a\n\n \r")).toBe(exceedsMarkdownLimits("a\n\n \r", oneBlock));
  });

  test("a text cut back to a CR that opened a fence agrees with a fresh scan", () => {
    const shallow = resolveMarkdownLimits({ maxNesting: 1 });
    const scan = createMarkdownLimitsScanner(shallow);
    scan("a\n```**x\rb");
    const cut = "a\n```**x\r";
    expect(scan(cut)).toBe(exceedsMarkdownLimits(cut, shallow));
  });
});
