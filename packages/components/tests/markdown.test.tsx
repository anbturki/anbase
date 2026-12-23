import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { Markdown } from "../src/markdown";

afterEach(cleanup);

interface MdastLike {
  type: string;
  value?: string;
  children?: MdastLike[];
}

function remarkShout() {
  return (tree: MdastLike) => {
    const walk = (node: MdastLike) => {
      if (node.type === "text" && node.value !== undefined) {
        node.value = node.value.toUpperCase();
      }
      for (const child of node.children ?? []) walk(child);
    };
    walk(tree);
  };
}

describe("Markdown rendering", () => {
  test("the root carries data-prose, aria-busy, className and spread props", () => {
    const { container } = render(
      <Markdown text="hi" className="bubble" id="m1" data-testid="md" />,
    );
    const root = screen.getByTestId("md");
    expect(root).toBe(container.firstElementChild as HTMLElement);
    expect(root.hasAttribute("data-prose")).toBe(true);
    expect(root.getAttribute("aria-busy")).toBe("false");
    expect(root.className).toBe("bubble");
    expect(root.id).toBe("m1");
  });

  test("elements render without streamdown's own classes", () => {
    const { container } = render(
      <Markdown text={"# T\n\n- a\n\n> q\n\n**b** and `c`\n\n---"} />,
    );
    for (const selector of [
      "h1",
      "ul",
      "li",
      "blockquote",
      "strong",
      "code",
      "hr",
    ]) {
      const element = container.querySelector(selector);
      expect(element).not.toBeNull();
      expect(element?.getAttribute("class")).toBeNull();
      expect(element?.hasAttribute("data-streamdown")).toBe(false);
    }
  });

  // happy-dom ignores `inherit`, so the cascade itself is proven by compiling
  // the class; this pins the class on the wrapper.
  test("streamdown's wrapper inherits white-space with an important reset", () => {
    const { container } = render(<Markdown text="hi" />);
    const wrapper = container.querySelector("[data-prose] > div");
    expect(wrapper?.classList.contains("[white-space:inherit]!")).toBe(true);
    expect(wrapper?.classList.contains("contents")).toBe(true);
  });

  test("every block sits in a transparent data-prose-block wrapper", () => {
    const { container } = render(<Markdown text={"one\n\ntwo"} />);
    const wrappers = [...container.querySelectorAll("[data-prose-block]")];
    const filled = wrappers.filter((wrapper) => wrapper.childElementCount);
    expect(filled.map((wrapper) => wrapper.firstElementChild?.tagName)).toEqual(
      ["P", "P"],
    );
    for (const wrapper of wrappers) {
      expect(wrapper.className).toBe("");
      expect(wrapper.querySelector("[style]")).toBeNull();
    }
  });

  test("dir defaults to auto per block, and can be forced", () => {
    const auto = render(<Markdown text={"hello\n\nمرحبا بالعالم"} />);
    const dirs = [...auto.container.querySelectorAll("[dir]")]
      .filter((el) => el.childElementCount)
      .map((el) => el.getAttribute("dir"));
    expect(dirs).toEqual(["ltr", "rtl"]);
    cleanup();
    const { container } = render(<Markdown dir="rtl" text="hello" />);
    expect(container.querySelector("[dir]")?.getAttribute("dir")).toBe("rtl");
  });

  test("gfm tables render in a scroll wrapper; gfm={false} turns them off", () => {
    const table = "| a | b |\n|---|---|\n| 1 | 2 |";
    const on = render(<Markdown text={table} />);
    const wrapper = on.container.querySelector("[data-slot='markdown-table']");
    expect(wrapper?.className).toContain("overflow-x-auto");
    expect(wrapper?.querySelector("table")).not.toBeNull();
    cleanup();
    const off = render(<Markdown gfm={false} text={table} />);
    expect(off.container.querySelector("table")).toBeNull();
  });

  test("remark plugins run after the built-in ones", () => {
    const { container } = render(
      <Markdown remarkPlugins={[remarkShout]} text="quiet" />,
    );
    expect(container.textContent).toContain("QUIET");
  });

  test("headingOffset shifts levels and clamps at h6", () => {
    const shifted = render(
      <Markdown headingOffset={2} text={"# One\n\n###### Six"} />,
    );
    expect(shifted.container.querySelector("h3")?.textContent).toBe("One");
    expect(shifted.container.querySelectorAll("h6").length).toBe(1);
    cleanup();
    const plain = render(<Markdown headingOffset={Number.NaN} text="# One" />);
    expect(plain.container.querySelector("h1")?.textContent).toBe("One");
  });
});
