import { afterEach, describe, expect, test } from "bun:test";
import { BORDER_WIDTH_CLASSES } from "@anbase/ui";
import { cleanup, render, screen } from "@testing-library/react";
import { CodeBlock } from "../src/code-block";

afterEach(cleanup);

describe("CodeBlock", () => {
  test("renders the code verbatim inside pre > code", () => {
    const code = "const a = 1;\n  return a;";
    const { container } = render(<CodeBlock code={code} />);
    const el = container.querySelector("pre > code");
    expect(el?.textContent).toBe(code);
  });

  test("shows a copy button by default", () => {
    render(<CodeBlock code="x" />);
    expect(screen.getByRole("button", { name: "Copy code" })).toBeTruthy();
  });

  test("showCopy=false hides the copy button", () => {
    render(<CodeBlock code="x" showCopy={false} />);
    expect(screen.queryByRole("button", { name: "Copy code" })).toBeNull();
  });

  test("language lands on data-language only", () => {
    const { container } = render(<CodeBlock code="x" language="ts" />);
    expect(container.querySelector("code")?.getAttribute("data-language")).toBe(
      "ts",
    );
  });

  test("filename renders a header that carries the copy button", () => {
    render(<CodeBlock code="x" filename="index.ts" />);
    const name = screen.getByText("index.ts");
    const button = screen.getByRole("button", { name: "Copy code" });
    expect(name.parentElement?.contains(button)).toBe(true);
    expect(button.className).not.toContain("absolute");
  });

  function classesOf(element: Element | null): string[] {
    if (!(element instanceof HTMLElement)) throw new Error("not rendered");
    return element.className.split(" ");
  }

  test("the border and the header rule follow --border-width", () => {
    const { container } = render(<CodeBlock code="x" filename="index.ts" />);
    const rootClasses = classesOf(container.firstElementChild);
    const headerClasses = classesOf(
      container.querySelector("[data-slot=code-block-header]"),
    );
    expect(rootClasses).toContain(BORDER_WIDTH_CLASSES.all);
    expect(rootClasses).not.toContain("border");
    expect(headerClasses).toContain(BORDER_WIDTH_CLASSES.bottom);
    expect(headerClasses).not.toContain("border-b");
  });

  test("headerClassName merges onto the filename header", () => {
    const { container } = render(
      <CodeBlock
        code="x"
        filename="index.ts"
        headerClassName="border-b-[length:1px]"
      />,
    );
    const headerClasses = classesOf(
      container.querySelector("[data-slot=code-block-header]"),
    );
    expect(headerClasses).toContain("border-b-[length:1px]");
    expect(headerClasses).not.toContain(BORDER_WIDTH_CLASSES.bottom);
  });

  test("maxHeight and wrap reach the content surface", () => {
    const { container } = render(<CodeBlock code="x" maxHeight="10rem" wrap />);
    const surface = container.querySelector<HTMLElement>(
      "[data-slot=content-surface]",
    );
    expect(surface?.style.maxHeight).toBe("10rem");
    expect(container.querySelector("pre")?.className).toContain(
      "whitespace-pre-wrap",
    );
  });

  test("does not wrap by default", () => {
    const { container } = render(<CodeBlock code="x" />);
    expect(container.querySelector("pre")?.className).not.toContain(
      "whitespace-pre-wrap",
    );
  });

  test("copyLabel renames the copy button", () => {
    render(<CodeBlock code="x" copyLabel="Copier le code" />);
    expect(screen.getByRole("button", { name: "Copier le code" })).toBeTruthy();
  });

  test("remaining props land on the root element", () => {
    const { container } = render(
      <CodeBlock code="x" id="snippet" data-testid="root" className="mt-2" />,
    );
    const root = container.firstElementChild;
    expect(root?.id).toBe("snippet");
    expect(root?.getAttribute("data-testid")).toBe("root");
    expect(root?.className).toContain("mt-2");
  });
});
