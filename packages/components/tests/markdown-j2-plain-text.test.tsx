import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { Markdown } from "../src/markdown";
import { MarkdownPlainText } from "../src/markdown/plain-text";

afterEach(cleanup);

function paragraphs(container: HTMLElement): (string | null)[] {
  return [...container.querySelectorAll("p")].map((p) => p.textContent);
}

describe("MarkdownPlainText", () => {
  test("CRLF and lone CR line endings become LF before splitting", () => {
    const { container } = render(
      <MarkdownPlainText text={"a\r\nb\r\n\r\nc\rd\r\re"} />,
    );
    expect(paragraphs(container)).toEqual(["a\nb", "c\nd", "e"]);
    expect(container.textContent).not.toContain("\r");
  });

  test("other props land once, on a transparent block wrapper", () => {
    const { container } = render(
      <MarkdownPlainText
        id="fallback"
        data-testid="plain"
        aria-label="Raw reply"
        text={"one\n\ntwo\n\nthree"}
        className="text-muted-foreground"
      />,
    );
    expect(container.querySelectorAll("#fallback")).toHaveLength(1);
    const wrapper = container.querySelector("#fallback");
    expect(wrapper?.tagName).toBe("DIV");
    expect(wrapper?.hasAttribute("data-prose-block")).toBe(true);
    expect(wrapper?.getAttribute("aria-label")).toBe("Raw reply");
    expect(container.querySelectorAll("[data-testid='plain']")).toHaveLength(1);
    for (const p of container.querySelectorAll("p")) {
      expect(p.id).toBe("");
      expect(p.className).toBe("whitespace-pre-wrap text-muted-foreground");
    }
  });

  test("the over-limit default sits in the data-prose root", () => {
    const { container } = render(
      <Markdown id="reply" text="a" limits={{ maxLength: 0 }} dir="rtl" />,
    );
    const root = container.querySelector("#reply");
    expect(root?.hasAttribute("data-prose")).toBe(true);
    const block = root?.firstElementChild;
    expect(block?.hasAttribute("data-prose-block")).toBe(true);
    expect(block?.querySelector("p")?.getAttribute("dir")).toBe("rtl");
    expect(container.querySelectorAll("#reply")).toHaveLength(1);
  });
});
