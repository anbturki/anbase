import { describe, expect, test } from "bun:test";
import { fromMarkdown } from "../src/markdown";
import { normalizeDocument } from "../src/normalize";
import {
  configFor,
  firstInline,
  paragraphOf,
  schemaFor,
  textOf,
} from "./normalize-fixtures";

const config = configFor();
const scriptLink = { type: "link", attrs: { href: "javascript:alert(1)" } };
const webLink = { type: "link", attrs: { href: "https://a.test" } };

describe("marks on every node", () => {
  test("a mention and a hard break drop disallowed links and unknown marks", () => {
    const doc = normalizeDocument(
      paragraphOf([
        {
          type: "mention",
          attrs: { kind: "user", id: "x" },
          marks: [scriptLink, { type: "underline" }],
        },
        { type: "hardBreak", marks: [scriptLink] },
        { type: "text", text: "t" },
      ]),
      config,
    );
    const [mention, hardBreak] = doc.content?.[0]?.content ?? [];
    expect(mention?.marks).toBeUndefined();
    expect(hardBreak?.marks).toBeUndefined();
  });

  test("an allowed link on a mention is kept", () => {
    const doc = normalizeDocument(
      paragraphOf([
        { type: "mention", attrs: { kind: "user", id: "x" }, marks: [webLink] },
      ]),
      config,
    );
    expect(firstInline(doc)?.marks).toEqual([webLink]);
  });

  test("links that Tiptap's own check would allow are still refused", () => {
    for (const href of [
      "data:text/html,x",
      "ftp://files.test/x",
      "tel:+15550100",
    ]) {
      const doc = normalizeDocument(
        paragraphOf([
          {
            type: "text",
            text: "a",
            marks: [{ type: "link", attrs: { href } }],
          },
        ]),
        config,
      );
      expect(firstInline(doc)?.marks).toBeUndefined();
    }
  });

  test("stored rel, target and class give way to the configured policy", () => {
    const doc = normalizeDocument(
      paragraphOf([
        {
          type: "text",
          text: "a",
          marks: [
            {
              type: "link",
              attrs: {
                href: "https://a.test",
                rel: "opener",
                target: "_self",
                class: "x",
                title: "t",
              },
            },
          ],
        },
      ]),
      config,
    );
    expect(firstInline(doc)?.marks).toEqual([
      { type: "link", attrs: { href: "https://a.test", title: "t" } },
    ]);
  });

  test("a code mark next to a link gives way; next to anything else it wins", () => {
    const linked = normalizeDocument(
      paragraphOf([
        { type: "text", text: "a", marks: [{ type: "code" }, webLink] },
      ]),
      config,
    );
    expect(firstInline(linked)?.marks).toEqual([webLink]);
    const bold = normalizeDocument(
      paragraphOf([
        {
          type: "text",
          text: "a",
          marks: [{ type: "bold" }, { type: "code" }],
        },
      ]),
      config,
    );
    expect(firstInline(bold)?.marks).toEqual([{ type: "code" }]);
  });
});

describe("schema-valid output", () => {
  const cases = [
    "![alt](https://img.test/a.png)",
    "a ![alt](https://img.test/a.png) b",
    "- [ ] task\n- [x] done",
    "<div>hi</div>",
    "| a | b |\n|---|---|\n| 1 | 2 |",
    "> - a\n>   ```\n>   x\n>   ```",
    "- a\n  1. b",
    "- ```\n  code\n  ```",
    'Hi [user id="u1"] there',
    "[`code`](https://a.test)",
  ];
  const narrow = configFor(["paragraph"], ["bold"]);

  test.each(cases)(
    "fromMarkdown(%p) passes the editor schema's check",
    (markdown) => {
      for (const shape of [config, narrow]) {
        const doc = fromMarkdown(markdown, undefined, shape);
        expect(() => schemaFor(shape).nodeFromJSON(doc).check()).not.toThrow();
      }
    },
  );

  test("a mention and marks inside a code block become plain token text", () => {
    const doc = normalizeDocument(
      {
        type: "doc",
        content: [
          {
            type: "codeBlock",
            content: [
              { type: "mention", attrs: { kind: "user", id: "u 1" } },
              { type: "text", text: " x", marks: [{ type: "bold" }] },
            ],
          },
        ],
      },
      config,
    );
    expect(doc.content?.[0]?.content).toEqual([
      { type: "text", text: '[user id="u%201"] x' },
    ]);
    expect(() => schemaFor(config).nodeFromJSON(doc).check()).not.toThrow();
  });

  test("mentionText overrides the text a mention leaves in code", () => {
    const doc = normalizeDocument(
      {
        type: "doc",
        content: [
          {
            type: "codeBlock",
            content: [{ type: "mention", attrs: { kind: "user", id: "u1" } }],
          },
        ],
      },
      { ...config, mentionText: ({ kind, id }) => `<${kind}:${id}>` },
    );
    expect(doc.content?.[0]?.content).toEqual([
      { type: "text", text: "<user:u1>" },
    ]);
  });

  test("stray inline content where blocks belong is wrapped in a paragraph", () => {
    const doc = normalizeDocument(
      {
        type: "doc",
        content: [
          { type: "text", text: "a" },
          { type: "bulletList", content: [{ type: "text", text: "b" }] },
          { type: "listItem", content: [{ type: "text", text: "c" }] },
        ],
      },
      config,
    );
    expect(() => schemaFor(config).nodeFromJSON(doc).check()).not.toThrow();
    expect(textOf(doc)).toBe('"text":"a""text":"b""text":"c"');
  });
});
