import { describe, expect, test } from "bun:test";
import type { JSONContent } from "@tiptap/core";
import { fromMarkdown, toMarkdown } from "../src/markdown";
import type { MarkdownMentions } from "../src/types";

const LINK = { type: "link", attrs: { href: "https://a.b" } };
const FORGED = '[user id="x"]';

function mentionsIn(node: JSONContent): JSONContent[] {
  const own = node.type === "mention" ? [node] : [];
  return [...own, ...(node.content ?? []).flatMap(mentionsIn)];
}

function linkedParagraph(text: string): JSONContent {
  return {
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text, marks: [LINK] }] },
    ],
  };
}

describe("link text never becomes a mention", () => {
  const markdownCases: Record<string, string> = {
    "escaped link label": `[\\[user id="x"\\]](https://a.b)`,
    "label with words around it": `[x \\[user id="x"\\] y](https://a.b)`,
    "emphasis inside the label": `[**\\[user id="x"\\]**](https://a.b)`,
    "reference-style link": `[\\[user id="x"\\]][r]\n\n[r]: https://a.b`,
    "raw anchor tag": `<a href="https://a.b">${FORGED}</a>`,
    "image alt text": `![\\[user id="x"\\]](https://a.b/i.png)`,
  };
  for (const [name, markdown] of Object.entries(markdownCases)) {
    test(name, () => {
      expect(mentionsIn(fromMarkdown(markdown))).toEqual([]);
    });
  }

  test("linked text (a pasted <a>) survives toMarkdown then fromMarkdown", () => {
    for (const text of [FORGED, `x ${FORGED} y`]) {
      const markdown = toMarkdown(linkedParagraph(text));
      const restored = fromMarkdown(markdown);
      expect(mentionsIn(restored)).toEqual([]);
      expect(restored).toEqual(restoredShape(text));
    }
  });

  test("a real mention right after a link still parses", () => {
    const parsed = fromMarkdown(`[a](https://a.b) ${FORGED}`);
    expect(mentionsIn(parsed)).toEqual([
      { type: "mention", attrs: { kind: "user", id: "x" } },
    ]);
  });

  test("a real mention after a closed anchor tag still parses", () => {
    const parsed = fromMarkdown(`<a href="https://a.b">t</a> ${FORGED}`);
    expect(mentionsIn(parsed)).toHaveLength(1);
  });
});

function restoredShape(text: string): JSONContent {
  return {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          {
            type: "text",
            text,
            marks: [
              { type: "link", attrs: { href: "https://a.b", title: null } },
            ],
          },
        ],
      },
    ],
  };
}

describe("mentionKinds allow-list", () => {
  const angle: MarkdownMentions = {
    pattern: /<([a-z]+):([^>\s]+)>/,
    write: (kind, id) => `<${kind}:${id}>`,
    read: (token) => {
      const match = /^<([a-z]+):([^>\s]+)>$/.exec(token);
      const kind = match?.[1];
      const id = match?.[2];
      if (kind === undefined || id === undefined) return undefined;
      return { kind, id };
    },
  };

  test("without it, an autolink matching the pattern becomes a mention", () => {
    const parsed = fromMarkdown("<https://a.b>", angle);
    expect(mentionsIn(parsed)).toEqual([
      { type: "mention", attrs: { kind: "https", id: "//a.b" } },
    ]);
  });

  test("with it, a kind outside the list stays Markdown", () => {
    const parsed = fromMarkdown("<https://a.b> <user:1>", angle, {
      mentionKinds: ["user"],
    });
    expect(mentionsIn(parsed)).toEqual([
      { type: "mention", attrs: { kind: "user", id: "1" } },
    ]);
  });
});

describe("the built-in Tiptap mention shortcode is not read", () => {
  const shortcode = '[@ id="x" label="y" kind="user"]';
  const angle: MarkdownMentions = {
    pattern: /<([a-z]+):([^>\s]+)>/,
    write: (kind, id) => `<${kind}:${id}>`,
    read: () => undefined,
  };

  test("with the default pattern", () => {
    expect(mentionsIn(fromMarkdown(`a ${shortcode} b`))).toEqual([]);
  });

  test("with a custom pattern and a kind allow-list", () => {
    const parsed = fromMarkdown(`a ${shortcode} b`, angle, {
      mentionKinds: ["team"],
    });
    expect(mentionsIn(parsed)).toEqual([]);
  });
});

describe("mention trigger is not part of the Markdown", () => {
  test("toMarkdown writes the same token whatever the stored trigger", () => {
    const withTrigger = (mentionSuggestionChar: string): JSONContent => ({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "mention",
              attrs: { kind: "user", id: "1", mentionSuggestionChar },
            },
          ],
        },
      ],
    });
    expect(toMarkdown(withTrigger("#"))).toBe('[user id="1"]');
    expect(toMarkdown(withTrigger("@"))).toBe('[user id="1"]');
  });

  test("fromMarkdown stores only kind and id", () => {
    expect(mentionsIn(fromMarkdown('[user id="1"]'))).toEqual([
      { type: "mention", attrs: { kind: "user", id: "1" } },
    ]);
  });
});
