import { type Edit, type Node, parseTree } from "jsonc-parser";
import { commentKey } from "../comments";
import { insertionIndex, type KeyPath, type SetKeyEdit } from "../port";
import {
  ARRAY,
  commaAfter,
  itemAt,
  LEADING_SPACE,
  lineStart,
  nodeAt,
  OBJECT,
  PARSE_OPTIONS,
  propertyKey,
  startsLine,
} from "./jsonc-scan";

// A `//` or `/* */` comment starting on the line after a value (and its
// comma) and ending a line; a block comment may run over several lines,
// but never past its own first `*/`.
const TRAILING_COMMENT =
  /^[ \t]*(\/\/[^\r\n]*|\/\*(?:(?!\*\/)[\s\S])*\*\/)[ \t]*(?=\r?\n|$)/;
const LINE_BREAK = /\r?\n/;

interface Trailing {
  hasComma: boolean;
  /** The comma follows the comment, on a later line (comma-first style). */
  commaFirst: boolean;
  /** The offset of that later comma; -1 otherwise. */
  commaAt: number;
  lineEnd: number;
  comment: string;
}

// Compared line by line without indentation, so a re-indent of a
// multi-line block comment is not read as the comment moving.
function normalized(comment: string): string {
  return comment
    .split(LINE_BREAK)
    .map((line) => line.trim())
    .join("\n");
}

function commentAt(text: string, offset: number) {
  const tail = TRAILING_COMMENT.exec(text.slice(offset));
  const comment = tail?.[1];
  if (!tail || comment === undefined) return null;
  return { lineEnd: offset + tail[0].length, comment: normalized(comment) };
}

function trailingOf(text: string, node: Node): Trailing | null {
  const valueEnd = node.offset + node.length;
  const comma = commaAfter(text, valueEnd);
  const beforeComma = commentAt(text, valueEnd);
  if (beforeComma) {
    const commaFirst = comma !== -1;
    return { ...beforeComma, hasComma: commaFirst, commaFirst, commaAt: comma };
  }
  if (comma === -1) return null;
  const found = commentAt(text, comma + 1);
  if (!found) return null;
  return { ...found, hasComma: true, commaFirst: false, commaAt: -1 };
}

const isContainer = (node: Node | undefined): node is Node =>
  node?.type === OBJECT || node?.type === ARRAY;

// The comment after an object's or array's opening bracket, keyed apart
// from its keys so no key name can collide with it.
const bracketKey = (path: KeyPath) => `${commentKey(path)}{`;

/**
 * Every comment ending the line of a property, an array item or an opening
 * bracket, keyed by `commentKey` of its path (`bracketKey` for a bracket).
 */
export function trailingComments(text: string): Map<string, string> {
  const found = new Map<string, string>();
  const visit = (node: Node, path: KeyPath) => {
    const bracket = commentAt(text, node.offset + 1);
    if (bracket) found.set(bracketKey(path), bracket.comment);
    const isObject = node.type === OBJECT;
    (node.children ?? []).forEach((child, index) => {
      const key = isObject ? propertyKey(child) : index;
      if (key === undefined) return;
      const at = [...path, key];
      const trailing = trailingOf(text, child);
      if (trailing) found.set(commentKey(at), trailing.comment);
      const value = isObject ? child.children?.[1] : child;
      if (isContainer(value)) visit(value, at);
    });
  };
  const root = parseTree(text, [], PARSE_OPTIONS);
  if (isContainer(root)) visit(root, []);
  return found;
}

function valueText(
  value: unknown,
  indent: string,
  layout: NewKeyLayout,
): string {
  const json = JSON.stringify(value, null, layout.unit);
  return json.replaceAll("\n", `${layout.eol}${indent}`);
}

function propertyText(
  key: string,
  value: unknown,
  indent: string,
  layout: NewKeyLayout,
): string {
  return `${JSON.stringify(key)}: ${valueText(value, indent, layout)}`;
}

export interface NewKeyLayout {
  unit: string;
  eol: string;
}

function lineIndent(text: string, offset: number): string {
  const line = text.slice(lineStart(text, offset));
  return LEADING_SPACE.exec(line)?.[0] ?? "";
}

interface Anchor {
  trailing: Trailing;
  indent: string;
  /** The offset of a value that needs a comma before the new key; -1 when none. */
  commaAt: number;
}

// A new key's indentation: the first of these properties that starts its
// line, else one level inside the parent's line.
function indentAmong(
  text: string,
  parent: Node,
  candidates: readonly (Node | undefined)[],
  layout: NewKeyLayout,
): string {
  for (const node of candidates) {
    if (node && startsLine(text, node.offset)) {
      return lineIndent(text, node.offset);
    }
  }
  return `${lineIndent(text, parent.offset)}${layout.unit}`;
}

function anchorOf(
  text: string,
  parent: Node,
  index: number,
  layout: NewKeyLayout,
): Anchor | null {
  const properties = parent.children ?? [];
  const previous = properties[index - 1];
  const following = properties[index];
  if (previous) {
    const trailing = trailingOf(text, previous);
    if (!trailing) return null;
    const valueEnd = previous.offset + previous.length;
    const commaAt = trailing.hasComma ? -1 : valueEnd;
    const indent = indentAmong(text, parent, [previous, following], layout);
    return { trailing, indent, commaAt };
  }
  const bracket = commentAt(text, parent.offset + 1);
  if (!bracket) return null;
  const trailing = {
    ...bracket,
    hasComma: true,
    commaFirst: false,
    commaAt: -1,
  };
  const indent = indentAmong(text, parent, [following], layout);
  return { trailing, indent, commaAt: -1 };
}

/** Where a new key or item goes, and its text at a given indentation. */
interface Insertion {
  parent: Node;
  index: number;
  entry: (indent: string) => string;
}

/**
 * The deepest object on `path` the text has, the key to add there and the
 * value that key takes: the edit's value wrapped in each missing segment.
 * Null when a missing segment is an index: an array is never made up.
 */
function objectInsertion(
  text: string,
  edit: SetKeyEdit,
  layout: NewKeyLayout,
): Insertion | null {
  const { path } = edit;
  for (let depth = path.length - 1; depth >= 0; depth--) {
    const parent = nodeAt(text, path.slice(0, depth));
    if (!parent) continue;
    const key = path[depth];
    const missing = path.slice(depth + 1);
    const indexed = missing.some((segment) => typeof segment === "number");
    if (parent.type !== OBJECT || typeof key !== "string" || indexed) {
      return null;
    }
    let wrapped = edit.value;
    for (const segment of missing.reverse()) {
      wrapped = { [segment]: wrapped };
    }
    const keys = (parent.children ?? []).map((p) => propertyKey(p) ?? "");
    const nested = depth < path.length - 1;
    const index = insertionIndex(keys, nested ? undefined : edit.position);
    const entry = (indent: string) =>
      propertyText(key, wrapped, indent, layout);
    return { parent, index, entry };
  }
  return null;
}

/** An item appended to an array the text has. */
function arrayInsertion(
  text: string,
  edit: SetKeyEdit,
  layout: NewKeyLayout,
): Insertion | null {
  const index = edit.path.at(-1);
  const parent = nodeAt(text, edit.path.slice(0, -1));
  if (parent?.type !== ARRAY || typeof index !== "number") return null;
  if (index !== (parent.children ?? []).length) return null;
  const entry = (indent: string) => valueText(edit.value, indent, layout);
  return { parent, index, entry };
}

/**
 * jsonc-parser inserts a new key or array item right after the previous
 * one's comma (or the opening bracket), which is before a comment ending
 * that line, so the comment would move onto the new entry. When that line
 * ends with a comment, the entry goes on a line of its own after it
 * instead. Null when that does not apply, so the caller inserts as usual.
 */
export function besideTrailingComment(
  text: string,
  edit: SetKeyEdit,
  layout: NewKeyLayout,
): Edit[] | null {
  if (!edit.path.length || itemAt(text, edit.path)) return null;
  const appends = typeof edit.path.at(-1) === "number";
  const target = appends
    ? arrayInsertion(text, edit, layout)
    : objectInsertion(text, edit, layout);
  if (!target) return null;
  const { parent, index } = target;
  const siblings = parent.children ?? [];
  const anchor = anchorOf(text, parent, index, layout);
  if (!anchor) return null;
  const entry = target.entry(anchor.indent);
  const edits: Edit[] = [];
  if (anchor.commaAt !== -1) {
    edits.push({ offset: anchor.commaAt, length: 0, content: "," });
  }
  const { trailing } = anchor;
  if (trailing.commaFirst) {
    const indent = lineIndent(text, trailing.commaAt);
    const line = `${layout.eol}${indent}, ${entry}`;
    edits.push({ offset: trailing.lineEnd, length: 0, content: line });
    return edits;
  }
  const comma = index < siblings.length ? "," : "";
  edits.push({
    offset: trailing.lineEnd,
    length: 0,
    content: `${layout.eol}${anchor.indent}${entry}${comma}`,
  });
  return edits;
}
