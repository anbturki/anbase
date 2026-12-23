import {
  applyEdits,
  type Edit,
  type FormattingOptions,
  getNodeValue,
  modify,
  type Node,
  type ParseError,
  parseTree,
} from "jsonc-parser";
import {
  type CommentSyntax,
  commentsAbove,
  commentsKept,
  expectedComments,
  removableComments,
} from "../comments";
import { KEY_EDIT_FAILURE, KeyEditError } from "../errors";
import {
  DEFAULT_KEY_LAYOUT,
  eolOf,
  LINE_BREAK,
  mergeLayout,
  reindented,
  TAB_INDENT,
  withEol,
} from "../layout";
import {
  type EditOptions,
  insertionIndex,
  KEY_EDIT_KIND,
  KEY_FORMAT,
  type KeyEdit,
  type KeyEditor,
  type KeyLayout,
  type KeyPath,
  type KeyTree,
  type SetKeyEdit,
} from "../port";
import { isPlainObject } from "../tree";
import {
  ARRAY,
  commaAfter,
  itemAt,
  LEADING_SPACE,
  lineStart,
  nodeAt,
  OBJECT,
  objectKeys,
  PARSE_OPTIONS,
  PROPERTY,
  startsLine,
} from "./jsonc-scan";
import { besideTrailingComment, trailingComments } from "./jsonc-trailing";

const TRAILING_SPACE = /[ \t]*$/;
const LINE_END = /^(\r?\n|$)/;
const COMMENT_LINE = /^\s*(\/\/.*|\/\*(?:(?!\*\/).)*\*\/)\s*$/;
const DISABLED_ENTRY = /^\s*\/\/\s*"[^"]*"\s*:/;
const REST_OF_LINE = /^[ \t]*(\/\/[^\r\n]*)?(\r?\n|$)/;

const JSONC_COMMENTS: CommentSyntax = {
  isComment: (line) => COMMENT_LINE.test(line),
  isDisabledEntry: (line) => DISABLED_ENTRY.test(line),
};

function hasDuplicateKeys(node: Node): boolean {
  const children = node.children ?? [];
  if (node.type === OBJECT) {
    const keys = children.map((property) => property.children?.[0]?.value);
    if (new Set(keys).size !== keys.length) return true;
  }
  return children.some(hasDuplicateKeys);
}

/** A duplicated key counts as unparseable: an edit could reach only one of its copies. */
function parse(text: string): KeyTree | null {
  const errors: ParseError[] = [];
  const root = parseTree(text, errors, PARSE_OPTIONS);
  if (!root || errors.length || hasDuplicateKeys(root)) return null;
  const tree: unknown = getNodeValue(root);
  return isPlainObject(tree) ? tree : null;
}

/** One level: the leading space of the root's first property that starts a line; null when none does. */
function indentIn(text: string): string | null {
  const root = parseTree(text, [], PARSE_OPTIONS);
  const first = root?.children?.find((p) => startsLine(text, p.offset));
  if (!first) return null;
  const line = text.slice(lineStart(text, first.offset));
  return LEADING_SPACE.exec(line)?.[0] || null;
}

/** The document's indentation unit, or the default one. */
export function detectJsonIndent(text: string): string {
  return indentIn(text) ?? DEFAULT_KEY_LAYOUT.indent;
}

/**
 * JSON or JSONC text re-indented to `layout.indent` and ending lines with
 * `layout.eol`, token for token otherwise. A string cannot span lines in
 * either format, so every leading run of the file's unit is indentation.
 */
export function relaidJson(text: string, layout: KeyLayout): string {
  const found = indentIn(text);
  const indent = layout.indent;
  const reindent = found !== null && indent !== undefined;
  const out = reindent ? reindented(text, found, indent) : text;
  return withEol(out, layout);
}

/**
 * jsonc-parser reads an existing line's depth in `tabSize` columns, so with
 * a tab unit it counts the file's own indent width as one level. A space
 * unit of another width than the file's would misjudge every depth, so it
 * is refused.
 */
function formattingOf(text: string, layout: KeyLayout): FormattingOptions {
  const found = indentIn(text);
  const detected = found ?? DEFAULT_KEY_LAYOUT.indent;
  const indent = layout.indent ?? detected;
  const insertSpaces = !indent.startsWith(TAB_INDENT);
  const fileSpaces = found !== null && !found.startsWith(TAB_INDENT);
  if (insertSpaces && fileSpaces && indent.length !== found.length) {
    throw new KeyEditError(KEY_FORMAT.jsonc, KEY_EDIT_FAILURE["edit-failed"]);
  }
  const levelWidth = detected.startsWith(TAB_INDENT) ? 1 : detected.length;
  return {
    insertSpaces,
    tabSize: insertSpaces ? indent.length : levelWidth,
    eol: eolOf(text, layout),
  };
}

/** The comment lines directly above the line starting at `start`, nearest last. */
function commentLinesAbove(text: string, start: number): string[] {
  const lines = text.slice(0, start).split(LINE_BREAK);
  lines.pop();
  return lines.slice(
    lines.length - commentsAbove(lines, lines.length, JSONC_COMMENTS),
  );
}

/** The comment lines `origin` has above the key; null without an origin. */
function originComments(origin: string | undefined, path: KeyPath) {
  if (origin === undefined) return null;
  const property = itemAt(origin, path);
  if (!property || !startsLine(origin, property.offset)) return [];
  return commentLinesAbove(origin, lineStart(origin, property.offset));
}

function linesUp(text: string, start: number, count: number): number {
  let at = start;
  for (let i = 0; i < count; i++) at = lineStart(text, at - 1);
  return at;
}

/**
 * The property (or array item) with its own comma, or with the separator
 * before it when it was the last one and had none. Found by token, so a
 * comment between a value and its comma, or a comma leading the next line,
 * is handled. An entry alone on its lines goes as whole lines: the comment
 * lines that describe it (see `EditOptions.origin`) and its trailing `//`
 * comment too.
 */
function removal(text: string, path: KeyPath, origin?: string): Edit[] {
  const property = itemAt(text, path);
  const siblings = property?.parent?.children;
  if (!property || !siblings) return [];
  const previous = siblings[siblings.indexOf(property) - 1];
  const valueEnd = property.offset + property.length;
  const ownComma = commaAfter(text, valueEnd);
  const separator = previousSeparator(text, previous, ownComma);
  const end = ownComma === -1 ? valueEnd : ownComma + 1;
  const rest = REST_OF_LINE.exec(text.slice(end));
  if (!rest || !startsLine(text, property.offset)) {
    return inlineRemoval(text, property.offset, end, separator);
  }
  const start = lineStart(text, property.offset);
  const mine = commentLinesAbove(text, start);
  const count = removableComments(mine, originComments(origin, path));
  const edits = [cut(linesUp(text, start, count), end + rest[0].length)];
  if (separator !== -1) edits.push(separatorCut(text, separator));
  return edits;
}

/** The separator, or its whole line when the comma stands alone on it. */
function separatorCut(text: string, separator: number): Edit {
  const start = lineStart(text, separator);
  const rest = REST_OF_LINE.exec(text.slice(separator + 1));
  const alone = text.slice(start, separator).trim() === "" && rest;
  if (!alone) return cut(separator, separator + 1);
  return cut(start, separator + 1 + rest[0].length);
}

/** The comma after `previous`, needed only when the removed property had none of its own. */
function previousSeparator(
  text: string,
  previous: Node | undefined,
  ownComma: number,
): number {
  if (ownComma !== -1 || !previous) return -1;
  return commaAfter(text, previous.offset + previous.length);
}

function cut(from: number, end: number): Edit {
  return { offset: from, length: end - from, content: "" };
}

function spacesBefore(text: string, offset: number): number {
  return TRAILING_SPACE.exec(text.slice(0, offset))?.[0].length ?? 0;
}

function spacesAt(text: string, offset: number): number {
  return LEADING_SPACE.exec(text.slice(offset))?.[0].length ?? 0;
}

/**
 * A property sharing its line: the spaces after it go too, or, when it
 * takes the separator before it, everything back to that separator unless
 * a comment sits in between.
 */
function inlineRemoval(
  text: string,
  from: number,
  end: number,
  separator: number,
): Edit[] {
  if (separator === -1) {
    const trailing = end + spacesAt(text, end);
    if (!LINE_END.test(text.slice(trailing))) return [cut(from, trailing)];
    return [cut(from - spacesBefore(text, from), trailing)];
  }
  if (text.slice(separator + 1, from).trim() === "") {
    return [cut(separator, end)];
  }
  return [cut(separator, separator + 1), cut(from, end)];
}

/**
 * A value replacing a scalar is written as is; formatting would reformat
 * whole lines around it. A new key or a structured value is laid out with
 * the document's indentation.
 */
function setting(text: string, edit: SetKeyEdit, layout: KeyLayout): Edit[] {
  const { path, value, position } = edit;
  const item = itemAt(text, path);
  const existing = item?.type === PROPERTY ? item.children?.[1] : item;
  const structured = typeof value === "object" && value !== null;
  if (existing && !structured) return modify(text, [...path], value, {});
  const beside = besideTrailingComment(text, edit, {
    unit: layout.indent ?? detectJsonIndent(text),
    eol: eolOf(text, layout),
  });
  if (beside) return beside;
  return modify(text, [...path], value, {
    formattingOptions: formattingOf(text, layout),
    getInsertionIndex: (keys) => insertionIndex(keys, position),
  });
}

const EMPTY: Readonly<Record<string, string>> = {
  [OBJECT]: "{}",
  [ARRAY]: "[]",
};

/**
 * An object (or array) whose last entry was removed, holding nothing but
 * line breaks, is written `{}` (or `[]`), as a formatter would. One holding
 * a comment is left as it is.
 */
function collapsedIfEmpty(text: string, path: KeyPath): string {
  const node = nodeAt(text, path);
  const empty = node ? EMPTY[node.type] : undefined;
  if (!node || empty === undefined || node.children?.length) return text;
  const end = node.offset + node.length;
  if (text.slice(node.offset + 1, end - 1).trim() !== "") return text;
  return `${text.slice(0, node.offset)}${empty}${text.slice(end)}`;
}

function editsFor(
  text: string,
  edit: KeyEdit,
  options: EditOptions,
  layout: KeyLayout,
): Edit[] {
  switch (edit.kind) {
    case KEY_EDIT_KIND.set:
      return setting(text, edit, layout);
    case KEY_EDIT_KIND.remove:
      return removal(text, edit.path, options.origin);
  }
}

// A comment ending another key's line must end that key's line afterwards.
// A positioned insert that moves one is retried at the end of its object;
// one that still moves it is refused.
function keepingComments(
  text: string,
  edit: KeyEdit,
  write: (edit: KeyEdit) => string,
): string {
  const { comments, edited } = expectedComments(trailingComments(text), [edit]);
  const kept = (out: string) =>
    commentsKept(comments, trailingComments(out), edited);
  const out = write(edit);
  if (kept(out)) return out;
  if (edit.kind === KEY_EDIT_KIND.set && edit.position !== undefined) {
    const atEnd = write({ ...edit, position: undefined });
    if (kept(atEnd)) return atEnd;
  }
  throw new KeyEditError(KEY_FORMAT.jsonc, KEY_EDIT_FAILURE["edit-failed"]);
}

/**
 * JSON with comments and trailing commas (`wrangler.jsonc`, `tsconfig.json`
 * style). Each edit rewrites only the text of its own key, so comments and
 * formatting elsewhere survive; a new key is indented like the root's first
 * property and ends lines the way the file does. A `layout` indent first
 * re-indents the whole document, so every line agrees with the new keys.
 */
export function jsoncEditor(defaults: KeyLayout = {}): KeyEditor {
  return {
    format: KEY_FORMAT.jsonc,
    parse,
    apply(text, edits, options: EditOptions = {}) {
      const layout = mergeLayout(defaults, options.layout);
      let out = relaidJson(text, { indent: layout.indent });
      for (const edit of edits) {
        out = keepingComments(out, edit, (at) =>
          applyEdits(out, editsFor(out, at, options, layout)),
        );
        if (edit.kind === KEY_EDIT_KIND.remove) {
          out = collapsedIfEmpty(out, edit.path.slice(0, -1));
        }
      }
      // jsonc-parser keeps a document's own line ending, so an explicit one
      // is applied to the whole result.
      return withEol(out, layout);
    },
    layout: (text, layout) => relaidJson(text, mergeLayout(defaults, layout)),
    trailingComments,
    keys: objectKeys,
  };
}
