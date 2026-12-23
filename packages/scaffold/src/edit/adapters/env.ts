import { ENV_COMMENT, envEntry } from "../../env-example";
import {
  type CommentSyntax,
  commentsAbove,
  removableComments,
} from "../comments";
import { KEY_EDIT_FAILURE, KeyEditError } from "../errors";
import { eolOf, LINE_BREAK, mergeLayout, withEol } from "../layout";
import {
  type EditOptions,
  KEY_EDIT_KIND,
  KEY_FORMAT,
  type KeyEdit,
  type KeyEditor,
  type KeyLayout,
  type KeyPosition,
  type KeyTree,
} from "../port";
import { defineOwn } from "../tree";

const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;

const keyOf = (line: string | undefined) => envEntry(line ?? "")?.key;
const isBlank = (line: string | undefined) => line?.trim() === "";

const ENV_COMMENTS: CommentSyntax = {
  isComment: (line) => line.trim().startsWith(ENV_COMMENT),
  isDisabledEntry: (line) => {
    const entry = envEntry(line.trim().slice(ENV_COMMENT.length));
    return entry !== null && ENV_KEY.test(entry.key);
  },
};

function parse(text: string): KeyTree {
  const tree: KeyTree = {};
  for (const line of text.split(LINE_BREAK)) {
    const entry = envEntry(line);
    if (entry) defineOwn(tree, entry.key, entry.value);
  }
  return tree;
}

function keysInOrder(text: string): string[] {
  const keys = new Set<string>();
  for (const line of text.split(LINE_BREAK)) {
    const key = keyOf(line);
    if (key !== undefined) keys.add(key);
  }
  return [...keys];
}

function lastLineFor(lines: readonly string[], key: string): number {
  for (let at = lines.length - 1; at >= 0; at--) {
    if (keyOf(lines[at]) === key) return at;
  }
  return -1;
}

/** Keeps the line's own prefix (`export `, indentation) and replaces what follows `=`. */
function withValue(line: string, value: string): string {
  return `${line.slice(0, line.indexOf("=") + 1)}${value}`;
}

interface EnvBlock {
  lines: string[];
  /** The template separates the block from the line above it with a blank line. */
  gapAbove: boolean;
  /** The template separates the key's line from the line below it with a blank line. */
  gapBelow: boolean;
}

// The empty string a final line break leaves is not a blank line.
function blankBetween(lines: readonly string[], at: number): boolean {
  return at > 0 && at < lines.length - 1 && isBlank(lines[at]);
}

/**
 * The key's line from the template, set to `value`, with the comment lines
 * directly above it; a bare `KEY=value` when the template lacks the key.
 */
function blockFor(
  template: readonly string[],
  key: string,
  value: string,
): EnvBlock {
  const at = template.findIndex((line) => keyOf(line) === key);
  const line = template[at];
  if (line === undefined) {
    return { lines: [`${key}=${value}`], gapAbove: false, gapBelow: false };
  }
  const start = at - commentsAbove(template, at, ENV_COMMENTS);
  return {
    lines: [...template.slice(start, at), withValue(line, value)],
    gapAbove: blankBetween(template, start - 1),
    gapBelow: blankBetween(template, at + 1),
  };
}

function insertBlock(lines: string[], at: number, block: EnvBlock): void {
  const gapAbove = block.gapAbove && at > 0 && !isBlank(lines[at - 1]);
  const gapBelow = block.gapBelow && at < lines.length && !isBlank(lines[at]);
  const inserted = [...block.lines];
  if (gapAbove) inserted.unshift("");
  if (gapBelow) inserted.push("");
  lines.splice(at, 0, ...inserted);
}

/** The comment lines `origin` has above `key`; null without an origin. */
function originComments(origin: readonly string[] | null, key: string) {
  if (!origin) return null;
  const at = origin.findIndex((line) => keyOf(line) === key);
  if (at === -1) return [];
  return origin.slice(at - commentsAbove(origin, at, ENV_COMMENTS), at);
}

/** Every line setting `key`, each with the comment lines that describe it; a blank line left doubled is dropped. */
function removeKey(
  lines: string[],
  key: string,
  origin: readonly string[] | null,
): void {
  const theirs = originComments(origin, key);
  for (let at = lines.length - 1; at >= 0; at--) {
    if (keyOf(lines[at]) !== key) continue;
    const above = commentsAbove(lines, at, ENV_COMMENTS);
    const mine = lines.slice(at - above, at);
    const start = at - removableComments(mine, theirs);
    lines.splice(start, at - start + 1);
    const blankBefore = start === 0 || isBlank(lines[start - 1]);
    if (blankBefore && isBlank(lines[start]) && lines.length > 1) {
      lines.splice(start, 1);
    }
    at = start;
  }
}

/**
 * The line a new key's block starts at: after the sibling's last line, or
 * before the sibling's first line and the comments describing it. -1 (append)
 * without a position or when the file lacks the sibling.
 */
function placement(
  lines: readonly string[],
  position: KeyPosition | undefined,
): number {
  if (position === undefined) return -1;
  if ("after" in position) {
    const last = lastLineFor(lines, position.after);
    return last === -1 ? -1 : last + 1;
  }
  const first = lines.findIndex((line) => keyOf(line) === position.before);
  if (first === -1) return -1;
  return first - commentsAbove(lines, first, ENV_COMMENTS);
}

function appendBlocks(lines: string[], additions: readonly string[]): string[] {
  if (!additions.length) return lines;
  const out = [...lines];
  if (out.at(-1) === "") out.pop();
  const hasContent = out.length > 0;
  if (hasContent && out.at(-1) !== "") out.push("");
  return [...out, ...additions, ""];
}

function keyOfEdit(edit: KeyEdit): string {
  const [key] = edit.path;
  if (typeof key !== "string" || edit.path.length !== 1) {
    throw new KeyEditError(KEY_FORMAT.env, KEY_EDIT_FAILURE["invalid-path"]);
  }
  return key;
}

/**
 * `.env*` files; a key path is one segment. Setting a key that exists edits
 * its last line, the one that takes effect; a new key is appended the way
 * `mergeEnv` writes one, with its comment block from `options.template`, or
 * placed at its position with the blank lines the template has around it.
 * Removing a key deletes every line setting it together with the comment
 * lines describing it (see `EditOptions.origin`). Lines end the way the file
 * does unless `layout.eol` says otherwise.
 */
export function envEditor(defaults: KeyLayout = {}): KeyEditor {
  return {
    format: KEY_FORMAT.env,
    parse,
    coerce: (value) => String(value),
    apply(text, edits, options: EditOptions = {}) {
      const eol = eolOf(text, mergeLayout(defaults, options.layout));
      const lines = text.split(LINE_BREAK);
      const template = (options.template ?? "").split(LINE_BREAK);
      const origin = options.origin?.split(LINE_BREAK) ?? null;
      const additions: string[] = [];
      for (const edit of edits) {
        const key = keyOfEdit(edit);
        if (edit.kind === KEY_EDIT_KIND.remove) {
          removeKey(lines, key, origin);
          continue;
        }
        const value = String(edit.value);
        const at = lastLineFor(lines, key);
        const current = lines[at];
        if (current !== undefined) {
          lines[at] = withValue(current, value);
          continue;
        }
        const block = blockFor(template, key, value);
        const placed = placement(lines, edit.position);
        if (placed === -1) {
          additions.push(...block.lines, "");
          continue;
        }
        insertBlock(lines, placed, block);
      }
      return appendBlocks(lines, additions).join(eol);
    },
    layout: (text, layout) => withEol(text, mergeLayout(defaults, layout)),
    keys: (text, parent) => (parent.length ? [] : keysInOrder(text)),
  };
}
