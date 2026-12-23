import { describe, expect, test } from "bun:test";
import { BLOCK_KIND, type INLINE_MARK } from "../src/constants";
import { fromMarkdown, toMarkdown } from "../src/markdown";
import {
  doc,
  paragraph,
  roundTrip,
  text,
  texts,
  types,
} from "./markdown-doc-helpers";

describe("toMarkdown / fromMarkdown round trip", () => {
  const blocks: Record<(typeof BLOCK_KIND)[keyof typeof BLOCK_KIND], string> = {
    paragraph: "Plain words.",
    heading1: "# One",
    heading2: "## Two",
    heading3: "### Three",
    bulletList: "- a\n- b\n  - nested",
    orderedList: "1. one\n2. two",
    blockquote: "> quoted",
    codeBlock: "```ts\nconst a = 1;\n```",
    divider: "---",
  };
  for (const [kind, markdown] of Object.entries(blocks)) {
    test(`block ${kind}`, () => {
      expect(roundTrip(markdown)).toBe(markdown);
    });
  }

  const marks: Record<(typeof INLINE_MARK)[keyof typeof INLINE_MARK], string> =
    {
      bold: "a **b** c",
      italic: "a *b* c",
      strike: "a ~~b~~ c",
      code: "a `b` c",
      link: "a [b](https://example.com) c",
    };
  for (const [mark, markdown] of Object.entries(marks)) {
    test(`mark ${mark}`, () => {
      expect(roundTrip(markdown)).toBe(markdown);
    });
  }

  test("hard break", () => {
    expect(roundTrip("one  \ntwo")).toBe("one  \ntwo");
  });

  test("the empty document", () => {
    expect(fromMarkdown("")).toEqual(doc({ type: "paragraph" }));
    expect(toMarkdown(doc({ type: "paragraph" }))).toBe("");
  });
});

describe("links", () => {
  test("a javascript: link keeps its text and loses the link", () => {
    const parsed = fromMarkdown("[click](javascript:alert(1))");
    expect(parsed).toEqual(doc(paragraph(text("click"))));
  });

  test("linkProtocols widens what survives", () => {
    const parsed = fromMarkdown("[call](tel:123)", undefined, {
      linkProtocols: ["tel"],
    });
    expect(parsed).toEqual(
      doc(
        paragraph(
          text("call", [
            { type: "link", attrs: { href: "tel:123", title: null } },
          ]),
        ),
      ),
    );
  });
});

describe("a narrowed schema", () => {
  test("disabled kinds degrade to text instead of disappearing", () => {
    const parsed = fromMarkdown(
      "#### Deep\n\n> quote\n\n```\nline 1\nline 2\n```\n\n---\n\n- item",
      undefined,
      { blocks: [BLOCK_KIND.paragraph, BLOCK_KIND.heading2], marks: [] },
    );
    expect(types(parsed)).toEqual([
      "doc",
      "heading",
      "text",
      "paragraph",
      "text",
      "paragraph",
      "text",
      "hardBreak",
      "text",
      "paragraph",
      "text",
    ]);
    expect(parsed.content?.[0]?.attrs?.level).toBe(2);
    expect(texts(parsed)).toEqual([
      "Deep",
      "quote",
      "line 1",
      "line 2",
      "item",
    ]);
  });

  test("a disabled mark keeps its text", () => {
    expect(
      fromMarkdown("**bold** [l](https://x.y)", undefined, { marks: [] }),
    ).toEqual(doc(paragraph(text("bold l"))));
  });
});
