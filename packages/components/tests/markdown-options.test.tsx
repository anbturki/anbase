import { afterEach, describe, expect, mock, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { type ComponentProps, useEffect } from "react";
import { Markdown, type MarkdownComponents } from "../src/markdown";

afterEach(cleanup);

interface TreeLike {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: TreeLike[];
}

function walk(node: TreeLike, visit: (node: TreeLike) => void) {
  visit(node);
  for (const child of node.children ?? []) walk(child, visit);
}

function replaceText(value: string) {
  return () => (tree: TreeLike) =>
    walk(tree, (node) => {
      if (node.type === "text") node.value = value;
    });
}

function rehypeWrapCode() {
  return (tree: TreeLike) =>
    walk(tree, (node) => {
      if (node.tagName !== "code") return;
      node.children = [
        {
          type: "element",
          tagName: "span",
          properties: {},
          children: node.children ?? [],
        },
      ];
    });
}

function remarkEmitHtml() {
  return (tree: TreeLike) => {
    tree.children?.push({ type: "html", value: "<b onclick=alert(1)>x</b>" });
  };
}

function withClass(options: { cls: string }) {
  return (tree: TreeLike) =>
    walk(tree, (node) => {
      if (node.tagName === "p") node.properties = { title: options.cls };
    });
}

describe("healing only while streaming", () => {
  test("a finished message keeps literal asterisks", () => {
    const { container } = render(<Markdown text="2 ** 10 is 1024" />);
    expect(container.textContent).toBe("2 ** 10 is 1024");
  });

  test("flipping streaming off re-renders the text un-healed", () => {
    const { container, rerender } = render(<Markdown streaming text="a **b" />);
    expect(container.querySelector("strong")?.textContent).toBe("b");
    rerender(<Markdown text="a **b" />);
    expect(container.querySelector("strong")).toBeNull();
    expect(container.textContent).toBe("a **b");
  });
});

describe("plugins", () => {
  test("code copied from a highlighted block is its full text", () => {
    const writes = mock((_text: string) => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: writes },
    });
    const { container } = render(
      <Markdown
        rehypePlugins={[rehypeWrapCode]}
        text={"```\nconst a = 1;\n```"}
      />,
    );
    expect(container.querySelector("pre code")?.textContent).toBe(
      "const a = 1;",
    );
    fireEvent.click(screen.getByRole("button", { name: "Copy code" }));
    expect(writes).toHaveBeenCalledWith("const a = 1;");
  });

  test("two anonymous plugins never share a cached processor", () => {
    const { container } = render(
      <>
        <Markdown
          idPrefix="same-"
          rehypePlugins={[replaceText("AAA")]}
          text="x"
        />
        <Markdown
          idPrefix="same-"
          rehypePlugins={[replaceText("BBB")]}
          text="x"
        />
      </>,
    );
    const texts = [...container.querySelectorAll("p")].map(
      (p) => p.textContent,
    );
    expect(texts).toEqual(["AAA", "BBB"]);
  });

  test("an inline tuple with equal options does not remount the tree", () => {
    const mounts = mock(() => {});
    function Counted({ children }: ComponentProps<"em">) {
      useEffect(mounts, []);
      return <em>{children}</em>;
    }
    const components: MarkdownComponents = { em: Counted };
    const { rerender } = render(
      <Markdown
        components={components}
        rehypePlugins={[[withClass, { cls: "x" }]]}
        text="*a*"
      />,
    );
    rerender(
      <Markdown
        components={components}
        rehypePlugins={[[withClass, { cls: "x" }]]}
        text="*a*"
      />,
    );
    expect(mounts).toHaveBeenCalledTimes(1);
    rerender(
      <Markdown
        components={components}
        rehypePlugins={[[withClass, { cls: "y" }]]}
        text="*a*"
      />,
    );
    expect(mounts).toHaveBeenCalledTimes(2);
  });

  test("a remark plugin emitting html nodes still renders them as text", () => {
    const { container } = render(
      <Markdown remarkPlugins={[remarkEmitHtml]} text="a" />,
    );
    expect(container.querySelector("b")).toBeNull();
    expect(container.textContent).toContain("<b onclick=alert(1)>x</b>");
  });
});
