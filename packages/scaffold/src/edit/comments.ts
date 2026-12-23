import { KEY_EDIT_KIND, type KeyEdit, type KeyPath } from "./port";

/** How one format writes a comment line, and which comment lines are not a key's own. */
export interface CommentSyntax {
  isComment(line: string): boolean;
  /** A commented-out entry (`# KEY=value`, `// "key": 1`), kept on purpose. */
  isDisabledEntry(line: string): boolean;
}

const SECTION_RULE = /[=\-*_~#/]{3,}/;

/** A comment drawn as a rule (`# ==== Database ====`) heads a section, not one key. */
function isSectionHeader(line: string): boolean {
  return SECTION_RULE.test(line.trim().slice(1));
}

/** How many comment lines directly above line `at` describe that line's key. */
export function commentsAbove(
  lines: readonly string[],
  at: number,
  syntax: CommentSyntax,
): number {
  let count = 0;
  for (let i = at - 1; i >= 0; i--) {
    const line = lines[i] ?? "";
    if (!syntax.isComment(line)) break;
    if (syntax.isDisabledEntry(line) || isSectionHeader(line)) break;
    count++;
  }
  return count;
}

/**
 * How many of `local`'s comment lines (nearest the key last) go with the
 * key: all of them without an origin, otherwise only the trailing run the
 * origin has above the same key.
 */
export function removableComments(
  local: readonly string[],
  origin: readonly string[] | null,
): number {
  if (!origin) return local.length;
  let count = 0;
  while (count < local.length && count < origin.length) {
    const mine = local[local.length - 1 - count]?.trim();
    const theirs = origin[origin.length - 1 - count]?.trim();
    if (mine !== theirs) break;
    count++;
  }
  return count;
}

/** A path's key in a `KeyEditor.trailingComments` map. */
export const commentKey = (path: KeyPath): string => JSON.stringify(path);

// `own` covers the path's own comment and any suffixed one (a bracket's).
function isWithin(key: string, path: KeyPath): boolean {
  const own = commentKey(path);
  return key.startsWith(own) || key.startsWith(`${own.slice(0, -1)},`);
}

const INDEX_STEP = /^(\d+)(.*)$/s;

/** A removed array item: the array's path and the item's index. */
function removedItem(edit: KeyEdit): [KeyPath, number] | null {
  const index = edit.path.at(-1);
  const removes = edit.kind === KEY_EDIT_KIND.remove;
  if (!removes || typeof index !== "number") return null;
  return [edit.path.slice(0, -1), index];
}

/** The index a later item moves to once `removed` goes; null for the removed one. */
function shiftedIndex(at: number, removed: number): number | null {
  if (at === removed) return null;
  return at < removed ? at : at - 1;
}

/** A comment key under the array at `list`, with its item's index moved. */
function shiftedKey(key: string, list: KeyPath, removed: number) {
  const prefix = `${commentKey(list).slice(0, -1)}${list.length ? "," : ""}`;
  if (!key.startsWith(prefix)) return key;
  const step = INDEX_STEP.exec(key.slice(prefix.length));
  if (!step) return key;
  const at = shiftedIndex(Number(step[1]), removed);
  return at === null ? null : `${prefix}${at}${step[2]}`;
}

function shiftedPath(path: KeyPath, list: KeyPath, removed: number) {
  const step = path[list.length];
  const within = list.every((segment, i) => path[i] === segment);
  if (!within || typeof step !== "number") return path;
  const at = shiftedIndex(step, removed);
  if (at === null) return null;
  return [...list, at, ...path.slice(list.length + 1)];
}

/**
 * The comments `before` holds, keyed as they should be after `edits`, and
 * the paths whose comments the edits may replace. Removing an array item
 * moves the items after it up one index, so their comments are expected
 * there; it replaces no other comment.
 */
export function expectedComments(
  before: ReadonlyMap<string, string>,
  edits: readonly KeyEdit[],
): { comments: Map<string, string>; edited: KeyPath[] } {
  let comments = new Map(before);
  let edited: KeyPath[] = [];
  for (const edit of edits) {
    const removed = removedItem(edit);
    if (!removed) {
      edited.push(edit.path);
      continue;
    }
    const [list, index] = removed;
    const shifted = new Map<string, string>();
    for (const [key, comment] of comments) {
      const next = shiftedKey(key, list, index);
      if (next !== null) shifted.set(next, comment);
    }
    comments = shifted;
    edited = edited
      .map((path) => shiftedPath(path, list, index))
      .filter((path) => path !== null);
  }
  return { comments, edited };
}

/**
 * Every comment in `before` still ends the same key's line in `after`,
 * except under `edited` paths, whose values an edit replaced or removed.
 */
export function commentsKept(
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>,
  edited: readonly KeyPath[],
): boolean {
  for (const [key, comment] of before) {
    if (edited.some((path) => isWithin(key, path))) continue;
    if (after.get(key) !== comment) return false;
  }
  return true;
}
