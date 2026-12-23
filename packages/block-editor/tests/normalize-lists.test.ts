import { describe, expect, test } from "bun:test";
import type { JSONContent } from "@tiptap/core";
import { fromMarkdown, toMarkdown } from "../src/markdown";
import { normalizeDocument } from "../src/normalize";
import { configFor } from "./normalize-fixtures";

function orderedList(attrs?: Record<string, unknown>): JSONContent {
  const item = (value: string) => ({
    type: "listItem",
    content: [{ type: "paragraph", content: [{ type: "text", text: value }] }],
  });
  return {
    type: "doc",
    content: [{ type: "orderedList", attrs, content: [item("a"), item("b")] }],
  };
}

function startOf(doc: JSONContent): unknown {
  return normalizeDocument(doc, configFor()).content?.[0]?.attrs?.start;
}

describe("an ordered list's start is a whole number of at least 1", () => {
  test("a valid start is kept and written", () => {
    expect(startOf(orderedList({ start: 3 }))).toBe(3);
    expect(toMarkdown(orderedList({ start: 3 }))).toBe("3. a\n4. b");
    expect(fromMarkdown("3. a\n4. b")).toEqual(
      normalizeDocument(orderedList({ start: 3 }), configFor()),
    );
  });

  test("anything else becomes 1 instead of writing NaN or a negative number", () => {
    for (const start of ["abc", "3", Number.NaN, 0, -2, 1.5, null, {}]) {
      expect(startOf(orderedList({ start }))).toBe(1);
    }
    expect(toMarkdown(orderedList({ start: "abc" }))).toBe("1. a\n2. b");
  });

  test("a start past nine digits is capped, so it still writes a list marker", () => {
    expect(startOf(orderedList({ start: 1e12 }))).toBe(999_999_999);
  });

  test("a list without a start keeps its attributes untouched", () => {
    expect(startOf(orderedList())).toBeUndefined();
    expect(startOf(orderedList({ type: null }))).toBeUndefined();
  });
});
