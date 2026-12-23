import {
  createScanner,
  findNodeAtLocation,
  type Node,
  type ParseOptions,
  parseTree,
} from "jsonc-parser";
import { EOL, type KeyPath } from "../port";

export const PARSE_OPTIONS: ParseOptions = { allowTrailingComma: true };
/** jsonc-parser's `SyntaxKind.CommaToken`; its enum is `const`, so not importable here. */
const COMMA_TOKEN = 5;
export const OBJECT = "object";
export const ARRAY = "array";
export const PROPERTY = "property";
export const LEADING_SPACE = /^[ \t]*/;

export function lineStart(text: string, offset: number): number {
  return text.lastIndexOf(EOL.lf, offset - 1) + 1;
}

export function startsLine(text: string, offset: number): boolean {
  return text.slice(lineStart(text, offset), offset).trim() === "";
}

/** The offset of the first token after `offset` when it is a comma, past spaces and comments; -1 otherwise. */
export function commaAfter(text: string, offset: number): number {
  const scanner = createScanner(text, true);
  scanner.setPosition(offset);
  if (scanner.scan() !== COMMA_TOKEN) return -1;
  return scanner.getTokenOffset();
}

export function nodeAt(text: string, path: KeyPath): Node | undefined {
  const root = parseTree(text, [], PARSE_OPTIONS);
  if (!root || !path.length) return root;
  return findNodeAtLocation(root, [...path]);
}

export function propertyAt(text: string, path: KeyPath): Node | undefined {
  const root = parseTree(text, [], PARSE_OPTIONS);
  if (!root) return undefined;
  const property = findNodeAtLocation(root, [...path])?.parent;
  return property?.type === PROPERTY ? property : undefined;
}

/**
 * The node a path's last segment names as a whole: the property for an
 * object key, the item itself for an array index.
 */
export function itemAt(text: string, path: KeyPath): Node | undefined {
  if (typeof path.at(-1) !== "number") return propertyAt(text, path);
  const item = nodeAt(text, path);
  return item?.parent?.type === ARRAY ? item : undefined;
}

/** The keys of the object at `parent`, in text order; empty when there is none. */
export function objectKeys(text: string, parent: KeyPath): string[] {
  const node = nodeAt(text, parent);
  if (node?.type !== OBJECT) return [];
  const keys: string[] = [];
  for (const property of node.children ?? []) {
    const key = propertyKey(property);
    if (key !== undefined) keys.push(key);
  }
  return keys;
}

/** A property's key as its text spells it. */
export function propertyKey(property: Node): string | undefined {
  const key: unknown = property.children?.[0]?.value;
  return typeof key === "string" ? key : undefined;
}
