import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { MARKDOWN_DIRECTIONS, Markdown } from "../src/markdown";
import { MarkdownPlainText } from "../src/markdown/plain-text";

afterEach(cleanup);

const ARABIC = "مرحبا بالعالم";
// The last paragraph starts left to right but is mostly right to left: the
// browser's own `dir="auto"` would pick ltr, streamdown's block rule rtl.
const TEXT = `hello there\n\n${ARABIC}\n\nHi ${ARABIC}`;
const OVER_LIMIT = { maxLength: 0 };
const EXPECTED = {
  auto: ["ltr", "rtl", "rtl"],
  ltr: ["ltr", "ltr", "ltr"],
  rtl: ["rtl", "rtl", "rtl"],
} as const;

function paragraphDirections(container: HTMLElement): (string | null)[] {
  return [...container.querySelectorAll("p")].map(
    (p) => p.closest("[dir]")?.getAttribute("dir") ?? null,
  );
}

describe("plain-text fallback direction", () => {
  for (const dir of MARKDOWN_DIRECTIONS) {
    test(`dir="${dir}" gives each single-paragraph block the direction it gets when rendered`, () => {
      const rendered = render(<Markdown text={TEXT} dir={dir} />);
      const renderedDirs = paragraphDirections(rendered.container);
      expect(
        rendered.container.querySelector("[data-prose-block] p"),
      ).not.toBeNull();
      cleanup();
      const fallback = render(
        <Markdown text={TEXT} dir={dir} limits={OVER_LIMIT} />,
      );
      const fallbackDirs = paragraphDirections(fallback.container);
      expect(renderedDirs).toEqual([...EXPECTED[dir]]);
      expect(fallbackDirs).toEqual(renderedDirs);
      for (const p of fallback.container.querySelectorAll("p")) {
        expect(p.hasAttribute("dir")).toBe(true);
      }
    });
  }

  test("MarkdownPlainText without dir sets none, so paragraphs inherit", () => {
    const { container } = render(<MarkdownPlainText text={TEXT} />);
    expect(container.querySelector("[dir]")).toBeNull();
  });
});
