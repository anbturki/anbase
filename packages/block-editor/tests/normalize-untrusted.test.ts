import { describe, expect, test } from "bun:test";
import { normalizeDocument } from "../src/normalize";
import {
  configFor,
  firstInline,
  nest,
  paragraphOf,
  textOf,
} from "./normalize-fixtures";

const config = configFor();

describe("untrusted values", () => {
  test.each([
    ["null", null],
    ["a string", "x"],
    ["a number", 5],
    ["content that is not an array", { type: "doc", content: "x" }],
    ["null children", { type: "doc", content: [null, 3, { type: 1 }] }],
    ["a non-string text", paragraphOf([{ type: "text", text: 5 }])],
  ])("%s gives an empty paragraph", (_, value) => {
    expect(normalizeDocument(value, config)).toEqual({
      type: "doc",
      content: [{ type: "paragraph" }],
    });
  });

  test("a mention whose kind fails MENTION_KIND_PATTERN becomes its text", () => {
    const doc = normalizeDocument(
      paragraphOf([
        {
          type: "mention",
          attrs: { kind: "no such kind!", id: "1", label: "Ada" },
        },
      ]),
      config,
    );
    expect(firstInline(doc)).toEqual({ type: "text", text: "Ada" });
  });

  test("20000 levels of nesting are flattened to text, not a stack overflow", () => {
    for (const type of ["blockquote", "unknownWrapper"]) {
      const doc = normalizeDocument(
        {
          type: "doc",
          content: [nest(20_000, { type: "text", text: "deep" }, type)],
        },
        config,
      );
      expect(textOf(doc)).toBe('"text":"deep"');
    }
  });

  test("maxDepth flattens what lies below it and keeps what lies above", () => {
    const leaf = { type: "paragraph", content: [{ type: "text", text: "x" }] };
    const doc = { type: "doc", content: [nest(3, leaf)] };
    const shallow = normalizeDocument(doc, { ...config, maxDepth: 2 });
    expect(shallow.content?.[0]?.content?.[0]).toEqual({
      type: "blockquote",
      content: [{ type: "paragraph", content: [{ type: "text", text: "x" }] }],
    });
    const deep = normalizeDocument(doc, config);
    expect(JSON.stringify(deep).match(/blockquote/g)).toHaveLength(3);
  });

  test("a node that is not a doc becomes the document's only child", () => {
    const heading = {
      type: "heading",
      attrs: { level: 2 },
      content: [{ type: "text", text: "h" }],
    };
    expect(normalizeDocument(heading, config)).toEqual({
      type: "doc",
      attrs: undefined,
      content: [heading],
    });
  });
});

describe("a mention that cannot stay a mention", () => {
  const broken = paragraphOf([
    { type: "mention", attrs: { kind: "user", id: "", label: "Ada" } },
  ]);

  test("becomes its label with no trigger by default", () => {
    expect(textOf(normalizeDocument(broken, config))).toBe('"text":"Ada"');
  });

  test("takes the trigger of its kind's source", () => {
    const sources = new Map([["user", { trigger: "#" }]]);
    const normalized = normalizeDocument(broken, { ...config, sources });
    expect(textOf(normalized)).toBe('"text":"#Ada"');
  });
});
