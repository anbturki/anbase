import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { Markdown } from "../src/markdown";

afterEach(cleanup);

const RENDER_SLOWDOWN = 10;
const NOISE_FLOOR_MS = 100;
const PLAIN_TEXT = "a ".repeat(10_000);
// Each rendered through Markdown for seconds before list items and blocks
// were costed (marked 17.0.6 under JavaScriptCore).
const COSTLY: Array<[string, string]> = [
  ["a list item with 10,000 lazy lines", `1. ${"a\n".repeat(10_000)}`],
  ["66,666 short paragraphs", "a\n\n".repeat(66_666)],
  [
    "quotes and lists alternating",
    "- > ".repeat(15).concat("a\n").repeat(3_200),
  ],
];

function rawText(text: string) {
  return <pre data-testid="raw">{text}</pre>;
}

function timed(run: () => void): number {
  const started = performance.now();
  run();
  return performance.now() - started;
}

describe("Markdown over the list item and block limits", () => {
  for (const [name, text] of COSTLY) {
    test(`${name} renders as plain text in about the time of plain text`, () => {
      const plain = timed(() => render(<Markdown text={PLAIN_TEXT} />));
      cleanup();
      const measured = timed(() => {
        render(<Markdown text={text} renderFallback={rawText} />);
      });
      expect(screen.getByTestId("raw").textContent).toBe(text);
      expect(measured).toBeLessThan(
        Math.max(plain * RENDER_SLOWDOWN, NOISE_FLOOR_MS),
      );
    });
  }
});
