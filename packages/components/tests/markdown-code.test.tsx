import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { Markdown } from "../src/markdown";

afterEach(cleanup);

describe("Markdown code", () => {
  test("fenced code renders through CodeBlock with a copy button", () => {
    const { container } = render(
      <Markdown text={"```ts\nconst a = 1;\n```"} />,
    );
    const code = container.querySelector("code[data-language='ts']");
    expect(code?.textContent).toBe("const a = 1;");
    expect(code?.closest("[data-prose-ignore]")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Copy code" })).toBeTruthy();
  });

  test("inline code is a plain code element", () => {
    const { container } = render(<Markdown text="use `x` here" />);
    const code = container.querySelector("p code");
    expect(code?.textContent).toBe("x");
    expect(code?.getAttribute("data-language")).toBeNull();
  });

  test("codeBlockProps and labels.copyCode reach the code block", () => {
    const labelled = render(
      <Markdown labels={{ copyCode: "Copier" }} text={"```\nx\n```"} />,
    );
    expect(labelled.getByRole("button", { name: "Copier" })).toBeTruthy();
    cleanup();
    const hidden = render(
      <Markdown
        codeBlockProps={{ showCopy: false, wrap: true }}
        text={"```\nx\n```"}
      />,
    );
    expect(hidden.queryByRole("button")).toBeNull();
  });

  test("components.code replaces the block renderer only", () => {
    function Plain({ children }: ComponentProps<"code">) {
      return <pre data-testid="custom">{children}</pre>;
    }
    const { container } = render(
      <Markdown
        components={{ code: Plain }}
        text={"```\nblock\n```\n\nand `inline`"}
      />,
    );
    expect(screen.getByTestId("custom").textContent).toContain("block");
    expect(container.querySelector("p code")?.textContent).toBe("inline");
  });
});
