import { afterEach, describe, expect, test } from "bun:test";
import { cleanup } from "@testing-library/react";
import type { JSONContent } from "@tiptap/core";
import type { MentionSource } from "../src/types";
import {
  doc,
  paragraph,
  renderEditor,
  settle,
  text,
  typeText,
} from "./helpers";
import {
  CALLOUT,
  Callout,
  CHIP,
  Chip,
  HIGHLIGHT,
  Highlight,
  nest,
} from "./normalize-fixtures";

afterEach(cleanup);

const consumerExtensions = [Callout, Chip, Highlight];

const stored: JSONContent = {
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

function typesIn(node: JSONContent): string[] {
  const marks = (node.marks ?? []).map((mark) => mark.type);
  const children = (node.content ?? []).flatMap(typesIn);
  return [node.type ?? "", ...marks, ...children];
}

function quoteDepth(node: JSONContent | undefined): number {
  if (node?.type !== "blockquote") return 0;
  return 1 + quoteDepth(node.content?.[0]);
}

function slot(name: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-slot="${name}"]`);
}

describe("consumer extensions survive the editor's normalize", () => {
  test("through defaultValue", async () => {
    const { editor } = await renderEditor({
      extensions: consumerExtensions,
      defaultValue: stored,
    });
    expect(typesIn(editor.getJSON())).toEqual(
      expect.arrayContaining([CALLOUT, CHIP, HIGHLIGHT]),
    );
  });

  test("through a controlled value", async () => {
    const { editor, rerender } = await renderEditor({
      extensions: consumerExtensions,
      value: doc(paragraph(text("first"))),
    });
    rerender({ extensions: consumerExtensions, value: stored });
    await settle();
    expect(typesIn(editor.getJSON())).toEqual(
      expect.arrayContaining([CALLOUT, CHIP, HIGHLIGHT]),
    );
  });
});

describe("maxDepth", () => {
  const deep = { type: "doc", content: [nest(6, paragraph(text("x")))] };

  test("flattens a stored value past the configured depth", async () => {
    const { editor, container } = await renderEditor({
      defaultValue: deep as JSONContent,
      maxDepth: 2,
    });
    expect(quoteDepth(editor.getJSON().content?.[0])).toBe(2);
    expect(slot("block-editor")?.hasAttribute("maxdepth")).toBe(false);
    expect(container.innerHTML).not.toContain("maxdepth");
  });
});

describe("suggestion classes from BlockEditor", () => {
  test("suggestionClassNames and suggestionLayerClassName reach the menu", async () => {
    const { editor } = await renderEditor({
      suggestionClassNames: { item: "px-4" },
      suggestionLayerClassName: "z-[60]",
    });
    await typeText(editor, "/");
    expect(slot("suggestion-item")?.className).toContain("px-4");
    expect(slot("suggestion-menu")?.parentElement?.className).toBe("z-[60]");
    const root = slot("block-editor");
    expect(root?.hasAttribute("suggestionclassnames")).toBe(false);
    expect(root?.hasAttribute("suggestionlayerclassname")).toBe(false);
  });
});

describe("a mention flattened to text", () => {
  test("keeps the live trigger of its source", async () => {
    const hash: MentionSource = {
      kind: "user",
      trigger: "#",
      search: () => [],
    };
    const broken = {
      type: "mention",
      attrs: { kind: "user", id: "", label: "Ada" },
    };
    const { editor } = await renderEditor({
      mentionSources: [hash],
      defaultValue: doc(paragraph(broken)),
    });
    expect(editor.getText()).toBe("#Ada");
  });
});
