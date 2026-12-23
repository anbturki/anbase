import { commentsKept, expectedComments } from "./comments";
import { KEY_EDIT_FAILURE, KeyEditError } from "./errors";
import {
  KEY_EDIT_KIND,
  type KeyEdit,
  type KeyEditor,
  type KeyTree,
} from "./port";
import {
  assertSafePath,
  deleteIn,
  isPlainObject,
  sameValue,
  setIn,
  unsharedCopy,
} from "./tree";

function expectedTree(
  editor: KeyEditor,
  tree: KeyTree,
  edits: readonly KeyEdit[],
): KeyTree {
  const expected = unsharedCopy(tree);
  if (!isPlainObject(expected)) {
    throw new KeyEditError(editor.format, KEY_EDIT_FAILURE.unparseable);
  }
  const coerce = editor.coerce ?? ((value: unknown) => value);
  for (const edit of edits) {
    switch (edit.kind) {
      case KEY_EDIT_KIND.set:
        inFormat(editor, () =>
          setIn(expected, edit.path, coerce(edit.value), edit.position),
        );
        break;
      case KEY_EDIT_KIND.remove:
        deleteIn(expected, edit.path);
        break;
    }
  }
  return expected;
}

// The tree helpers know no format; their refusal names the editor's.
function inFormat(editor: KeyEditor, edit: () => void): void {
  try {
    edit();
  } catch (cause) {
    if (!(cause instanceof KeyEditError)) throw cause;
    throw new KeyEditError(editor.format, cause.failure, { cause });
  }
}

/**
 * `editor` whose `apply` re-parses its own output and throws `KeyEditError`
 * unless it holds exactly the input's keys with the edits made, compared
 * against a copy that shares nothing (so an edit reaching an aliased YAML
 * neighbour is caught), and whose `layout` changes no key. A path through
 * `UNSAFE_KEYS` is refused first. A library
 * refusing an edit, text that no longer parses, and a neighbour lost along
 * with a removed key all stop here instead of reaching a file.
 */
export function verifying(editor: KeyEditor): KeyEditor {
  return {
    ...editor,
    apply(text, edits, options) {
      for (const edit of edits) assertSafePath(edit.path, editor.format);
      const tree = editor.parse(text);
      if (!tree) {
        throw new KeyEditError(editor.format, KEY_EDIT_FAILURE.unparseable);
      }
      const expected = expectedTree(editor, tree, edits);
      const out = guarded(editor, () => editor.apply(text, edits, options));
      const result = safeParse(editor, out);
      if (!result) {
        throw new KeyEditError(
          editor.format,
          KEY_EDIT_FAILURE["unparseable-result"],
        );
      }
      const wrong =
        !sameValue(result, expected) || !commentsStay(editor, text, out, edits);
      if (wrong) {
        throw new KeyEditError(
          editor.format,
          KEY_EDIT_FAILURE["unexpected-result"],
        );
      }
      return out;
    },
    layout(text, layout) {
      const tree = editor.parse(text);
      if (!tree) {
        throw new KeyEditError(editor.format, KEY_EDIT_FAILURE.unparseable);
      }
      const out = guarded(editor, () => editor.layout(text, layout));
      if (!sameValue(safeParse(editor, out), tree)) {
        throw new KeyEditError(
          editor.format,
          KEY_EDIT_FAILURE["unexpected-result"],
        );
      }
      return out;
    },
  };
}

// A library's own error becomes a `KeyEditError`, so callers catch one type.
function guarded(editor: KeyEditor, write: () => string): string {
  try {
    return write();
  } catch (cause) {
    if (cause instanceof KeyEditError) throw cause;
    throw new KeyEditError(editor.format, KEY_EDIT_FAILURE["edit-failed"], {
      cause,
    });
  }
}

function commentsStay(
  editor: KeyEditor,
  text: string,
  out: string,
  edits: readonly KeyEdit[],
): boolean {
  if (!editor.trailingComments) return true;
  const before = editor.trailingComments(text);
  const { comments, edited } = expectedComments(before, edits);
  return commentsKept(comments, editor.trailingComments(out), edited);
}

function safeParse(editor: KeyEditor, text: string): KeyTree | null {
  try {
    return editor.parse(text);
  } catch {
    return null;
  }
}
