import { expect, test } from "bun:test";
import { fromMarkdown, type MarkdownConversionOptions } from "../src/markdown";
import type { MarkdownMentions } from "../src/types";

const ADVERSARIAL_REPEAT = 40_000;
const SECOND_PATTERN_SLOWDOWN = 1.5;
const NESTED_EMPHASIS = 2_000;
const UNCLOSED_OPENERS = 20_000;
const NESTED_LIST_LEVELS = 1_000;
// Budgets are ratios against plain text of the same length parsed in the same
// test, so a loaded machine slows both sides alike; the floor absorbs timer
// noise when both runs take a few milliseconds.
const LINEAR_SLOWDOWN = 10;
const NOISE_FLOOR_MS = 50;

const brackets = "[".repeat(ADVERSARIAL_REPEAT);
const unterminated = "a".repeat(ADVERSARIAL_REPEAT);
const adversarial = `${brackets}user id="${unterminated}`;

const wiki: MarkdownMentions = {
  pattern: /\[\[(\w+):([\w-]+)\]\]/,
  write: (kind, id) => `[[${kind}:${id}]]`,
  read: () => undefined,
};

function timed(run: () => void): number {
  const started = performance.now();
  run();
  return performance.now() - started;
}

function expectLinear(
  markdown: string,
  mentions?: MarkdownMentions,
  options?: MarkdownConversionOptions,
): void {
  const plainText = "a".repeat(markdown.length);
  const plain = timed(() => fromMarkdown(plainText, mentions, options));
  const measured = timed(() => fromMarkdown(markdown, mentions, options));
  const budget = Math.max(plain * LINEAR_SLOWDOWN, NOISE_FLOOR_MS);
  expect(measured).toBeLessThan(budget);
}

test("many unmatched brackets parse in linear time", () => {
  expectLinear(adversarial);
});

// Registering a second pattern's tokenizers on one shared marked instance
// roughly doubled every later parse.
test("a second mention pattern does not slow the first one down", () => {
  const alone = timed(() => fromMarkdown(adversarial));
  fromMarkdown("x", wiki);
  const afterSecond = timed(() => fromMarkdown(adversarial));
  const budget = Math.max(
    alone * SECOND_PATTERN_SLOWDOWN,
    alone + NOISE_FLOOR_MS,
  );
  expect(afterSecond).toBeLessThan(budget);
  expectLinear(adversarial, wiki);
});

const nestedEmphasis = `${"*a ".repeat(NESTED_EMPHASIS)}b${"*".repeat(NESTED_EMPHASIS)}`;

function nestedList(levels: number): string {
  const lines = Array.from({ length: levels }, (_, level) => {
    return `${"  ".repeat(level)}- x`;
  });
  return lines.join("\n");
}

test("deeply nested emphasis costs what plain text of its length costs", () => {
  expectLinear(nestedEmphasis);
});

test("many unclosed emphasis openers parse in linear time", () => {
  expectLinear("*a ".repeat(UNCLOSED_OPENERS));
});

test("a deeply nested list is bounded by nesting even with no length cap", () => {
  const options = { maxMarkdownLength: Number.POSITIVE_INFINITY };
  expectLinear(nestedList(NESTED_LIST_LEVELS), undefined, options);
});
