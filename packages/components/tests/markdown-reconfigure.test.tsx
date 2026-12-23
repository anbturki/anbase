import { afterEach, describe, expect, mock, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { type ComponentProps, useEffect } from "react";
import { Markdown, type MarkdownComponents } from "../src/markdown";

afterEach(cleanup);

function Loud({ children }: ComponentProps<"strong">) {
  return <strong data-testid="loud">{children}</strong>;
}

describe("Markdown configuration after mount", () => {
  test("changing only components takes effect without new text", () => {
    const { rerender } = render(<Markdown text="**b**" />);
    expect(screen.queryByTestId("loud")).toBeNull();
    rerender(<Markdown components={{ strong: Loud }} text="**b**" />);
    expect(screen.getByTestId("loud").textContent).toBe("b");
  });

  test("changing only linkProtocols takes effect without new text", () => {
    const text = "[call](tel:+15555550100)";
    const { container, rerender } = render(<Markdown text={text} />);
    expect(container.querySelector("a")).toBeNull();
    rerender(<Markdown linkProtocols={["https", "tel"]} text={text} />);
    expect(container.querySelector("a")?.getAttribute("href")).toBe(
      "tel:+15555550100",
    );
  });

  test("changing only linkTarget and linkRel takes effect without new text", () => {
    const text = "[a](https://a.example)";
    const { container, rerender } = render(<Markdown text={text} />);
    rerender(<Markdown linkTarget="_self" linkRel="nofollow" text={text} />);
    const link = container.querySelector("a");
    expect(link?.getAttribute("target")).toBe("_self");
    expect(link?.getAttribute("rel")).toBe("nofollow");
    expect(link?.textContent).toBe("a");
  });

  test("an equal inline components object does not remount the tree", () => {
    const mounts = mock(() => {});
    function Counted({ children }: ComponentProps<"em">) {
      useEffect(mounts, []);
      return <em>{children}</em>;
    }
    const components = (): MarkdownComponents => ({ em: Counted });
    const { rerender } = render(
      <Markdown components={components()} text="*a*" />,
    );
    rerender(<Markdown components={components()} text="*a*" />);
    rerender(<Markdown components={components()} text="*a* b" />);
    expect(mounts).toHaveBeenCalledTimes(1);
  });
});
