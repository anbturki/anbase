import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { cleanup } from "@testing-library/react";
import type { Editor, JSONContent } from "@tiptap/core";
import { BLOCK_KIND } from "../src/constants";
import {
  doc,
  documentOf,
  mention,
  paragraph,
  renderEditor,
  settle,
  text,
  typeText,
} from "./helpers";

afterEach(cleanup);

const LONG_DEBOUNCE_MS = 10_000;

const linked = (value: string, href = "https://example.com"): JSONContent => ({
  type: "text",
  text: value,
  marks: [{ type: "link", attrs: { href } }],
});

function countTransactions(editor: Editor): () => number {
  let count = 0;
  editor.on("transaction", () => {
    count += 1;
  });
  return () => count;
}

async function staleEchoText(start: JSONContent): Promise<string> {
  let value = start;
  const onChange = mock((next: JSONContent) => {
    value = structuredClone(next);
  });
  const { editor, rerender } = await renderEditor({
    value,
    onChange,
    changeDebounceMs: 0,
  });
  await typeText(editor, " one");
  const olderEcho = value;
  await typeText(editor, " two");
  rerender({ value: olderEcho, onChange, changeDebounceMs: 0 });
  await settle();
  return editor.getText();
}

describe("BlockEditor recreation", () => {
  test("a change pending when the editor is recreated is still emitted", async () => {
    const onChange = mock();
    const { editor, ready, rerender } = await renderEditor({
      onChange,
      changeDebounceMs: LONG_DEBOUNCE_MS,
    });
    await typeText(editor, "draft");
    rerender({
      onChange,
      changeDebounceMs: LONG_DEBOUNCE_MS,
      blocks: [BLOCK_KIND.paragraph],
    });
    await settle(undefined, 5);
    expect(ready).toHaveLength(2);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(doc(paragraph(text("draft"))));
    expect(ready[1] && documentOf(ready[1])).toEqual(
      doc(paragraph(text("draft"))),
    );
  });

  test("a re-render that keeps the editor never serialises the document", async () => {
    const { editor, rerender } = await renderEditor({});
    const getJSON = spyOn(editor, "getJSON");
    rerender({ labels: { editor: "Notes" } });
    rerender({ className: "other" });
    await settle();
    expect(getJSON).not.toHaveBeenCalled();
  });
});

describe("BlockEditor value echoes", () => {
  test("a cloned older echo arriving after more typing is ignored", async () => {
    let value: JSONContent = doc(paragraph(text("start")));
    const onChange = mock((next: JSONContent) => {
      value = structuredClone(next);
    });
    const { editor, rerender } = await renderEditor({
      value,
      onChange,
      changeDebounceMs: 0,
    });
    await typeText(editor, " one");
    const olderEcho = value;
    await typeText(editor, " two");
    rerender({ value: olderEcho, onChange, changeDebounceMs: 0 });
    await settle();
    expect(editor.getText()).toBe("start one two");
    rerender({ value, onChange, changeDebounceMs: 0 });
    await settle();
    expect(editor.getText()).toBe("start one two");
  });

  test("an external value waits while a newer local change is pending", async () => {
    const onChange = mock();
    const { editor, rerender } = await renderEditor({
      value: doc(paragraph(text("start"))),
      onChange,
      changeDebounceMs: LONG_DEBOUNCE_MS,
    });
    await typeText(editor, " typed");
    rerender({
      value: doc(paragraph(text("from server"))),
      onChange,
      changeDebounceMs: LONG_DEBOUNCE_MS,
    });
    await settle();
    expect(editor.getText()).toBe("start typed");
    expect(onChange).not.toHaveBeenCalled();
  });

  test("an external value that is no echo still replaces the content", async () => {
    let value: JSONContent = doc(paragraph(text("start")));
    const onChange = mock((next: JSONContent) => {
      value = structuredClone(next);
    });
    const { editor, rerender } = await renderEditor({
      value,
      onChange,
      changeDebounceMs: 0,
    });
    await typeText(editor, " one");
    rerender({ value, onChange, changeDebounceMs: 0 });
    await settle();
    rerender({
      value: doc(paragraph(text("start"))),
      onChange,
      changeDebounceMs: 0,
    });
    await settle();
    expect(editor.getText()).toBe("start");
  });

  test("a cloned older echo of a linked document is ignored", async () => {
    expect(await staleEchoText(doc(paragraph(linked("start"))))).toBe(
      "start one two",
    );
  });

  test("a cloned older echo with a link, mention and code block is ignored", async () => {
    const start = doc(
      { type: "codeBlock", content: [text("code")] },
      paragraph(mention("user", "u1"), text(" "), linked("start")),
    );
    expect(await staleEchoText(start)).toBe("code\n\n@u1 start one two");
  });

  test("an external linked value replaces the content once", async () => {
    const onChange = mock();
    const { editor, rerender } = await renderEditor({
      value: doc(paragraph(text("start"))),
      onChange,
    });
    const transactions = countTransactions(editor);
    const external = doc(paragraph(linked("from server", "https://x.test")));
    rerender({ value: external, onChange });
    await settle();
    expect(editor.getText()).toBe("from server");
    rerender({ value: structuredClone(external), onChange });
    await settle(undefined, 5);
    expect(transactions()).toBe(1);
    expect(onChange).not.toHaveBeenCalled();
  });

  test("a value equal to the document after normalizing leaves it alone", async () => {
    const { editor, rerender } = await renderEditor({
      value: doc(paragraph(linked("start"))),
    });
    const transactions = countTransactions(editor);
    const setContent = spyOn(editor.commands, "setContent");
    rerender({ value: structuredClone(editor.getJSON()) });
    await settle();
    expect(transactions()).toBe(0);
    expect(setContent).not.toHaveBeenCalled();
  });

  test("emitting on every keystroke never normalizes the emitted document", async () => {
    const onChange = mock();
    const { editor } = await renderEditor({
      value: doc(paragraph(linked("start"))),
      onChange,
      changeDebounceMs: 0,
    });
    const build = spyOn(editor.schema, "nodeFromJSON");
    await typeText(editor, " one");
    await typeText(editor, " two");
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(build).not.toHaveBeenCalled();
  });
});
