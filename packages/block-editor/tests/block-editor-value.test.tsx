import { afterEach, describe, expect, mock, test } from "bun:test";
import { cleanup, fireEvent } from "@testing-library/react";
import { BLOCK_KIND } from "../src/constants";
import {
  doc,
  documentOf,
  paragraph,
  renderEditor,
  settle,
  text,
  tick,
  typeText,
} from "./helpers";

afterEach(cleanup);

describe("BlockEditor value", () => {
  test("typing emits once after the debounce, not on every keystroke", async () => {
    const onChange = mock();
    const { editor } = await renderEditor({ onChange, changeDebounceMs: 40 });
    await typeText(editor, "a");
    await typeText(editor, "b");
    expect(onChange).not.toHaveBeenCalled();
    await settle(undefined, 60);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(doc(paragraph(text("ab"))));
  });

  test("blur flushes a pending change", async () => {
    const onChange = mock();
    const { editor, content } = await renderEditor({
      onChange,
      changeDebounceMs: 10_000,
    });
    await typeText(editor, "draft");
    expect(onChange).not.toHaveBeenCalled();
    await settle(() => {
      editor.commands.blur();
      fireEvent.blur(content);
    });
    expect(onChange).toHaveBeenCalledWith(doc(paragraph(text("draft"))));
  });

  test("unmounting flushes a pending change", async () => {
    const onChange = mock();
    const { editor, unmount } = await renderEditor({
      onChange,
      changeDebounceMs: 10_000,
    });
    await typeText(editor, "last");
    unmount();
    expect(onChange).toHaveBeenCalledWith(doc(paragraph(text("last"))));
  });

  test("echoing the emitted document back does not reset the content or the cursor", async () => {
    let value = doc(paragraph(text("start")));
    const onChange = mock((next: typeof value) => {
      value = next;
    });
    const { editor, rerender } = await renderEditor({
      value,
      onChange,
      changeDebounceMs: 0,
    });
    await typeText(editor, " more");
    const setContent = mock();
    editor.on("transaction", setContent);
    const cursor = editor.state.selection.from;
    rerender({ value, onChange, changeDebounceMs: 0 });
    await settle();
    expect(setContent).not.toHaveBeenCalled();
    expect(editor.state.selection.from).toBe(cursor);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  test("an external value replaces the content without emitting and keeps the cursor", async () => {
    const onChange = mock();
    const { editor, rerender } = await renderEditor({
      value: doc(paragraph(text("hello world"))),
      onChange,
      changeDebounceMs: 0,
    });
    await settle(() => {
      editor.commands.setTextSelection(4);
    });
    rerender({
      value: doc(paragraph(text("HELLO world"))),
      onChange,
      changeDebounceMs: 0,
    });
    await settle();
    expect(documentOf(editor)).toEqual(doc(paragraph(text("HELLO world"))));
    expect(editor.state.selection.from).toBe(4);
    expect(onChange).not.toHaveBeenCalled();
  });

  test("an external value outside the schema is narrowed, not rejected", async () => {
    const { editor } = await renderEditor({
      blocks: [BLOCK_KIND.paragraph],
      value: doc({
        type: "heading",
        attrs: { level: 1 },
        content: [text("Title")],
      }),
    });
    expect(documentOf(editor)).toEqual(doc(paragraph(text("Title"))));
  });

  test("a schema change recreates the editor with the typed content", async () => {
    const { editor, ready, rerender } = await renderEditor({});
    await typeText(editor, "kept");
    rerender({ blocks: [BLOCK_KIND.paragraph] });
    await settle(undefined, 5);
    expect(ready).toHaveLength(2);
    expect(ready[1] && documentOf(ready[1])).toEqual(
      doc(paragraph(text("kept"))),
    );
  });

  test("readOnly toggles editing without recreating the editor", async () => {
    const { content, ready, rerender, editor } = await renderEditor({});
    rerender({ readOnly: true });
    await settle();
    expect(content.getAttribute("contenteditable")).toBe("false");
    expect(content.getAttribute("aria-readonly")).toBe("true");
    expect(editor.isEditable).toBe(false);
    rerender({ readOnly: false });
    await settle();
    expect(content.getAttribute("contenteditable")).toBe("true");
    expect(content.getAttribute("role")).toBe("textbox");
    expect(ready).toHaveLength(1);
  });
});

describe("BlockEditor links", () => {
  test("a pasted javascript: link keeps its text but not the link", async () => {
    const { editor, content } = await renderEditor();
    await settle(() => {
      editor.commands.focus();
      editor.view.pasteHTML(
        '<p><a href="javascript:alert(1)">bad</a> <a href="https://ok.test">good</a></p>',
      );
    });
    const hrefs = [...content.querySelectorAll("a")].map((anchor) =>
      anchor.getAttribute("href"),
    );
    expect(hrefs).toEqual(["https://ok.test"]);
    expect(editor.getText()).toContain("bad");
    expect(JSON.stringify(editor.getJSON())).not.toContain("javascript:");
  });

  test("links carry the shared rel and target", async () => {
    const { content } = await renderEditor({
      defaultValue: doc(
        paragraph({
          type: "text",
          text: "site",
          marks: [{ type: "link", attrs: { href: "https://ok.test" } }],
        }),
      ),
    });
    const anchor = content.querySelector("a");
    expect(anchor?.getAttribute("rel")).toBe("noopener noreferrer nofollow");
    expect(anchor?.getAttribute("target")).toBe("_blank");
  });

  test("a stored javascript: link is dropped when the value is loaded", async () => {
    const { editor, content } = await renderEditor({
      value: doc(
        paragraph({
          type: "text",
          text: "x",
          marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }],
        }),
      ),
    });
    await tick();
    expect(content.querySelector("a")).toBeNull();
    expect(documentOf(editor)).toEqual(doc(paragraph(text("x"))));
  });
});
