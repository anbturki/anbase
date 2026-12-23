import { KEY_EDIT_FAILURE, KeyEditError } from "./errors";
import type {
  EditOptions,
  KeyEdit,
  KeyEditor,
  KeyPath,
  KeyPosition,
  KeyTree,
} from "./port";
import { removeEdit, setEdit } from "./port";
import { getIn, sameValue } from "./tree";

function parsed(editor: KeyEditor, text: string): KeyTree {
  const tree = editor.parse(text);
  if (!tree)
    throw new KeyEditError(editor.format, KEY_EDIT_FAILURE.unparseable);
  return tree;
}

/** The value at `path`; undefined when it is absent or the text does not parse. */
export function readKey(
  editor: KeyEditor,
  text: string,
  path: KeyPath,
): unknown {
  const tree = editor.parse(text);
  return tree ? getIn(tree, path) : undefined;
}

/** Throws `KeyEditError` when `text` is not `editor`'s format or an edit cannot be made exactly. */
export function applyKeyEdits(
  editor: KeyEditor,
  text: string,
  edits: readonly KeyEdit[],
  options?: EditOptions,
): string {
  parsed(editor, text);
  if (!edits.length) return text;
  return editor.apply(text, edits, options);
}

export interface SetKeyOptions extends EditOptions {
  /** Where the key goes when it is new; at the end of its object by default. */
  position?: KeyPosition;
}

/** Creates any missing parent objects; unchanged text when the key already holds `value`. */
export function setKey(
  editor: KeyEditor,
  text: string,
  path: KeyPath,
  value: unknown,
  options: SetKeyOptions = {},
): string {
  const current = getIn(parsed(editor, text), path);
  if (current !== undefined && sameValue(current, value)) return text;
  const edit = setEdit(path, value, options.position);
  return editor.apply(text, [edit], options);
}

export interface RemoveKeyOptions extends EditOptions {
  /** Remove only while the key still holds this value (compared as JSON). */
  expected?: unknown;
}

/** Unchanged text when the key is absent or no longer holds `options.expected`. */
export function removeKey(
  editor: KeyEditor,
  text: string,
  path: KeyPath,
  options: RemoveKeyOptions = {},
): string {
  const current = getIn(parsed(editor, text), path);
  if (current === undefined) return text;
  const guarded = options.expected !== undefined;
  if (guarded && !sameValue(current, options.expected)) return text;
  return editor.apply(text, [removeEdit(path)], options);
}
