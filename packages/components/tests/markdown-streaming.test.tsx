import { afterEach, describe, expect, mock, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { Markdown, type MarkdownComponents } from "../src/markdown";

afterEach(cleanup);

describe("Markdown streaming", () => {
  test("streaming sets aria-busy", () => {
    render(<Markdown streaming text="hi" data-testid="md" />);
    expect(screen.getByTestId("md").getAttribute("aria-busy")).toBe("true");
  });

  test("a caller's aria-busy overrides the streaming default", () => {
    render(<Markdown streaming aria-busy={false} text="hi" data-testid="md" />);
    expect(screen.getByTestId("md").getAttribute("aria-busy")).toBe("false");
  });

  test("data-prose cannot be overridden by a spread prop", () => {
    const props = { "data-prose": "x" };
    render(<Markdown {...props} text="hi" data-testid="md" />);
    expect(screen.getByTestId("md").getAttribute("data-prose")).toBe("");
  });

  test("a half-streamed bold is closed, not shown as markers", () => {
    const { container } = render(<Markdown streaming text="some **bo" />);
    expect(container.querySelector("strong")?.textContent).toBe("bo");
    expect(container.textContent).not.toContain("**");
  });

  test("heal={false} leaves unfinished markers as text", () => {
    const { container } = render(
      <Markdown streaming heal={false} text="some **bo" />,
    );
    expect(container.querySelector("strong")).toBeNull();
    expect(container.textContent).toContain("**bo");
  });

  test.each(["see [li", "see [link](htt", "see [link](https://a.exa"])(
    "a half link %p never flashes a blocked marker",
    (text) => {
      const { container } = render(<Markdown streaming text={text} />);
      expect(container.textContent).not.toContain("[blocked]");
      expect(container.textContent).not.toContain("streamdown:");
      expect(container.querySelector("a")).toBeNull();
    },
  );

  test("appending text re-renders only the last block", () => {
    const renders = mock(() => {});
    function CountedCode({ children }: ComponentProps<"code">) {
      renders();
      return <code>{children}</code>;
    }
    const components: MarkdownComponents = { code: CountedCode };
    const head = "```\nfirst\n```\n\nsecond para";
    const { rerender } = render(
      <Markdown streaming components={components} text={head} />,
    );
    rerender(
      <Markdown streaming components={components} text={`${head} grows`} />,
    );
    rerender(
      <Markdown
        streaming
        components={components}
        text={`${head} grows more`}
      />,
    );
    expect(renders).toHaveBeenCalledTimes(1);
  });

  test("an open fence renders as code with no copy button until it closes", () => {
    const { container, rerender } = render(
      <Markdown streaming text={"```ts\nconst a"} />,
    );
    expect(
      container.querySelector("code[data-language='ts']")?.textContent,
    ).toBe("const a");
    expect(screen.queryByRole("button", { name: "Copy code" })).toBeNull();
    rerender(<Markdown streaming text={"```ts\nconst a = 1;\n```"} />);
    expect(screen.getByRole("button", { name: "Copy code" })).toBeTruthy();
  });
});
