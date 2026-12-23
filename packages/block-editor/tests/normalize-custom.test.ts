import { describe, expect, test } from "bun:test";
import { Editor } from "@tiptap/core";
import { normalizeDocument } from "../src/normalize";
import {
  CALLOUT,
  CHIP,
  CUSTOM_EXTENSIONS,
  configFor,
  editorExtensions,
  HIGHLIGHT,
  STEPS,
  schemaFor,
} from "./normalize-fixtures";

const config = configFor();
const schema = schemaFor(config, CUSTOM_EXTENSIONS);
const withSchema = { ...config, schema };

const stored = {
  type: "doc",
  content: [
    {
      type: CALLOUT,
      attrs: { tone: "warn" },
      content: [
        { type: "text", text: "careful", marks: [{ type: HIGHLIGHT }] },
        { type: CHIP, attrs: { value: "v1" } },
      ],
    },
  ],
};

describe("consumer node and mark types", () => {
  test("survive normalize when the editor's schema defines them", () => {
    expect(normalizeDocument(stored, withSchema)).toEqual({
      type: "doc",
      content: [
        {
          type: CALLOUT,
          attrs: { tone: "warn" },
          content: [
            {
              type: "text",
              text: "careful",
              marks: [{ type: HIGHLIGHT, attrs: undefined }],
            },
            { type: CHIP, attrs: { value: "v1" }, marks: undefined },
          ],
        },
      ],
    });
  });

  test("survive a round trip through the editor", () => {
    const editor = new Editor({
      extensions: editorExtensions(config, CUSTOM_EXTENSIONS),
      content: normalizeDocument(stored, withSchema),
    });
    const json = JSON.stringify(editor.getJSON());
    editor.destroy();
    for (const expected of [
      CALLOUT,
      CHIP,
      HIGHLIGHT,
      '"tone":"warn"',
      '"value":"v1"',
    ]) {
      expect(json).toContain(expected);
    }
  });

  test("without a schema only their text is kept", () => {
    const doc = normalizeDocument(stored, config);
    expect(doc.content).toEqual([
      { type: "paragraph", content: [{ type: "text", text: "careful" }] },
    ]);
  });

  test("a consumer block the schema rejects where it sits becomes its text", () => {
    const misplaced = {
      type: "doc",
      content: [
        {
          type: STEPS,
          content: [
            { type: "paragraph", content: [{ type: "text", text: "in" }] },
          ],
        },
        { type: "paragraph", content: [{ type: "text", text: "kept" }] },
      ],
    };
    const doc = normalizeDocument(misplaced, withSchema);
    expect(() => schema.nodeFromJSON(doc).check()).not.toThrow();
    expect(doc.content).toEqual([
      { type: "paragraph", content: [{ type: "text", text: "in" }] },
      { type: "paragraph", content: [{ type: "text", text: "kept" }] },
    ]);
  });

  test("a consumer inline node at the top level is wrapped in a paragraph", () => {
    const doc = normalizeDocument(
      { type: "doc", content: [{ type: CHIP }] },
      withSchema,
    );
    expect(doc.content?.[0]?.type).toBe("paragraph");
    expect(() => schema.nodeFromJSON(doc).check()).not.toThrow();
  });

  test("a disallowed link on a consumer node is still dropped", () => {
    const doc = normalizeDocument(
      {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: CHIP,
                marks: [{ type: "link", attrs: { href: "javascript:x" } }],
              },
            ],
          },
        ],
      },
      withSchema,
    );
    expect(doc.content?.[0]?.content?.[0]?.marks).toBeUndefined();
  });
});
