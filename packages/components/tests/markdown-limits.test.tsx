import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { DEFAULT_MARKDOWN, Markdown } from "../src/markdown";
import { DEFAULT_MARKDOWN_LIMITS } from "../src/markdown-limits";

afterEach(cleanup);

const LINK = "[docs](https://example.com)";
const OVER_NESTING = "*a ".repeat(DEFAULT_MARKDOWN_LIMITS.maxNesting + 1);
const OVER_LIMIT = `# Title\n\n${LINK}   two  spaces\nnext line\n\n${OVER_NESTING}`;
const COSTLY_LENGTH = 199_000;
const RENDER_SLOWDOWN = 10;
const NOISE_FLOOR_MS = 100;

function rootOf(container: HTMLElement): HTMLElement {
  const root = container.firstElementChild;
  if (!(root instanceof HTMLElement)) throw new Error("no root element");
  return root;
}

function timed(run: () => void): number {
  const started = performance.now();
  run();
  return performance.now() - started;
}

describe("Markdown over its limits", () => {
  test("renders the text as plain paragraphs inside the prose root", () => {
    const { container } = render(<Markdown text={OVER_LIMIT} dir="rtl" />);
    const root = rootOf(container);
    expect(root.hasAttribute("data-prose")).toBe(true);
    expect(root.firstElementChild?.hasAttribute("data-prose-block")).toBe(true);
    const paragraphs = [...root.querySelectorAll("p")];
    expect(paragraphs.map((p) => p.tagName)).toEqual(["P", "P", "P"]);
    expect(paragraphs[1]?.textContent).toBe(`${LINK}   two  spaces\nnext line`);
    for (const p of paragraphs) {
      expect(p.className).toBe("whitespace-pre-wrap");
      expect(p.getAttribute("dir")).toBe("rtl");
    }
  });

  test("never produces a link, a heading or emphasis", () => {
    const { container } = render(<Markdown text={OVER_LIMIT} />);
    expect(container.querySelector("a, h1, em, strong")).toBeNull();
    expect(container.textContent).toContain("# Title");
  });

  test("the same text under the limit renders as Markdown", () => {
    render(<Markdown text={`# Title\n\n${LINK}`} />);
    expect(screen.getByRole("heading", { name: "Title" })).toBeDefined();
    expect(screen.getByRole("link", { name: /docs/ })).toBeDefined();
  });

  test("limits merge key by key over the defaults", () => {
    const { container } = render(
      <Markdown text={`${LINK} and more`} limits={{ maxLength: 10 }} />,
    );
    expect(container.querySelector("a")).toBeNull();
    expect(DEFAULT_MARKDOWN.limits).toBe(DEFAULT_MARKDOWN_LIMITS);
  });

  test("limits={false} always renders through the Markdown pipeline", () => {
    const text = `${LINK}\n\n${OVER_NESTING}`;
    render(<Markdown text={text} limits={false} />);
    expect(screen.getByRole("link", { name: /docs/ })).toBeDefined();
  });

  test("renderFallback replaces the plain paragraphs", () => {
    render(
      <Markdown
        text={OVER_LIMIT}
        renderFallback={(text) => <pre data-testid="raw">{text}</pre>}
      />,
    );
    expect(screen.getByTestId("raw").textContent).toBe(OVER_LIMIT);
  });

  test("a streamed reply switches to plain text once it exceeds", () => {
    const head = `${LINK}\n\n`;
    const { container, rerender } = render(<Markdown text={head} streaming />);
    expect(container.querySelector("a")).not.toBeNull();
    rerender(<Markdown text={`${head}${OVER_NESTING}`} streaming />);
    expect(container.querySelector("a")).toBeNull();
    expect(rootOf(container).getAttribute("aria-busy")).toBe("true");
  });

  test("a costly shape renders in about the time of plain text", () => {
    const costly = "![a](".repeat(COSTLY_LENGTH / 5);
    const plainText = "a ".repeat(COSTLY_LENGTH / 2);
    const plain = timed(() => render(<Markdown text={plainText} />));
    cleanup();
    const measured = timed(() => render(<Markdown text={costly} />));
    const budget = Math.max(plain * RENDER_SLOWDOWN, NOISE_FLOOR_MS);
    expect(measured).toBeLessThan(budget);
  });
});
