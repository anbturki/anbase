import { afterEach, describe, expect, test } from "bun:test";
import { cleanup } from "@testing-library/react";
import { BLOCK_EDITOR_CONTENT_CLASSES } from "../src/content-attributes";
import { renderEditor } from "./helpers";

afterEach(cleanup);

const DEFAULT_SCROLLER_CLASSES = "min-h-0 flex-1 overflow-auto";

describe("BlockEditor textbox attributes", () => {
  test("defaults: labelled textbox that announces a list popup", async () => {
    const { content } = await renderEditor();
    expect(content.getAttribute("role")).toBe("textbox");
    expect(content.getAttribute("aria-label")).toBe("Editor");
    expect(content.getAttribute("aria-haspopup")).toBe("listbox");
    expect(content.getAttribute("aria-autocomplete")).toBe("list");
    expect(content.hasAttribute("aria-labelledby")).toBe(false);
  });

  test("no popup, no aria-autocomplete", async () => {
    const { content } = await renderEditor({ slash: false });
    expect(content.hasAttribute("aria-haspopup")).toBe(false);
    expect(content.hasAttribute("aria-autocomplete")).toBe(false);
  });

  test("contentProps land on the textbox", async () => {
    const { content } = await renderEditor({
      contentProps: {
        id: "notes",
        "aria-describedby": "notes-help",
        "aria-invalid": true,
        "aria-required": false,
        "data-testid": "notes-box",
        lang: "ar",
      },
    });
    expect(content.id).toBe("notes");
    expect(content.getAttribute("aria-describedby")).toBe("notes-help");
    expect(content.getAttribute("aria-invalid")).toBe("true");
    expect(content.getAttribute("aria-required")).toBe("false");
    expect(content.getAttribute("data-testid")).toBe("notes-box");
    expect(content.getAttribute("lang")).toBe("ar");
  });

  test("aria-labelledby replaces the default aria-label", async () => {
    const { content } = await renderEditor({
      contentProps: { "aria-labelledby": "notes-label" },
    });
    expect(content.getAttribute("aria-labelledby")).toBe("notes-label");
    expect(content.hasAttribute("aria-label")).toBe(false);
  });

  test("the editor's own ARIA wiring wins over contentProps", async () => {
    const { content } = await renderEditor({
      slash: false,
      contentProps: {
        "data-prose": "no",
        ...{
          role: "presentation",
          class: "hijacked",
          "aria-label": "Mine",
          "aria-haspopup": "menu",
          "aria-autocomplete": "inline",
          "aria-controls": "elsewhere",
        },
      },
    });
    expect(content.getAttribute("role")).toBe("textbox");
    expect(content.getAttribute("aria-label")).toBe("Editor");
    expect(content.getAttribute("data-prose")).toBe("");
    expect(content.hasAttribute("aria-haspopup")).toBe(false);
    expect(content.hasAttribute("aria-autocomplete")).toBe(false);
    expect(content.hasAttribute("aria-controls")).toBe(false);
    expect(content.className).not.toContain("hijacked");
    expect(content.className).toContain(BLOCK_EDITOR_CONTENT_CLASSES);
  });
});

describe("BlockEditor scroller", () => {
  test("defaults to the flex-fill scroller", async () => {
    const { content } = await renderEditor();
    expect(content.parentElement?.className).toBe(DEFAULT_SCROLLER_CLASSES);
  });

  test("scrollerClassName merges onto the scroller", async () => {
    const { content } = await renderEditor({
      scrollerClassName: "overflow-hidden px-2",
    });
    expect(content.parentElement?.className).toBe(
      "min-h-0 flex-1 overflow-hidden px-2",
    );
  });
});
