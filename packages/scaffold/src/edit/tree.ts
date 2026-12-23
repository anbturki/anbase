import { KEY_EDIT_FAILURE, KeyEditError } from "./errors";
import {
  insertionIndex,
  type KeyFormat,
  type KeyPath,
  type KeyPosition,
  type KeySegment,
  type KeyTree,
} from "./port";

/** Keys that reach `Object.prototype` when used on a plain object. */
export const UNSAFE_KEYS = ["__proto__", "constructor", "prototype"] as const;
const UNSAFE: ReadonlySet<string> = new Set(UNSAFE_KEYS);
/** Marks a bigint inside JSON text; the random part keeps any real string from matching. */
const BIGINT_MARK = `bigint:${crypto.randomUUID()}:`;
const BIGINT_MARKED = new RegExp(`"${BIGINT_MARK}(-?\\d+)"`, "g");

/** An own property even for `__proto__`, which plain assignment would treat as the prototype. */
export function defineOwn(tree: KeyTree, key: string, value: unknown): void {
  Object.defineProperty(tree, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

export function isPlainObject(value: unknown): value is KeyTree {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isIndex(segment: KeySegment): segment is number {
  return typeof segment === "number";
}

function isSafeSegment(segment: KeySegment): boolean {
  if (isIndex(segment)) return Number.isSafeInteger(segment) && segment >= 0;
  return !UNSAFE.has(segment);
}

/** Throws `KeyEditError` (`invalid-path`) for a segment in `UNSAFE_KEYS`, or an index that is not a whole number from 0. */
export function assertSafePath(path: KeyPath, format?: KeyFormat): void {
  if (!path.every(isSafeSegment)) {
    throw new KeyEditError(format, KEY_EDIT_FAILURE["invalid-path"]);
  }
}

/**
 * JSON text of a key's value, for comparing values as text. A bigint (a
 * YAML integer too big for a number) is written as its digits and `n`, so
 * it matches no other value.
 */
export function toJson(value: unknown): string {
  const json: string | undefined = JSON.stringify(
    value,
    (_key, item: unknown) =>
      typeof item === "bigint" ? `${BIGINT_MARK}${item}` : item,
  );
  // `undefined` (an absent key) gives "undefined", which no JSON text is.
  return String(json).replace(BIGINT_MARKED, "$1n");
}

/** A key's value for people to read: JSON, a bigint as its digits. */
export function formatKeyValue(value: unknown): string {
  if (typeof value === "bigint") return value.toString();
  return JSON.stringify(value, (_key, item: unknown) =>
    typeof item === "bigint" ? item.toString() : item,
  );
}

/** Equal as data whatever the key order, so `{ a: 1 }` read from YAML equals the same read from JSON. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) || Array.isArray(b)) return sameArray(a, b);
  if (isPlainObject(a) || isPlainObject(b)) return sameObject(a, b);
  return Object.is(a, b) || a === b;
}

function sameArray(a: unknown, b: unknown): boolean {
  if (!Array.isArray(a) || !Array.isArray(b)) return false;
  if (a.length !== b.length) return false;
  return a.every((item, i) => sameValue(item, b[i]));
}

function sameObject(a: unknown, b: unknown): boolean {
  if (!isPlainObject(a) || !isPlainObject(b)) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every(
    (key) => Object.hasOwn(b, key) && sameValue(a[key], b[key]),
  );
}

/**
 * A deep copy sharing no object or array, with `leaf` applied to every other
 * value. YAML aliases share one object between keys; a copy lets an edit to
 * one key show only there. Throws `KeyEditError` (`unparseable`) for a
 * cyclic value.
 */
export function unsharedCopy(
  value: unknown,
  leaf: (value: unknown) => unknown = (item) => item,
  ancestors: ReadonlySet<object> = new Set(),
): unknown {
  if (typeof value !== "object" || value === null) return leaf(value);
  if (ancestors.has(value)) {
    throw new KeyEditError(undefined, KEY_EDIT_FAILURE.unparseable);
  }
  const within = new Set(ancestors).add(value);
  if (Array.isArray(value)) {
    return value.map((item) => unsharedCopy(item, leaf, within));
  }
  if (!isPlainObject(value)) return leaf(value);
  const copy: KeyTree = {};
  for (const [key, item] of Object.entries(value)) {
    defineOwn(copy, key, unsharedCopy(item, leaf, within));
  }
  return copy;
}

type Container = KeyTree | unknown[];

/** The value one segment reaches: an own key of an object, or an item of an array. */
function childOf(at: unknown, segment: KeySegment): unknown {
  if (Array.isArray(at)) {
    return isIndex(segment) && segment < at.length ? at[segment] : undefined;
  }
  if (!isPlainObject(at) || isIndex(segment)) return undefined;
  return Object.hasOwn(at, segment) ? at[segment] : undefined;
}

export function getIn(tree: KeyTree, path: KeyPath): unknown {
  let at: unknown = tree;
  for (const segment of path) {
    at = childOf(at, segment);
    if (at === undefined) return undefined;
  }
  return at;
}

function invalidPath(): KeyEditError {
  return new KeyEditError(undefined, KEY_EDIT_FAILURE["invalid-path"]);
}

/** Whether `child` is the kind of container the segment after it steps into. */
function holds(child: unknown, next: KeySegment): child is Container {
  return isIndex(next) ? Array.isArray(child) : isPlainObject(child);
}

function setItem(list: unknown[], index: KeySegment, value: unknown): void {
  if (!isIndex(index) || index > list.length) throw invalidPath();
  list[index] = value;
}

/**
 * Creates the missing objects along `path`; a non-object in the way is
 * replaced. A new key goes at `position` among its siblings. An index
 * steps into an array that exists and sets an item there, or appends one
 * at the array's length; anything else throws `KeyEditError`
 * (`invalid-path`), since an array is never made up.
 */
export function setIn(
  tree: KeyTree,
  path: KeyPath,
  value: unknown,
  position?: KeyPosition,
): void {
  let at: Container = tree;
  for (const [i, segment] of path.slice(0, -1).entries()) {
    const next = path[i + 1] ?? segment;
    const child = childOf(at, segment);
    if (holds(child, next)) {
      at = child;
      continue;
    }
    if (isIndex(next)) throw invalidPath();
    const fresh: KeyTree = {};
    setChild(at, segment, fresh);
    at = fresh;
  }
  const last = path.at(-1);
  if (last === undefined) return;
  if (Array.isArray(at)) {
    setItem(at, last, value);
    return;
  }
  if (isIndex(last)) throw invalidPath();
  if (position === undefined || Object.hasOwn(at, last)) {
    at[last] = value;
    return;
  }
  insertOwn(at, last, value, position);
}

function setChild(at: Container, segment: KeySegment, value: KeyTree): void {
  if (Array.isArray(at)) {
    if (!isIndex(segment) || segment >= at.length) throw invalidPath();
    at[segment] = value;
    return;
  }
  if (isIndex(segment)) throw invalidPath();
  at[segment] = value;
}

/** Adds a key `parent` lacks at `position`, keeping every other key's order. */
function insertOwn(
  parent: KeyTree,
  key: string,
  value: unknown,
  position: KeyPosition,
): void {
  const entries = Object.entries(parent);
  const at = insertionIndex(Object.keys(parent), position);
  entries.splice(at, 0, [key, value]);
  for (const [name] of Object.entries(parent)) delete parent[name];
  for (const [name, item] of entries) defineOwn(parent, name, item);
}

/** Leaves the parent object or array in place, empty or not; a removed item shifts the ones after it. */
export function deleteIn(tree: KeyTree, path: KeyPath): void {
  const parent = getIn(tree, path.slice(0, -1));
  const last = path.at(-1);
  if (last === undefined) return;
  if (Array.isArray(parent)) {
    if (isIndex(last) && last < parent.length) parent.splice(last, 1);
    return;
  }
  if (isPlainObject(parent) && !isIndex(last)) delete parent[last];
}
