import {
  KEY_CHANGE_OP,
  KEY_FORMAT,
  KeyEditError,
  type KeyEditor,
  type KeyFormat,
  type KeyMergeChange,
  type KeyPath,
  type KeyTree,
  keyEditorFor,
  mergeKeyTexts,
} from "./edit";
import { LINE_BREAK } from "./edit/layout";
import {
  DEFAULT_NEW_KEY_PLACEMENT,
  mergeEdits,
  type NewKeyPlacement,
  PATCH_FORMAT,
  type PatchFileOptions,
  patchFormatOf,
} from "./patch";

export interface OwnedKeySides {
  local: string;
  /** The stored render the project last got, a true ancestor. */
  base: string;
  next: string;
}

function isTree(value: unknown): value is KeyTree {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasPath(tree: KeyTree, path: KeyPath): boolean {
  let at: unknown = tree;
  for (const key of path) {
    if (!isTree(at) || !Object.hasOwn(at, key)) return false;
    at = at[key];
  }
  return true;
}

/** Every object key path in `tree`, parents before their children. */
function keyPaths(tree: KeyTree, prefix: KeyPath = []): KeyPath[] {
  const paths: KeyPath[] = [];
  for (const [key, value] of Object.entries(tree)) {
    const path = [...prefix, key];
    paths.push(path);
    if (isTree(value)) paths.push(...keyPaths(value, path));
  }
  return paths;
}

/**
 * The merge kept a key the template removed: a local key added under an
 * object the template dropped keeps that object alive, half of it.
 */
function keepsRemovedKey(
  result: KeyTree,
  base: KeyTree,
  next: KeyTree,
): boolean {
  return keyPaths(result).some(
    (path) => hasPath(base, path) && !hasPath(next, path),
  );
}

// A full-line or trailing comment, per format; strict JSON has none. A match
// inside a string value only makes the check stricter.
const COMMENT_PATTERNS: Partial<Record<KeyFormat, RegExp>> = {
  [KEY_FORMAT.jsonc]: /\/\/.*$|\/\*.*$/,
  [KEY_FORMAT.yaml]: /(?:^|\s)#.*$/,
  [KEY_FORMAT.env]: /^\s*#.*$/,
};

function commentsOf(format: KeyFormat, text: string): string[] {
  const pattern = COMMENT_PATTERNS[format];
  if (!pattern) return [];
  const comments: string[] = [];
  for (const line of text.split(LINE_BREAK)) {
    const found = pattern.exec(line)?.[0].trim();
    if (found) comments.push(found);
  }
  return comments;
}

/** A comment the project wrote (in local, not in base) that the merge would drop with a removed key. */
function dropsProjectComment(
  format: KeyFormat,
  sides: OwnedKeySides,
  result: string,
): boolean {
  const anbase = new Set(commentsOf(format, sides.base));
  const kept = new Set(commentsOf(format, result));
  return commentsOf(format, sides.local).some(
    (comment) => !anbase.has(comment) && !kept.has(comment),
  );
}

function applied(
  editor: KeyEditor,
  text: string,
  changes: readonly KeyMergeChange[],
  sides: OwnedKeySides,
  placement: NewKeyPlacement,
): string {
  if (!changes.length) return text;
  const texts = { local: text, next: sides.next };
  return editor.apply(text, mergeEdits(editor, texts, changes, placement), {
    template: sides.next,
    origin: sides.base,
  });
}

/**
 * The template's own change, replayed key by key on its base, gives the
 * render back byte for byte: nothing it changed (a comment, key order,
 * layout) lies outside the keys a key merge carries.
 */
function onlyKeysMoved(
  editor: KeyEditor,
  sides: OwnedKeySides,
  placement: NewKeyPlacement,
): boolean {
  const templateChanges = mergeKeyTexts(editor, {
    local: sides.base,
    next: sides.next,
    base: { value: sides.base, ancestor: true },
  });
  if (!templateChanges) return false;
  const replayed = applied(
    editor,
    sides.base,
    templateChanges,
    sides,
    placement,
  );
  return replayed === sides.next;
}

/**
 * An owned key-format file (`wrangler.jsonc`, a `.json` file) whose line
 * merge conflicts, merged key by key against its stored base instead: two
 * sides changing different keys next to each other no longer overlap. Null,
 * so the line conflict stands, when a side does not parse, a key conflicts,
 * an edit cannot be made exactly, the template changed anything besides
 * key values (a comment, key order), the result would keep part of an
 * object the template removed, or a comment the project wrote would go
 * with a key the template removed.
 */
export function mergeOwnedKeys(
  path: string,
  sides: OwnedKeySides,
  options: PatchFileOptions = {},
): string | null {
  const format = patchFormatOf(path, options);
  if (format === PATCH_FORMAT.text) return null;
  const editor = keyEditorFor(path, { format, layout: options.layout });
  if (!editor) return null;
  const placement = options.newKeys ?? DEFAULT_NEW_KEY_PLACEMENT;
  try {
    if (!onlyKeysMoved(editor, sides, placement)) return null;
    const changes = mergeKeyTexts(editor, {
      local: sides.local,
      next: sides.next,
      base: { value: sides.base, ancestor: true },
    });
    if (!changes) return null;
    if (changes.some((change) => change.op === KEY_CHANGE_OP.conflict)) {
      return null;
    }
    const merged = applied(editor, sides.local, changes, sides, placement);
    const trees = {
      result: editor.parse(merged),
      base: editor.parse(sides.base),
      next: editor.parse(sides.next),
    };
    if (!trees.result || !trees.base || !trees.next) return null;
    if (keepsRemovedKey(trees.result, trees.base, trees.next)) return null;
    if (dropsProjectComment(editor.format, sides, merged)) return null;
    return merged;
  } catch (error) {
    if (error instanceof KeyEditError) return null;
    throw error;
  }
}
