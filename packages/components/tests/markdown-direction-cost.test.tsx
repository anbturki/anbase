import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import type { ComponentProps } from "react";
import { Markdown } from "../src/markdown";

afterEach(cleanup);

// Unmatched `[` made streamdown's own per-block direction detection
// quadratic: about 16 s for this block under `dir="auto"`.
const BRACKET_BLOCK = "[".repeat(190_000);
const AUTO_SLOWDOWN = 3;
const NOISE_FLOOR_MS = 250;
const TIMEOUT_MS = 60_000;

function renderMs(props: ComponentProps<typeof Markdown>): number {
  const started = performance.now();
  render(<Markdown {...props} />);
  const elapsed = performance.now() - started;
  cleanup();
  return elapsed;
}

describe("Markdown direction detection cost", () => {
  test(
    'dir="auto" costs no more than a forced dir on one 190k-character bracket block',
    () => {
      const forced = renderMs({
        text: BRACKET_BLOCK,
        limits: false,
        dir: "ltr",
      });
      const auto = renderMs({ text: BRACKET_BLOCK, limits: false });
      expect(auto).toBeLessThan(forced * AUTO_SLOWDOWN + NOISE_FLOOR_MS);
    },
    TIMEOUT_MS,
  );
});
