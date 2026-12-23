import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { Markdown } from "../src/markdown";

afterEach(cleanup);

const THREE_TABLES = [
  "| a |\n|---|\n| 1 |",
  "text",
  "- item\n\n  | b |\n  |---|\n  | 2 |",
  "| c |\n|---|\n| 3 |",
].join("\n\n");

function tableNames(): (string | null)[] {
  return screen
    .getAllByRole("region")
    .map((region) => region.getAttribute("aria-label"));
}

function danglingReferences(container: HTMLElement): string[] {
  const targets = [
    ...[...container.querySelectorAll("a[href^='#']")].map((a) =>
      (a.getAttribute("href") ?? "").slice(1),
    ),
    ...[...container.querySelectorAll("[aria-describedby]")].flatMap((el) =>
      (el.getAttribute("aria-describedby") ?? "").split(/\s+/),
    ),
  ];
  return targets.filter((id) => !container.querySelector(`[id='${id}']`));
}

describe("images, tables and labels", () => {
  test("blockedImages='remove' drops a blocked image and its alt text", () => {
    const { container } = render(
      <Markdown
        blockedImages="remove"
        text="a ![tracker](https://t.example/p.gif) b"
      />,
    );
    expect(container.textContent).not.toContain("tracker");
  });

  test("imageProtocols can widen image schemes, but data: stays blocked", () => {
    const { container } = render(
      <Markdown
        imageOrigins={["*"]}
        imageProtocols={["https", "data"]}
        text="![ok](https://i.example/a.png) ![d](data:image/png;base64,iVBORw0KGgo=)"
      />,
    );
    expect(
      [...container.querySelectorAll("img")].map((img) =>
        img.getAttribute("src"),
      ),
    ).toEqual(["https://i.example/a.png"]);
  });

  test("the table scroll region is focusable and named Table 1 by default", () => {
    const { container } = render(<Markdown text={"| a |\n|---|\n| 1 |"} />);
    const region = screen.getByRole("region", { name: "Table 1" });
    expect(region.getAttribute("tabindex")).toBe("0");
    expect(region.querySelector("table")).toBe(
      container.querySelector("table"),
    );
  });

  test("labels.table names each table from its 1-based index", () => {
    render(
      <Markdown
        labels={{ table: (index) => `Données ${index}` }}
        text={"| a |\n|---|\n| 1 |"}
      />,
    );
    expect(screen.getByRole("region", { name: "Données 1" })).toBeTruthy();
  });

  test("tables across blocks and inside a list get distinct names", () => {
    render(<Markdown text={THREE_TABLES} />);
    expect(tableNames()).toEqual(["Table 1", "Table 2", "Table 3"]);
  });

  test("table names stay put while a reply streams in", () => {
    const first = "| a |\n|---|\n| 1 |\n\nsome text";
    const { rerender } = render(<Markdown streaming text={first} />);
    expect(tableNames()).toEqual(["Table 1"]);
    const second = `${first}\n\n| b |\n|---|\n| 2`;
    rerender(<Markdown streaming text={second} />);
    rerender(<Markdown streaming text={`${second} |\n| 3 |`} />);
    expect(tableNames()).toEqual(["Table 1", "Table 2"]);
    rerender(<Markdown text={`${second} |\n| 3 |`} />);
    expect(tableNames()).toEqual(["Table 1", "Table 2"]);
  });

  test("re-rendering a table in place keeps its number", () => {
    const labels = { table: (n: number) => `T${n}` };
    const { rerender } = render(<Markdown text={THREE_TABLES} />);
    rerender(<Markdown labels={labels} text={THREE_TABLES} />);
    rerender(<Markdown labels={labels} text={`${THREE_TABLES}\n\nmore`} />);
    expect(tableNames()).toEqual(["T1", "T2", "T3"]);
  });

  test("a table that leaves an earlier block frees its number", () => {
    const later = "| c |\n|---|\n| 3 |";
    const { rerender } = render(
      <Markdown text={`| a |\n|---|\n| 1 |\n\n${later}`} />,
    );
    rerender(<Markdown text={`plain\n\n${later}`} />);
    expect(tableNames()).toEqual(["Table 1"]);
  });

  test("numbering restarts per instance and after a remount", () => {
    const { rerender } = render(
      <>
        <Markdown text={THREE_TABLES} />
        <Markdown text={"| x |\n|---|\n| 1 |"} />
      </>,
    );
    expect(tableNames()).toEqual(["Table 1", "Table 2", "Table 3", "Table 1"]);
    rerender(
      <>
        <Markdown gfm text={THREE_TABLES} components={{ hr: "hr" }} />
        <Markdown text={"| x |\n|---|\n| 1 |"} />
      </>,
    );
    expect(tableNames()).toEqual(["Table 1", "Table 2", "Table 3", "Table 1"]);
  });

  test("labels.copyCode names the copy button, whatever codeBlockProps says", () => {
    render(<Markdown labels={{ copyCode: "Copier" }} text={"```\nx\n```"} />);
    expect(screen.getByRole("button", { name: "Copier" })).toBeTruthy();
  });

  test("an empty footnote item from an unfinished definition is dropped", () => {
    const { container } = render(
      <Markdown
        streaming
        idPrefix="f-"
        text={"a[^1] b[^2]\n\n[^1]: x\n\n[^2]:"}
      />,
    );
    expect(container.querySelector("#f-fn-1")).not.toBeNull();
    expect(container.querySelector("#f-fn-2")).toBeNull();
  });

  test("a finished reply with an empty definition leaves no dangling reference", () => {
    const { container } = render(
      <Markdown idPrefix="f-" text={"a[^1] b[^2]\n\n[^1]: x\n\n[^2]:"} />,
    );
    expect(container.querySelector("a[href='#f-fn-2']")).toBeNull();
    expect(container.textContent).toContain("b2");
    expect(danglingReferences(container)).toEqual([]);
  });

  test("a normal footnote still links both ways", () => {
    const { container } = render(
      <Markdown idPrefix="f-" text={"a[^1] b[^2]\n\n[^1]: x\n\n[^2]:"} />,
    );
    const ref = container.querySelector("a[href='#f-fn-1']");
    expect(ref?.id).toBe("f-fnref-1");
    expect(ref?.getAttribute("aria-describedby")).toBe("f-footnote-label");
    const back = container.querySelector("#f-fn-1 a[data-footnote-backref]");
    expect(back?.getAttribute("href")).toBe("#f-fnref-1");
  });

  test("when every definition is empty the section and all links go", () => {
    const { container } = render(
      <Markdown idPrefix="f-" text={"a[^1]\n\n[^1]:"} />,
    );
    expect(container.querySelector("[data-footnotes]")).toBeNull();
    expect(container.querySelector("[data-footnote-ref]")).toBeNull();
    expect(danglingReferences(container)).toEqual([]);
  });
});
