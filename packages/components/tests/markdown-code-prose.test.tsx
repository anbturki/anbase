import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { cleanup, render } from "@testing-library/react";
import { Markdown } from "../src/markdown";
import {
  MARKDOWN_CODE_BLOCK_PROSE_CLASSES,
  MARKDOWN_CODE_BLOCK_WHITE_SPACE_CLASS,
} from "../src/markdown/blocks";

afterEach(cleanup);

describe("code blocks read the [data-prose] pre tokens", () => {
  const FENCE = "```\nx\n```";
  const codeBlock = (container: HTMLElement) =>
    container.querySelector<HTMLElement>("[data-prose-ignore]");
  const classes = (element: HTMLElement | null) =>
    (element?.className ?? "").split(/\s+/);

  test("the token classes replace CodeBlock's own radius and border", () => {
    const { container } = render(<Markdown text={FENCE} />);
    const list = classes(codeBlock(container));
    for (const token of MARKDOWN_CODE_BLOCK_PROSE_CLASSES.split(" ")) {
      expect(list).toContain(token);
    }
    expect(list).toContain(MARKDOWN_CODE_BLOCK_WHITE_SPACE_CLASS);
    expect(list).not.toContain("rounded-lg");
    expect(list).not.toContain("border");
    expect(list).not.toContain("border-border");
  });

  test("the block reads left to right as an isolated run, whatever the text direction", () => {
    const { container } = render(<Markdown dir="rtl" text={FENCE} />);
    const list = classes(codeBlock(container));
    expect(list).toContain(
      "[direction:var(--prose-pre-direction,var(--prose-code-direction,ltr))]",
    );
    expect(list).toContain("[unicode-bidi:isolate]");
    expect(list).toContain("text-start");
  });

  test("a codeBlockProps className still wins over the token classes", () => {
    const { container } = render(
      <Markdown text={FENCE} codeBlockProps={{ className: "rounded-none" }} />,
    );
    const list = classes(codeBlock(container));
    expect(list).toContain("rounded-none");
    expect(list).not.toContain(
      "rounded-[var(--prose-pre-radius,var(--radius))]",
    );
  });

  test("an explicit wrap prop beats --prose-pre-white-space", () => {
    const { container } = render(
      <Markdown text={FENCE} codeBlockProps={{ wrap: true }} />,
    );
    expect(classes(codeBlock(container))).not.toContain(
      MARKDOWN_CODE_BLOCK_WHITE_SPACE_CLASS,
    );
    expect(container.querySelector("pre")?.className).toContain(
      "whitespace-pre-wrap",
    );
  });

  test("each fallback matches the editor's pre rule in tokens.css", () => {
    const tokensCss = readFileSync(
      new URL("../../ui/tokens.css", import.meta.url),
      "utf8",
    );
    const preRule =
      /:where\(pre\):not\([^{]*\{([^}]*)\}/.exec(tokensCss)?.[1] ?? "";
    const fallbacksIn = (css: string) => {
      const found = new Map<string, string>();
      for (const match of css.matchAll(
        /var\(\s*(--prose-pre-[\w-]+)\s*,((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)/g,
      )) {
        found.set(match[1] ?? "", (match[2] ?? "").replace(/[\s_]+/g, ""));
      }
      return found;
    };
    const classSide = fallbacksIn(
      `${MARKDOWN_CODE_BLOCK_PROSE_CLASSES} ${MARKDOWN_CODE_BLOCK_WHITE_SPACE_CLASS}`,
    );
    const cssSide = fallbacksIn(preRule);
    expect([...cssSide.keys()].sort()).toEqual([
      "--prose-pre-bg",
      "--prose-pre-border-color",
      "--prose-pre-border-width",
      "--prose-pre-color",
      "--prose-pre-direction",
      "--prose-pre-line-height",
      "--prose-pre-radius",
      "--prose-pre-white-space",
    ]);
    for (const [token, fallback] of cssSide) {
      expect([token, classSide.get(token)]).toEqual([token, fallback]);
    }
  });
});
