import {
  type Document,
  isMap,
  isNode,
  isPair,
  isScalar,
  isSeq,
  type ParseOptions,
  parseDocument,
  type ToStringOptions,
  visit,
} from "yaml";
import { KEY_EDIT_FAILURE, KeyEditError } from "../errors";
import {
  DEFAULT_KEY_LAYOUT,
  eolOf,
  isYamlIndent,
  LINE_BREAKS,
  mergeLayout,
  withEol,
} from "../layout";
import {
  type EditOptions,
  EOL,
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
import { isPlainObject, unsharedCopy } from "../tree";

const LEADING_SPACES = /^ */;
/** Integers keep every digit, so an untouched `1234567890123456789` is written back as is. */
const PARSE_OPTIONS: ParseOptions = { intAsBigInt: true };

/** A bigint that fits a number exactly becomes one, so `1` from YAML equals `1` from JSON. */
function numberWhereSafe(value: unknown): unknown {
  if (typeof value !== "bigint") return value;
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : value;
}

/** A key as the tree names it: `200` and `true` read as "200" and "true". */
function keyName(key: unknown): string {
  return String(isScalar(key) ? key.value : key);
}

/** Two keys of one map naming the same tree key (`200:` and `"200":`), which an edit could reach only one of. */
function hasDuplicateKeys(doc: Document): boolean {
  let found = false;
  visit(doc, {
    Map(_key, map) {
      const names = map.items.map((pair) => keyName(pair.key));
      if (new Set(names).size === names.length) return;
      found = true;
      return visit.BREAK;
    },
  });
  return found;
}

/**
 * Null for text with errors, aliases that do not resolve, a cycle
 * (`a: &x { b: *x }`) or duplicate keys. The tree shares no object between
 * aliased keys.
 */
function parse(text: string): KeyTree | null {
  const doc = parseDocument(text, PARSE_OPTIONS);
  if (doc.errors.length || hasDuplicateKeys(doc)) return null;
  try {
    const tree = unsharedCopy(doc.toJS(), numberWhereSafe);
    return isPlainObject(tree) ? tree : null;
  } catch {
    return null;
  }
}

/** The leading spaces of the first key of the root's first block map; null when there is none. */
function indentIn(doc: Document, text: string): string | null {
  const root = doc.contents;
  if (!isMap(root)) return null;
  for (const pair of root.items) {
    const nested = pair.value;
    if (!isMap(nested) || nested.flow) continue;
    const key = nested.items[0]?.key;
    const offset = isNode(key) ? key.range?.[0] : undefined;
    if (offset === undefined) continue;
    const line = text.slice(text.lastIndexOf(EOL.lf, offset - 1) + 1);
    return LEADING_SPACES.exec(line)?.[0] || null;
  }
  return null;
}

/**
 * Each path segment as the key the document already has for it, so `200`
 * or `true` is matched as that scalar instead of added again as a string.
 * An index steps into a sequence as it is.
 */
function documentPath(doc: Document, path: KeyPath): unknown[] {
  const resolved: unknown[] = [];
  let at: unknown = doc.contents;
  for (const segment of path) {
    if (typeof segment === "number") {
      resolved.push(segment);
      at = isSeq(at) ? at.items[segment] : undefined;
      continue;
    }
    const pair = isMap(at)
      ? at.items.find((item) => keyName(item.key) === segment)
      : undefined;
    if (!isPair(pair)) {
      resolved.push(segment);
      at = undefined;
      continue;
    }
    resolved.push(isScalar(pair.key) ? pair.key.value : pair.key);
    at = pair.value;
  }
  return resolved;
}

/** A key its map lacks goes at `edit.position`; `setIn` would append it. */
function set(doc: Document, path: readonly unknown[], edit: SetKeyEdit): void {
  const key = edit.path.at(-1);
  const parent = doc.getIn(path.slice(0, -1), true);
  const keys = isMap(parent)
    ? parent.items.map((pair) => keyName(pair.key))
    : [];
  const isNew = typeof key === "string" && !keys.includes(key);
  if (edit.position === undefined || !isMap(parent) || !isNew) {
    doc.setIn(path, doc.createNode(edit.value));
    return;
  }
  const at = insertionIndex(keys, edit.position);
  parent.items.splice(at, 0, doc.createPair(key, edit.value));
}

function applyEdit(doc: Document, edit: KeyEdit): void {
  const path = documentPath(doc, edit.path);
  switch (edit.kind) {
    case KEY_EDIT_KIND.set:
      set(doc, path, edit);
      return;
    case KEY_EDIT_KIND.remove:
      doc.deleteIn(path);
      return;
  }
}

function toStringOptions(doc: Document, text: string, layout: KeyLayout) {
  const indent =
    layout.indent ?? indentIn(doc, text) ?? DEFAULT_KEY_LAYOUT.indent;
  if (!isYamlIndent(indent)) {
    throw new KeyEditError(KEY_FORMAT.yaml, KEY_EDIT_FAILURE["edit-failed"]);
  }
  const options: ToStringOptions = {
    indent: indent.length,
    lineWidth: layout.lineWidth ?? DEFAULT_KEY_LAYOUT.lineWidth,
  };
  return options;
}

/**
 * Edits the document in place, so its comments survive. The yaml library
 * writes the whole document back: indentation follows `layout`, else the
 * file's first nested map; long scalars fold only at `layout.lineWidth`;
 * line endings follow the file.
 */
export function yamlEditor(defaults: KeyLayout = {}): KeyEditor {
  return {
    format: KEY_FORMAT.yaml,
    parse,
    coerce: (value) => unsharedCopy(value, numberWhereSafe),
    apply(text, edits, options: EditOptions = {}) {
      const layout = mergeLayout(defaults, options.layout);
      const doc = parseDocument(text, PARSE_OPTIONS);
      const writeOptions = toStringOptions(doc, text, layout);
      for (const edit of edits) applyEdit(doc, edit);
      const out = doc.toString(writeOptions);
      if (eolOf(text, layout) === EOL.lf) return out;
      return out.replace(LINE_BREAKS, EOL.crlf);
    },
    keys(text, parent) {
      const doc = parseDocument(text, PARSE_OPTIONS);
      const node = parent.length
        ? doc.getIn(documentPath(doc, parent), true)
        : doc.contents;
      return isMap(node) ? node.items.map((pair) => keyName(pair.key)) : [];
    },
    layout(text, override) {
      const layout = mergeLayout(defaults, override);
      const rewrap =
        layout.indent !== undefined || layout.lineWidth !== undefined;
      if (!rewrap) return withEol(text, layout);
      const doc = parseDocument(text, PARSE_OPTIONS);
      const out = doc.toString(toStringOptions(doc, text, layout));
      return withEol(out, { eol: eolOf(text, layout) });
    },
  };
}
