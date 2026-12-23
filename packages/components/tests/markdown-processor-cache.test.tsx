import { afterEach, describe, expect, mock, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { type ComponentProps, useEffect } from "react";
import { Markdown, type MarkdownComponents } from "../src/markdown";
import type { HastLike } from "./markdown-hast";

afterEach(cleanup);

function mapText(node: HastLike, map: (value: string) => string) {
  if (node.type === "text" && node.value !== undefined) {
    node.value = map(node.value);
  }
  for (const child of node.children ?? []) mapText(child, map);
}

function rehypeMap(options: { map: (value: string) => string }) {
  return (tree: HastLike) => mapText(tree, options.map);
}

function rehypeReplace(options: { pattern: RegExp; with: string }) {
  return (tree: HastLike) =>
    mapText(tree, (value) => value.replace(options.pattern, options.with));
}

function remarkReplaceWith(text: string) {
  return () => (tree: HastLike) => mapText(tree, () => text);
}

const toUpper = (value: string) => value.toUpperCase();
const toStars = (value: string) => value.replace(/./g, "*");

function paragraphs(container: HTMLElement): (string | null)[] {
  return [...container.querySelectorAll("p")].map((p) => p.textContent);
}

describe("processor cache identity", () => {
  test("rehype options differing only by a function render their own output", () => {
    const { container } = render(
      <>
        <Markdown
          idPrefix="same-"
          rehypePlugins={[[rehypeMap, { map: () => "AAA" }]]}
          text="x"
        />
        <Markdown
          idPrefix="same-"
          rehypePlugins={[[rehypeMap, { map: () => "BBB" }]]}
          text="x"
        />
      </>,
    );
    expect(paragraphs(container)).toEqual(["AAA", "BBB"]);
  });

  test("rehype options differing only by a RegExp render their own output", () => {
    const { container } = render(
      <>
        <Markdown
          idPrefix="same-"
          rehypePlugins={[[rehypeReplace, { pattern: /x/, with: "Q" }]]}
          text="xy"
        />
        <Markdown
          idPrefix="same-"
          rehypePlugins={[[rehypeReplace, { pattern: /y/, with: "Q" }]]}
          text="xy"
        />
      </>,
    );
    expect(paragraphs(container)).toEqual(["Qy", "xQ"]);
  });

  test("two anonymous remark plugins render their own output", () => {
    const { container } = render(
      <>
        <Markdown
          idPrefix="same-"
          remarkPlugins={[remarkReplaceWith("AAA")]}
          text="x"
        />
        <Markdown
          idPrefix="same-"
          remarkPlugins={[remarkReplaceWith("BBB")]}
          text="x"
        />
      </>,
    );
    expect(paragraphs(container)).toEqual(["AAA", "BBB"]);
  });

  test("equal inline data keeps the tree; a swapped option function remounts it", () => {
    const mounts = mock(() => {});
    function Counted({ children }: ComponentProps<"em">) {
      useEffect(mounts, []);
      return <em>{children}</em>;
    }
    const components: MarkdownComponents = { em: Counted };
    const view = (map: (value: string) => string) => (
      <Markdown
        components={components}
        rehypePlugins={[[rehypeMap, { map, label: "same" }]]}
        text="*ab*"
      />
    );
    const { container, rerender } = render(view(toUpper));
    rerender(view(toUpper));
    expect(mounts).toHaveBeenCalledTimes(1);
    rerender(view(toStars));
    expect(mounts).toHaveBeenCalledTimes(2);
    expect(container.querySelector("em")?.textContent).toBe("**");
  });
});
