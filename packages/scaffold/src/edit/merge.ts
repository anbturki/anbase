import { KeyEditError } from "./errors";
import {
  KEY_EDIT_KIND,
  type KeyEdit,
  type KeyEditor,
  type KeyPath,
  type KeyPosition,
  type KeyTree,
  removeEdit,
  setEdit,
} from "./port";
import { assertSafePath, getIn, isPlainObject, toJson } from "./tree";

/**
 * - `add`: `next` has a key `local` lacks.
 * - `update`: the local value is still the base's, so `next`'s replaces it.
 * - `remove`: `next` dropped a key the base had and `local` still holds the
 *   base's value. Only against a true ancestor, so a key the base never
 *   wrote is never removed.
 * - `conflict`: the local value differs and nothing shows it was not edited;
 *   a `KeyRemovalChange` when the conflict is over a removal.
 */
export const KEY_CHANGE_OPS = ["add", "update", "remove", "conflict"] as const;
export type KeyChangeOp = (typeof KEY_CHANGE_OPS)[number];
export const KEY_CHANGE_OP = {
  add: "add",
  update: "update",
  remove: "remove",
  conflict: "conflict",
} as const satisfies Record<KeyChangeOp, KeyChangeOp>;

/** `next` sets the key to `next`. */
export interface KeyValueChange {
  path: KeyPath;
  op:
    | typeof KEY_CHANGE_OP.add
    | typeof KEY_CHANGE_OP.update
    | typeof KEY_CHANGE_OP.conflict;
  next: unknown;
  local?: unknown;
  removal?: never;
}

/** `next` dropped the key `local` still has. */
export interface KeyRemovalChange {
  path: KeyPath;
  op: typeof KEY_CHANGE_OP.remove | typeof KEY_CHANGE_OP.conflict;
  removal: true;
  local: unknown;
  next?: never;
}

export type KeyMergeChange = KeyValueChange | KeyRemovalChange;

export interface MergeBase<T> {
  /** The document `local` and `next` both started from. */
  value: T;
  /**
   * True when `value` is exactly what was written last time. Only then is a
   * key missing locally a deletion, and a key missing from `next` a removal.
   */
  ancestor: boolean;
}

export interface KeyMerge<T> {
  local: T;
  next: T;
  base: MergeBase<T> | null;
  /**
   * Rewrites a local or base value's JSON text before it is compared with
   * `next` (e.g. a renamed package scope); identity by default.
   */
  normalize?: (json: string) => string;
}

const identity = (json: string) => json;
/** A key's own value; never one inherited from `Object.prototype`. */
function own(tree: KeyTree, key: string): unknown {
  return Object.hasOwn(tree, key) ? tree[key] : undefined;
}

function childPath(path: KeyPath, key: string): KeyPath {
  const child = [...path, key];
  assertSafePath(child);
  return child;
}

interface Walk {
  base: MergeBase<KeyTree> | null;
  normalize: (json: string) => string;
  changes: KeyMergeChange[];
}

function decideLeaf(
  walk: Walk,
  path: KeyPath,
  local: unknown,
  next: unknown,
  baseValue: unknown,
): KeyValueChange | null {
  const { base, normalize } = walk;
  if (local === undefined) {
    const deletedLocally = base?.ancestor === true && baseValue !== undefined;
    if (!deletedLocally) return { path, op: KEY_CHANGE_OP.add, next };
    if (toJson(baseValue) === toJson(next)) return null;
    return { path, op: KEY_CHANGE_OP.conflict, next };
  }
  const nextText = toJson(next);
  if (toJson(local) === nextText) return null;
  const normalLocal = normalize(toJson(local));
  if (normalLocal === nextText) {
    return { path, op: KEY_CHANGE_OP.update, next, local };
  }
  if (base && baseValue !== undefined) {
    const baseText = normalize(toJson(baseValue));
    if (base.ancestor && baseText === nextText) return null;
    if (baseText === normalLocal) {
      return { path, op: KEY_CHANGE_OP.update, next, local };
    }
  }
  return { path, op: KEY_CHANGE_OP.conflict, next, local };
}

/** A key `next` dropped: removed while unedited, its unedited children removed one by one otherwise. */
function walkDropped(
  walk: Walk,
  path: KeyPath,
  local: unknown,
  baseValue: unknown,
): void {
  if (local === undefined) return;
  const { normalize, changes } = walk;
  if (normalize(toJson(local)) === normalize(toJson(baseValue))) {
    changes.push({ path, op: KEY_CHANGE_OP.remove, removal: true, local });
    return;
  }
  if (isPlainObject(local) && isPlainObject(baseValue)) {
    for (const key of Object.keys(baseValue)) {
      walkDropped(
        walk,
        childPath(path, key),
        own(local, key),
        own(baseValue, key),
      );
    }
    return;
  }
  changes.push({ path, op: KEY_CHANGE_OP.conflict, removal: true, local });
}

function walkKeys(
  walk: Walk,
  path: KeyPath,
  local: unknown,
  next: unknown,
  baseValue: unknown,
): void {
  if (!isPlainObject(next) || !isPlainObject(local)) {
    const change = decideLeaf(walk, path, local, next, baseValue);
    if (change) walk.changes.push(change);
    return;
  }
  const baseTree = isPlainObject(baseValue) ? baseValue : {};
  for (const key of Object.keys(next)) {
    walkKeys(
      walk,
      childPath(path, key),
      own(local, key),
      own(next, key),
      own(baseTree, key),
    );
  }
  if (!walk.base?.ancestor) return;
  for (const key of Object.keys(baseTree)) {
    if (Object.hasOwn(next, key)) continue;
    walkDropped(
      walk,
      childPath(path, key),
      own(local, key),
      own(baseTree, key),
    );
  }
}

/**
 * The per-key changes that carry `next`'s edits since `base` into `local`,
 * without touching a key only `local` has. Pure: nothing is written.
 * Throws `KeyEditError` (`invalid-path`) when `next` or the base has a key
 * in `UNSAFE_KEYS`.
 */
export function mergeKeys(input: KeyMerge<KeyTree>): KeyMergeChange[] {
  const walk: Walk = {
    base: input.base,
    normalize: input.normalize ?? identity,
    changes: [],
  };
  walkKeys(walk, [], input.local, input.next, input.base?.value);
  return walk.changes;
}

/**
 * `mergeKeys` over three texts in `editor`'s format; null when `local` or
 * `next` does not parse. A base that does not parse counts as no base.
 */
export function mergeKeyTexts(
  editor: KeyEditor,
  input: KeyMerge<string>,
): KeyMergeChange[] | null {
  const local = editor.parse(input.local);
  const next = editor.parse(input.next);
  if (!local || !next) return null;
  const base = parsedBase(editor, input.base);
  try {
    return mergeKeys({ local, next, base, normalize: input.normalize });
  } catch (error) {
    if (!(error instanceof KeyEditError)) throw error;
    throw new KeyEditError(editor.format, error.failure, { cause: error });
  }
}

function parsedBase(
  editor: KeyEditor,
  base: MergeBase<string> | null,
): MergeBase<KeyTree> | null {
  if (!base) return null;
  const value = editor.parse(base.value);
  if (!value) return null;
  return { value, ancestor: base.ancestor };
}

export function isRemoval(change: KeyMergeChange): change is KeyRemovalChange {
  return change.removal === true;
}

/** The edit that makes the local document take `next`'s side of a change. */
export function editOf(change: KeyMergeChange): KeyEdit {
  if (isRemoval(change)) return removeEdit(change.path);
  return setEdit(change.path, change.next);
}

/** The keys of the object at a path of the render, in its text's order. */
export type KeysOf = (parent: KeyPath) => readonly string[];

function positionIn(
  keysOf: KeysOf,
  path: KeyPath,
  present: (path: KeyPath) => boolean,
): KeyPosition | undefined {
  const key = path.at(-1);
  if (typeof key !== "string") return undefined;
  const parent = path.slice(0, -1);
  const keys = keysOf(parent);
  const at = keys.indexOf(key);
  if (at === -1) return undefined;
  const isPresent = (key: string) => present([...parent, key]);
  const previous = keys.slice(0, at).reverse().find(isPresent);
  if (previous !== undefined) return { after: previous };
  const following = keys.slice(at + 1).find(isPresent);
  return following === undefined ? undefined : { before: following };
}

const pathKey = (path: KeyPath) => JSON.stringify(path);

/**
 * The edits that make `local` take the render's side of `changes`, applied
 * in order, each new key placed where the render has it among its siblings
 * (after the nearest earlier one `local` has or an earlier edit adds, else
 * before the nearest later one) rather than at the end of its object.
 */
export function placedEdits(
  changes: readonly KeyMergeChange[],
  local: KeyTree,
  keysOf: KeysOf,
): KeyEdit[] {
  const added = new Set<string>();
  const present = (path: KeyPath) =>
    added.has(pathKey(path)) || getIn(local, path) !== undefined;
  return changes.map((change) => {
    const edit = editOf(change);
    if (edit.kind === KEY_EDIT_KIND.remove) return edit;
    added.add(pathKey(edit.path));
    const position = positionIn(keysOf, edit.path, present);
    return setEdit(edit.path, edit.value, position);
  });
}
