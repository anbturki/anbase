import type { Editor } from "@tiptap/core";
import { useRef } from "react";
import type { EditorDocument } from "./types";

interface EditorEvent {
  editor: Editor;
}

// A recreated editor (new schema or suggestion wiring) starts from the
// outgoing editor's content, read once when it is destroyed rather than on
// every render. Tiptap emits beforeCreate before it builds the first
// document from `content` (core Editor.ts constructor), so setting it there
// takes effect.
export function useCarriedDocument(initial: () => EditorDocument) {
  const carried = useRef<EditorDocument | null>(null);
  return {
    onBeforeCreate: ({ editor }: EditorEvent) => {
      editor.setOptions({ content: carried.current ?? initial() });
    },
    carryOnDestroy: (editor: Editor) => {
      editor.on("destroy", () => {
        carried.current = editor.getJSON();
      });
    },
  };
}
