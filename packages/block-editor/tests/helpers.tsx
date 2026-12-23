import { expect } from "bun:test";
import { act, render, waitFor } from "@testing-library/react";
import type { Editor, JSONContent } from "@tiptap/core";
import { BlockEditor } from "../src/block-editor";
import type { BlockEditorProps } from "../src/block-editor-props";

export function documentOf(editor: Editor): JSONContent {
  return editor.getJSON();
}

export const tick = (ms = 0) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function settle(run?: () => void, ms = 0): Promise<void> {
  await act(async () => {
    run?.();
    await tick(ms);
  });
}

export async function renderEditor(props: BlockEditorProps = {}) {
  const ready: Editor[] = [];
  const onReady = (editor: Editor) => {
    ready.push(editor);
    props.onReady?.(editor);
  };
  const utils = render(<BlockEditor {...props} onReady={onReady} />);
  await waitFor(() => expect(ready.length).toBeGreaterThan(0));
  const editor = ready[0];
  const content = utils.container.querySelector<HTMLElement>(".ProseMirror");
  if (editor === undefined || content === null) {
    throw new Error("BlockEditor did not mount");
  }
  const rerender = (next: BlockEditorProps) =>
    utils.rerender(<BlockEditor {...next} onReady={onReady} />);
  return { ...utils, editor, content, ready, rerender };
}

export function press(
  target: HTMLElement,
  key: string,
  init: KeyboardEventInit = {},
): Promise<void> {
  return settle(() => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
        ...init,
      }),
    );
  });
}

export function typeText(editor: Editor, text: string): Promise<void> {
  return settle(() => {
    editor.chain().focus("end").insertContent(text).run();
  }, 5);
}

export const doc = (...content: JSONContent[]): JSONContent => ({
  type: "doc",
  content,
});
export const paragraph = (...content: JSONContent[]): JSONContent => ({
  type: "paragraph",
  content,
});
export const text = (value: string): JSONContent => ({
  type: "text",
  text: value,
});
export const mention = (
  kind: string,
  id: string,
  label?: string,
): JSONContent => ({
  type: "mention",
  attrs: { kind, id, label: label ?? null },
});
