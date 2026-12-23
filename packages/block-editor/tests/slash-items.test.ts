import { describe, expect, mock, test } from "bun:test";
import { Editor, type JSONContent } from "@tiptap/core";
import {
  BLOCK_KIND,
  BLOCK_KINDS,
  DEFAULT_BLOCK_EDITOR_OPTIONS,
} from "../src/constants";
import { DEFAULT_BLOCK_EDITOR_LABELS } from "../src/label-defaults";
import { resolveLabels } from "../src/labels";
import { createSchemaExtensions } from "../src/schema";
import { createBlockSlashItems, filterSlashItems } from "../src/slash-items";
import type { SlashItem } from "../src/types";

const linkPolicy = {
  protocols: DEFAULT_BLOCK_EDITOR_OPTIONS.linkProtocols,
  relativeLinks: false,
};

describe("createBlockSlashItems", () => {
  test("one item per enabled block, in BLOCK_KINDS order, with the labels", () => {
    const items = createBlockSlashItems(
      [BLOCK_KIND.divider, BLOCK_KIND.heading2],
      DEFAULT_BLOCK_EDITOR_LABELS.blocks,
    );
    expect(
      items.map(({ id, label, description }) => ({ id, label, description })),
    ).toEqual([
      {
        id: "heading2",
        label: "Heading 2",
        description: "Medium section heading",
      },
      { id: "divider", label: "Divider", description: "A horizontal rule" },
    ]);
  });

  test("per-block label overrides merge with the defaults", () => {
    const labels = resolveLabels({ blocks: { divider: { title: "Rule" } } });
    const [divider] = createBlockSlashItems(
      [BLOCK_KIND.divider],
      labels.blocks,
    );
    expect(divider?.label).toBe("Rule");
    expect(divider?.description).toBe("A horizontal rule");
  });

  test("run deletes the trigger range, then changes the block", () => {
    const editor = new Editor({
      extensions: createSchemaExtensions({
        blocks: BLOCK_KINDS,
        marks: [],
        links: { ...linkPolicy, rel: "", target: "", openOnClick: false },
      }),
      content: "<p>/he</p>",
    });
    const [heading] = createBlockSlashItems(
      [BLOCK_KIND.heading1],
      DEFAULT_BLOCK_EDITOR_LABELS.blocks,
    );
    heading?.run({ editor, range: { from: 1, to: 4 } });
    const actual: JSONContent = editor.getJSON();
    expect(actual).toEqual({
      type: "doc",
      content: [{ type: "heading", attrs: { level: 1 } }],
    });
    editor.destroy();
  });
});

describe("filterSlashItems", () => {
  const item = (id: string, label: string, keywords?: string[]): SlashItem => ({
    id,
    label,
    keywords,
    run: mock(),
  });
  const items = [item("h1", "Heading 1", ["title"]), item("quote", "Quote")];

  test("matches label, id and keywords, case-insensitively", () => {
    expect(filterSlashItems(items, "TITLE").map((i) => i.id)).toEqual(["h1"]);
    expect(filterSlashItems(items, "quo").map((i) => i.id)).toEqual(["quote"]);
    expect(filterSlashItems(items, "h1").map((i) => i.id)).toEqual(["h1"]);
  });

  test("an empty query returns every item", () => {
    expect(filterSlashItems(items, "  ")).toHaveLength(2);
  });
});
