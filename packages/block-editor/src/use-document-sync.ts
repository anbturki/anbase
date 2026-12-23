import type { Editor } from "@tiptap/core";
import type { Node as ProseMirrorNode, Schema } from "@tiptap/pm/model";
import { useCallback, useEffect, useRef } from "react";
import type { EditorDocument } from "./types";
import { useLatest } from "./use-latest";

type Normalize = (doc: EditorDocument) => EditorDocument;

export interface DocumentSyncOptions {
  editor: Editor | null;
  value: EditorDocument | undefined;
  onChange: ((doc: EditorDocument) => void) | undefined;
  changeDebounceMs: number;
  normalize: Normalize;
}

type Timer = ReturnType<typeof setTimeout>;

const UNACKNOWLEDGED_LIMIT = 32;

// `node` is built on first comparison, so an emit per keystroke (no debounce)
// never pays for a normalize pass.
interface Emitted {
  doc: EditorDocument;
  node: ProseMirrorNode | null;
  normalizedBy: Normalize | null;
}

// Both sides are normalized and rebuilt through the schema before comparing:
// the editor's JSON carries attribute defaults (a link's rel/target/title)
// that a stored or external document omits, and `Node.eq` fills them in.
function canonical(
  doc: EditorDocument,
  normalize: Normalize,
  schema: Schema,
): ProseMirrorNode {
  return schema.nodeFromJSON(normalize(doc));
}

function canonicalOf(
  entry: Emitted,
  normalize: Normalize,
  schema: Schema,
): ProseMirrorNode {
  const cached = entry.node;
  const fresh =
    cached !== null &&
    entry.normalizedBy === normalize &&
    cached.type.schema === schema;
  if (fresh) return cached;
  const node = canonical(entry.doc, normalize, schema);
  entry.node = node;
  entry.normalizedBy = normalize;
  return node;
}

// Drops every emitted document up to the one `value` repeats, by identity or
// by content, and reports whether it repeated one at all.
function acknowledge(
  emitted: Emitted[],
  value: EditorDocument,
  normalize: Normalize,
  schema: Schema,
): boolean {
  let index = emitted.findIndex((entry) => entry.doc === value);
  if (index < 0 && emitted.length) {
    const content = canonical(value, normalize, schema);
    index = emitted.findIndex((entry) =>
      canonicalOf(entry, normalize, schema).eq(content),
    );
  }
  if (index < 0) return false;
  emitted.splice(0, index + 1);
  return true;
}

// Rule for `value`: a copy of any document the editor emitted that the parent
// has not caught up to yet is an echo and never replaces the content, even
// when it is older than the latest keystroke. Any other document replaces the
// content, unless a local change is still waiting for its debounce: then the
// local change wins and is emitted as usual.
export function useDocumentSync({
  editor,
  value,
  onChange,
  changeDebounceMs,
  normalize,
}: DocumentSyncOptions): void {
  const onChangeRef = useLatest(onChange);
  const emitted = useRef<Emitted[]>([]);
  const pending = useRef<Timer | null>(null);

  const cancel = useCallback(() => {
    if (pending.current === null) return;
    clearTimeout(pending.current);
    pending.current = null;
  }, []);

  const emit = useCallback(() => {
    cancel();
    if (editor === null || editor.isDestroyed) return;
    const doc = editor.getJSON();
    emitted.current.push({ doc, node: null, normalizedBy: null });
    if (emitted.current.length > UNACKNOWLEDGED_LIMIT) emitted.current.shift();
    onChangeRef.current?.(doc);
  }, [editor, cancel, onChangeRef]);

  useEffect(() => {
    if (editor === null) return;
    const onUpdate = () => {
      if (changeDebounceMs <= 0) {
        emit();
        return;
      }
      cancel();
      pending.current = setTimeout(emit, changeDebounceMs);
    };
    const flush = () => {
      if (pending.current !== null) emit();
    };
    editor.on("update", onUpdate);
    editor.on("blur", flush);
    // Tiptap emits "destroy" before it tears the view down (core Editor.ts
    // destroy()), so a recreated editor's pending change can still be read.
    editor.on("destroy", flush);
    return () => {
      flush();
      editor.off("update", onUpdate);
      editor.off("blur", flush);
      editor.off("destroy", flush);
    };
  }, [editor, changeDebounceMs, emit, cancel]);

  useEffect(() => {
    if (editor === null || value === undefined) return;
    const { schema } = editor;
    if (acknowledge(emitted.current, value, normalize, schema)) return;
    if (pending.current !== null) return;
    const next = normalize(value);
    const current = canonical(editor.getJSON(), normalize, schema);
    if (schema.nodeFromJSON(next).eq(current)) return;
    emitted.current = [];
    const { from, to } = editor.state.selection;
    editor
      .chain()
      .setContent(next, { emitUpdate: false })
      .setTextSelection({ from, to })
      .run();
  }, [editor, value, normalize]);
}
