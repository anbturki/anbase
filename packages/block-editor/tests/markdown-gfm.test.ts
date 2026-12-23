import { describe, expect, test } from "bun:test";
import type { JSONContent } from "@tiptap/core";
import { fromMarkdown, toMarkdown } from "../src/markdown";

const LINK = { type: "link", attrs: { href: "https://a.b", title: null } };
const USER = { type: "mention", attrs: { kind: "user", id: "u1" } };

function text(value: string, marks?: JSONContent["marks"]): JSONContent {
  return { type: "text", text: value, marks };
}

function paragraph(...content: JSONContent[]): JSONContent {
  return { type: "paragraph", content };
}

function bullets(...items: string[]): JSONContent {
  const content = items.map((item) => ({
    type: "listItem",
    content: [paragraph(text(item))],
  }));
  return { type: "bulletList", content };
}

function doc(...content: JSONContent[]): JSONContent {
  return { type: "doc", content };
}

function stable(markdown: string): void {
  const parsed = fromMarkdown(markdown);
  const written = toMarkdown(parsed);
  expect(fromMarkdown(written)).toEqual(parsed);
  expect(toMarkdown(fromMarkdown(written))).toBe(written);
}

describe("soft line breaks read as a space, as CommonMark renders them", () => {
  test("a line ending inside a paragraph, with the spaces around it", () => {
    expect(fromMarkdown("a\nb")).toEqual(doc(paragraph(text("a b"))));
    expect(fromMarkdown("a \n   b")).toEqual(doc(paragraph(text("a b"))));
    stable("a\nb");
  });

  test("next to marks, in a link label, a heading and a list item", () => {
    expect(fromMarkdown("*a*\nb")).toEqual(
      doc(paragraph(text("a", [{ type: "italic" }]), text(" b"))),
    );
    expect(fromMarkdown("[a\nb](https://a.b)")).toEqual(
      doc(paragraph(text("a b", [LINK]))),
    );
    expect(fromMarkdown("a\nb\n===")).toEqual(
      doc({ type: "heading", attrs: { level: 1 }, content: [text("a b")] }),
    );
    expect(fromMarkdown("- a\n  b")).toEqual(doc(bullets("a b")));
  });

  test("a hard break and a code block keep their line endings", () => {
    const hard = doc(paragraph(text("a"), { type: "hardBreak" }, text("b")));
    expect(fromMarkdown("a  \nb")).toEqual(hard);
    expect(fromMarkdown("a\\\nb")).toEqual(hard);
    const code = fromMarkdown("```\na\nb\n```");
    expect(code.content?.[0]?.content).toEqual([text("a\nb")]);
  });
});

const TABLE = "| A | B |\n|---|---|\n| one | two |";

describe("a GFM table keeps its content as one paragraph per row", () => {
  test("header row first, cells joined by the separator", () => {
    expect(fromMarkdown(`before\n\n${TABLE}\n\nafter`)).toEqual(
      doc(
        paragraph(text("before")),
        paragraph(text("A | B")),
        paragraph(text("one | two")),
        paragraph(text("after")),
      ),
    );
    stable(TABLE);
  });

  test("links, marks and mentions inside a cell are kept", () => {
    const parsed = fromMarkdown(
      '| who | where |\n|---|---|\n| [user id="u1"] | **[a](https://a.b)** |',
    );
    expect(parsed.content?.[1]).toEqual(
      paragraph(USER, text(" | "), text("a", [LINK, { type: "bold" }])),
    );
  });

  test("a cell goes through the same link-label gate: no forged mention", () => {
    const parsed = fromMarkdown(
      '| a |\n|---|\n| [\\[user id="x"\\]](https://a.b) |\n| \\[user id="y"\\] |',
    );
    expect(parsed.content?.slice(1)).toEqual([
      paragraph(text('[user id="x"]', [LINK])),
      paragraph(text('[user id="y"]')),
    ]);
    expect(fromMarkdown(toMarkdown(parsed))).toEqual(parsed);
  });

  test("a table nested in a quote and an empty cell", () => {
    expect(fromMarkdown("> | A | B |\n> |---|---|\n> |  | x |")).toEqual(
      doc({
        type: "blockquote",
        content: [paragraph(text("A | B")), paragraph(text(" | x"))],
      }),
    );
  });
});

describe("a task item keeps its state as visible text", () => {
  test("checked and open, tight and loose", () => {
    const expected = doc(bullets("[x] Done", "[ ] Open"));
    expect(fromMarkdown("- [x] Done\n- [ ] Open")).toEqual(expected);
    expect(fromMarkdown("- [X] Done\n\n- [ ] Open")).toEqual(expected);
  });

  test("inline content after the checkbox is parsed, not left as source", () => {
    expect(fromMarkdown('- [x] **b** [user id="u1"]')).toEqual(
      doc({
        type: "bulletList",
        content: [
          {
            type: "listItem",
            content: [
              paragraph(
                text("[x] "),
                text("b", [{ type: "bold" }]),
                text(" "),
                USER,
              ),
            ],
          },
        ],
      }),
    );
  });

  test("the prefix is written escaped, so it never reads back as a task", () => {
    const written = toMarkdown(fromMarkdown("- [x] a\n- [ ] b"));
    expect(written).toBe("- \\[x\\] a\n- \\[ \\] b");
    stable("- [x] a\n- [ ] b");
    stable("1. [x] a");
  });
});
