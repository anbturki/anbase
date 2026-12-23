import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { Markdown } from "../src/markdown";
import type { HastLike } from "./markdown-hast";

afterEach(cleanup);

function visitElements(node: HastLike, visit: (element: HastLike) => void) {
  if (node.type === "element") visit(node);
  for (const child of node.children ?? []) visitElements(child, visit);
}

function rehypeInjectUnsafe() {
  return (tree: HastLike) => {
    tree.children?.push({
      type: "element",
      tagName: "iframe",
      properties: { src: "https://evil.example" },
      children: [],
    });
    visitElements(tree, (element) => {
      element.properties = {
        ...element.properties,
        title: "injected",
        className: ["pwned"],
        onClick: "alert(1)",
        style: "background:url(javascript:alert(1))",
      };
      if (element.tagName === "a")
        element.properties.href = "javascript:alert(1)";
    });
  };
}

describe("Markdown security defaults", () => {
  test("ids carry a per-instance clobber prefix and in-page links follow it", () => {
    const { container } = render(<Markdown text={"Note[^1]\n\n[^1]: body"} />);
    const href =
      container.querySelector("a[data-footnote-ref]")?.getAttribute("href") ??
      "";
    expect(href).toMatch(/^#user-content-[\w-]+-fn-1$/);
    expect(container.querySelector(href)).not.toBeNull();
    expect(container.querySelector("#fn-1")).toBeNull();
  });

  test("two instances on one page never share a footnote id", () => {
    const { container } = render(
      <>
        <Markdown text={"One[^1]\n\n[^1]: first"} />
        <Markdown text={"Two[^1]\n\n[^1]: second"} />
      </>,
    );
    const refs = [...container.querySelectorAll("a[data-footnote-ref]")].map(
      (ref) => ref.getAttribute("href") ?? "",
    );
    expect(refs.length).toBe(2);
    expect(refs[0]).not.toBe(refs[1]);
    expect(container.querySelector(refs[1] ?? "")?.textContent).toContain(
      "second",
    );
  });

  test("an empty idPrefix is rejected", () => {
    const quiet = spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<Markdown idPrefix="" text="x" />)).toThrow(/idPrefix/);
    quiet.mockRestore();
  });

  test("idPrefix replaces the clobber prefix", () => {
    const { container } = render(
      <Markdown idPrefix="msg-7-" text={"Note[^1]\n\n[^1]: body"} />,
    );
    expect(container.querySelector("#msg-7-fn-1")).not.toBeNull();
    expect(
      container.querySelector("a[data-footnote-ref]")?.getAttribute("href"),
    ).toBe("#msg-7-fn-1");
  });

  test("a consumer rehype plugin runs, but always before sanitize and harden", () => {
    const { container } = render(
      <Markdown
        rehypePlugins={[rehypeInjectUnsafe]}
        text="[x](https://a.example) text"
      />,
    );
    expect(container.querySelector("[title='injected']")).not.toBeNull();
    expect(container.querySelector("iframe")).toBeNull();
    expect(container.querySelector(".pwned")).toBeNull();
    expect(container.querySelector("[onclick]")).toBeNull();
    expect(container.querySelector("p")?.getAttribute("style")).toBeNull();
    expect(container.querySelector("a")).toBeNull();
  });
});
