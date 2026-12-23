import { afterEach, describe, expect, mock, test } from "bun:test";
import { FIELD_VARIANT_CLASSES, type FieldVariant } from "@anbase/components";
import { cleanup } from "@testing-library/react";
import { Extension } from "@tiptap/core";
import { BLOCK_KIND } from "../src/constants";
import { BLOCK_EDITOR_CONTENT_CLASSES } from "../src/content-attributes";
import { doc, paragraph, renderEditor, text, typeText } from "./helpers";

afterEach(cleanup);

describe("BlockEditor defaults", () => {
  test("fills its parent as an outline field and marks the content as prose", async () => {
    const { container, content } = await renderEditor();
    const root = container.querySelector('[data-slot="block-editor"]');
    for (const name of [
      "flex",
      "h-full",
      "min-h-0",
      "flex-col",
      "rounded-lg",
      ...FIELD_VARIANT_CLASSES.outline.split(" "),
    ]) {
      expect(root?.classList.contains(name)).toBe(true);
    }
    expect(content.getAttribute("role")).toBe("textbox");
    expect(content.getAttribute("aria-multiline")).toBe("true");
    expect(content.getAttribute("aria-label")).toBe("Editor");
    expect(content.getAttribute("aria-readonly")).toBe("false");
    expect(content.getAttribute("aria-haspopup")).toBe("listbox");
    expect(content.hasAttribute("data-prose")).toBe(true);
    expect(content.getAttribute("dir")).toBe("auto");
    for (const name of BLOCK_EDITOR_CONTENT_CLASSES.split(" ")) {
      expect(content.classList.contains(name)).toBe(true);
    }
  });

  test("every block resolves its own direction under dir=auto", async () => {
    const { content } = await renderEditor({
      defaultValue: doc(paragraph(text("مرحبا")), paragraph(text("hello"))),
    });
    const blocks = content.querySelectorAll("p");
    expect(blocks).toHaveLength(2);
    for (const block of blocks) expect(block.getAttribute("dir")).toBe("auto");
  });

  test("dir=rtl sets the direction once, on the content", async () => {
    const { content } = await renderEditor({
      dir: "rtl",
      defaultValue: doc(paragraph(text("مرحبا"))),
    });
    expect(content.getAttribute("dir")).toBe("rtl");
    expect(content.querySelector("p")?.hasAttribute("dir")).toBe(false);
  });

  test("an empty editor shows the placeholder naming the slash trigger", async () => {
    const { content } = await renderEditor();
    expect(
      content
        .querySelector("[data-placeholder]")
        ?.getAttribute("data-placeholder"),
    ).toBe("Write something, or type / for blocks");
  });

  test("the document is JSON and holds no direction attribute", async () => {
    const onChange = mock();
    const { editor } = await renderEditor({ onChange, changeDebounceMs: 0 });
    await typeText(editor, "hi");
    expect(onChange).toHaveBeenLastCalledWith(doc(paragraph(text("hi"))));
  });
});

describe("BlockEditor options", () => {
  test("className, contentClassName, variant, rounded and extra props land on the right elements", async () => {
    const { container, content } = await renderEditor({
      className: "custom-root",
      contentClassName: "custom-content",
      variant: "ghost",
      rounded: "none",
      id: "notes",
    });
    const root = container.querySelector('[data-slot="block-editor"]');
    expect(root?.id).toBe("notes");
    expect(root?.classList.contains("custom-root")).toBe(true);
    expect(root?.classList.contains("rounded-none")).toBe(true);
    expect(root?.classList.contains("border-transparent")).toBe(true);
    expect(root?.classList.contains("border-input")).toBe(false);
    expect(content.classList.contains("custom-content")).toBe(true);
  });

  test("the root takes its focus look from focus-within, since focus sits on the content", async () => {
    const root = async (variant?: FieldVariant) => {
      const { container } = await renderEditor({ variant });
      const element = container.querySelector('[data-slot="block-editor"]');
      cleanup();
      return element;
    };
    const outline = await root();
    for (const name of [
      "focus-within:border-ring",
      "focus-within:ring-(length:--ring-width)",
      "focus-within:ring-ring",
    ]) {
      expect(outline?.classList.contains(name)).toBe(true);
    }
    expect(outline?.classList.contains("focus-within:bg-transparent")).toBe(
      false,
    );

    const ghost = await root("ghost");
    for (const name of [
      "hover:bg-accent",
      "focus-within:bg-transparent",
      "focus-within:hover:bg-transparent",
      "focus-within:border-input",
    ]) {
      expect(ghost?.classList.contains(name)).toBe(true);
    }
    expect(ghost?.classList.contains("focus-within:border-ring")).toBe(false);
  });

  test("labels override the accessible name and the placeholder", async () => {
    const { content } = await renderEditor({
      labels: { editor: "Instructions", placeholder: () => "Describe it" },
    });
    expect(content.getAttribute("aria-label")).toBe("Instructions");
    expect(
      content
        .querySelector("[data-placeholder]")
        ?.getAttribute("data-placeholder"),
    ).toBe("Describe it");
  });

  test("slash={false} drops the popup and the trigger from the placeholder", async () => {
    const { content } = await renderEditor({ slash: false });
    expect(content.hasAttribute("aria-haspopup")).toBe(false);
    expect(
      content
        .querySelector("[data-placeholder]")
        ?.getAttribute("data-placeholder"),
    ).toBe("Write something");
  });

  test("blocks and marks outside the configured sets are not in the schema", async () => {
    const { editor } = await renderEditor({
      blocks: [BLOCK_KIND.paragraph, BLOCK_KIND.heading2],
      marks: [],
    });
    expect(Object.keys(editor.schema.nodes).sort()).toEqual([
      "doc",
      "hardBreak",
      "heading",
      "mention",
      "paragraph",
      "text",
    ]);
    expect(Object.keys(editor.schema.marks)).toEqual([]);
  });

  test("underline is never in the schema: Markdown cannot write it", async () => {
    const { editor } = await renderEditor();
    expect(editor.schema.marks.underline).toBeUndefined();
  });

  test("extensions are appended and onReady receives the editor", async () => {
    const probe = Extension.create({ name: "probeExtension" });
    const onReady = mock();
    const { editor } = await renderEditor({ extensions: [probe], onReady });
    expect(
      editor.extensionManager.extensions.map((extension) => extension.name),
    ).toContain("probeExtension");
    expect(onReady).toHaveBeenCalledWith(editor);
  });
});
