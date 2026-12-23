import { describe, expect, test } from "bun:test";
import {
  DEFAULT_MARKDOWN_LIMITS,
  exceedsMarkdownLimits,
} from "../src/markdown-limits";

const LENGTH = 199_000;
const NESTING = DEFAULT_MARKDOWN_LIMITS.maxNesting;
const SPANS = 200;
const SCAN_SLOWDOWN = 10;
const NOISE_FLOOR_MS = 50;
// Shapes the scan cannot prove shallow: runs that open and close at once,
// and unclosed openers. `_a` also re-reads in marked's e-mail rule.
const ADVERSARIAL_UNITS = ["*a*", "_a", "~a", "*a ", "a*b ", "*x__y*__"];
// Each nests this deep in marked 17 or micromark 4 (the deeper of the two),
// one level more than a scan that missed the named rule would count.
const MEASURED_DEPTHS: Array<[string, string, number]> = [
  ["a closer's unused part opens again", "*a**.*c**.", 2],
  ["marked forgets the previous character after a token", "www.a*.*", 1],
  ["a backslash inside an autolink escapes nothing", "www.a\\*. a**", 1],
  ["micromark opens a run before another delimiter", "a*_a__(\\)a*", 2],
  ["a run that opens and closes is never subtracted", "a*a** a)(*aa**.**", 2],
  ["a closer inside a code span closes nothing", "*a *b `c*` *d x* y* z*", 3],
  ["marked skips a `*` closer between `__` runs", "*a__b* c__ *x* x* *x", 2],
  ["an escape splits a long `~` run", "\\~~~<b>~~", 1],
  ["a URL may leave part of a long `~` run", "\\a@b.chttp://a\\~~~a~~", 1],
  ["CommonMark reads a tag name with `_` as text", "<a_ b=.*a.*aa*.a*.>", 2],
  [
    "a closer past a code span may still reopen",
    "*.`x`a****\\*a__a**\\a****`",
    2,
  ],
];

function fill(unit: string, length = LENGTH): string {
  return unit.repeat(Math.floor(length / unit.length));
}

function timed(run: () => void): number {
  const started = performance.now();
  run();
  return performance.now() - started;
}

function spans(make: (index: number) => string, separator = " "): string {
  return Array.from({ length: SPANS }, (_, index) => make(index)).join(
    separator,
  );
}

describe("ordinary emphasis in one paragraph stays parsed", () => {
  test(`${SPANS} italic, bold and underscore spans`, () => {
    expect(exceedsMarkdownLimits(spans(() => "a *b*"))).toBe(false);
    expect(exceedsMarkdownLimits(spans((i) => `**term${i}**, then`))).toBe(
      false,
    );
    expect(exceedsMarkdownLimits(spans((i) => `_x${i}_.`))).toBe(false);
    expect(exceedsMarkdownLimits(spans((i) => `~~old${i}~~ new`))).toBe(false);
  });

  test("mixed spans across the lines of one list item", () => {
    const line = (i: number) => `a *b${i}* and **c** (_d_), ***e***.`;
    expect(exceedsMarkdownLimits(`- ${spans(line, "\n")}`)).toBe(false);
  });

  test("the shapes the per-paragraph sum rejected", () => {
    expect(exceedsMarkdownLimits("a *b* ".repeat(NESTING + 1))).toBe(false);
    expect(exceedsMarkdownLimits(`- ${"a *b*\n".repeat(NESTING + 1)}`)).toBe(
      false,
    );
  });
});

describe("emphasis that may really nest still exceeds", () => {
  test("openers closed only after the nesting limit", () => {
    const nested = (count: number) =>
      `${"*a ".repeat(count)}b${"*".repeat(count)}`;
    expect(exceedsMarkdownLimits(nested(NESTING))).toBe(false);
    expect(exceedsMarkdownLimits(nested(NESTING + 1))).toBe(true);
  });

  test("a closer that may sit inside a link, escape, tag or code span", () => {
    const masks = [
      "[l](u) ",
      "\\* ",
      "<b> ",
      "www.x ",
      "`x ",
      "``x` ",
      "`a [b` ",
      "`x\ny` ",
      "`a | b` ",
    ];
    for (const mask of masks) {
      const text = `${mask}${"a *b* ".repeat(NESTING + 1)}`;
      expect([mask, exceedsMarkdownLimits(text)]).toEqual([mask, true]);
    }
  });

  test("a closed code span masks nothing after it", () => {
    for (const span of ["`x` ", "``a b`` ", "a **`x`** "]) {
      const text = `${span}${"a *b* ".repeat(NESTING + 1)}`;
      expect([span, exceedsMarkdownLimits(text)]).toEqual([span, false]);
    }
    const mixed = spans((i) => `**term${i}** \`code${i}\``);
    expect(exceedsMarkdownLimits(mixed)).toBe(false);
  });

  test("a closer inside a closed code span closes nothing outside it", () => {
    const inside = `a *b \`${"x* ".repeat(NESTING + 1)}\` ${"*c ".repeat(NESTING)}d${"*".repeat(NESTING + 1)}`;
    expect(exceedsMarkdownLimits(inside)).toBe(true);
  });

  test("the mask only reaches closers after it", () => {
    const text = `${"a *b* ".repeat(NESTING + 1)}\`x\``;
    expect(exceedsMarkdownLimits(text)).toBe(false);
  });

  for (const unit of ADVERSARIAL_UNITS) {
    test(`${JSON.stringify(unit)} at ${LENGTH} characters exceeds, in linear time`, () => {
      const markdown = fill(unit);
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
});

describe("the nesting bound covers every depth measured", () => {
  for (const [rule, markdown, depth] of MEASURED_DEPTHS) {
    test(rule, () => {
      const below = { ...DEFAULT_MARKDOWN_LIMITS, maxNesting: depth - 1 };
      expect(exceedsMarkdownLimits(markdown, below)).toBe(true);
    });
  }
});

// A code span is skipped only within one line and one table cell: the
// parsers split cells, and may start a block, before reading code spans.
describe("a code span the parsers split is not skipped", () => {
  const nestsTwo = [
    "A | B\n--- | ---\n`x | *a ` *b c* c*",
    "x `\n---\n*a ` *b c* c*",
  ];
  for (const markdown of nestsTwo) {
    test(JSON.stringify(markdown), () => {
      const one = { ...DEFAULT_MARKDOWN_LIMITS, maxNesting: 1 };
      expect(exceedsMarkdownLimits(markdown, one)).toBe(true);
    });
  }

  const DEPTH = 40;
  const body = `${"*a ".repeat(DEPTH)}\` ${"*b ".repeat(DEPTH)}${"c* ".repeat(2 * DEPTH)}`;
  const shapes: Record<string, string> = {
    "a table row": `A | B\n--- | ---\n\`x | ${body}`,
    "a quoted table row": `> A | B\n> --- | ---\n> \`x | ${body}`,
    "a table row in a list item": `- A | B\n  --- | ---\n  \`x | ${body}`,
    "a header row": `\`x | ${body}\n--- | ---`,
  };
  for (const boundary of ["> q", "---", "***", "==="]) {
    shapes[`a line ${JSON.stringify(boundary)} between the runs`] =
      `x \`\n${boundary}\n${body}`;
  }
  for (const [name, markdown] of Object.entries(shapes)) {
    test(`${name}: ${2 * DEPTH} levels exceed`, () => {
      expect(exceedsMarkdownLimits(markdown)).toBe(true);
    });
  }
});

// micromark lets a `*` run close when another attention marker precedes it,
// and CommonMark's rule of three then keeps some closers from using it.
describe("the rule of three after an attention marker", () => {
  const RULE_OF_THREE_DEPTHS: Array<[string, number]> = [
    ["b_*a** *a _ a**", 2],
    ["b~*a** *a _ a**", 2],
    ["b_**a e*. e* **f. d* d** a d** *e *e", 3],
    ["b_****a a**  a** *a **a *a  *a a*** a*b_*a a**** ", 7],
  ];
  for (const [markdown, depth] of RULE_OF_THREE_DEPTHS) {
    test(`${JSON.stringify(markdown)} nests ${depth} levels`, () => {
      const below = { ...DEFAULT_MARKDOWN_LIMITS, maxNesting: depth - 1 };
      expect(exceedsMarkdownLimits(markdown, below)).toBe(true);
    });
  }

  // A two-character closer skips the one-character `a*a` run (1 + 2 is a
  // multiple of 3) and closes the `**` after `_`: the `a*a` run, which may
  // open and close, is never taken back, so it still counts below the three
  // openers that follow.
  test("a closer never takes back a run that may open and close", () => {
    const markdown = "b_**a a*a c** *d *d *d e***";
    const three = { ...DEFAULT_MARKDOWN_LIMITS, maxNesting: 3 };
    expect(exceedsMarkdownLimits(markdown, three)).toBe(true);
  });

  test("ordinary spans next to another delimiter stay parsed", () => {
    expect(exceedsMarkdownLimits(spans((i) => `_x${i}_**y${i}**`))).toBe(false);
    expect(exceedsMarkdownLimits(spans((i) => `**a${i}**:*b${i}*`))).toBe(
      false,
    );
    expect(exceedsMarkdownLimits(spans((i) => `*_x${i}_*`))).toBe(false);
  });
});
