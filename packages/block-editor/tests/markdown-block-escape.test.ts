import { describe, expect, test } from "bun:test";
import type { JSONContent } from "@tiptap/core";
import { fromMarkdown, toMarkdown } from "../src/markdown";

const BLOCK_STARTS = [
  "- dash",
  "-",
  "+ plus",
  "* star",
  "1. one",
  "1) one",
  "10) ten",
  "1.",
  "# hash",
  "###### six",
  "#",
  "> quote",
  "---",
  "--",
  "- - -",
  "***",
  "___",
  "===",
  "```",
  "~~~",
  "<div>",
  "|---|---|",
  ":--",
  "--- | ---",
  "[x] done",
];

const INDENTED = ["    code", "\tcode", "   - x", "  1. x"];

const ORDINARY = [
  "Hello world",
  "Mr. Smith arrived",
  "-5 degrees",
  "a - b",
  "x = y",
  "#hashtag",
  "C# code",
  "2024.10 release",
  "+1",
  "1.5 litres",
];

const LEADING_WHITESPACE = /^[ \t]+/;

function text(value: string): JSONContent {
  return { type: "text", text: value };
}

function paragraph(...content: JSONContent[]): JSONContent {
  return { type: "paragraph", content };
}

function heading(level: number, value: string): JSONContent {
  return { type: "heading", attrs: { level }, content: [text(value)] };
}

function doc(...content: JSONContent[]): JSONContent {
  return { type: "doc", content };
}

function roundTrip(document: JSONContent): JSONContent {
  return fromMarkdown(toMarkdown(document));
}

describe("text that starts like a block stays text", () => {
  test.each(BLOCK_STARTS)("paragraph %p", (value) => {
    const document = doc(paragraph(text(value)));
    expect(roundTrip(document)).toEqual(document);
  });

  test.each(BLOCK_STARTS)("line after a hard break %p", (value) => {
    const document = doc(
      paragraph(text("a | b"), { type: "hardBreak" }, text(value)),
    );
    expect(roundTrip(document)).toEqual(document);
  });

  test.each(BLOCK_STARTS)("first paragraph of a list item %p", (value) => {
    const item = { type: "listItem", content: [paragraph(text(value))] };
    const document = doc({ type: "bulletList", content: [item] });
    expect(roundTrip(document)).toEqual(document);
  });

  test.each(BLOCK_STARTS)("blockquote paragraph %p", (value) => {
    const quote = { type: "blockquote", content: [paragraph(text(value))] };
    expect(roundTrip(doc(quote))).toEqual(doc(quote));
  });

  test.each(BLOCK_STARTS)("heading text %p", (value) => {
    const document = doc(heading(2, value));
    expect(roundTrip(document)).toEqual(document);
  });

  test.each(["C #", "#", "a ##", "Issue \\#"])(
    "heading closing %p",
    (value) => {
      const document = doc(heading(1, value));
      expect(roundTrip(document)).toEqual(document);
    },
  );
});

describe("leading whitespace", () => {
  test.each(INDENTED)(
    "%p keeps its block and text, not its indent",
    (value) => {
      const expected = doc(
        paragraph(text(value.replace(LEADING_WHITESPACE, ""))),
      );
      expect(roundTrip(doc(paragraph(text(value))))).toEqual(expected);
    },
  );
});

describe("ordinary text is written unchanged", () => {
  test.each(ORDINARY)("%p", (value) => {
    expect(toMarkdown(doc(paragraph(text(value))))).toBe(value);
  });
});
