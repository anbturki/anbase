/** Formats a document is edited in key by key. */
export const KEY_FORMATS = ["json", "jsonc", "env", "yaml"] as const;
export type KeyFormat = (typeof KEY_FORMATS)[number];
export const KEY_FORMAT = {
  json: "json",
  jsonc: "jsonc",
  env: "env",
  yaml: "yaml",
} as const satisfies Record<KeyFormat, KeyFormat>;

/**
 * One step of a `KeyPath`: an object key, or the position of an array item
 * (a whole number from 0).
 */
export type KeySegment = string | number;

/**
 * Keys from the document root, e.g. `["env", "staging", "vars"]`. A number
 * steps into an array: `["send_email", 0, "remote"]` edits one item's field
 * and leaves the other items, and the comments around them, as they are. A
 * set at the array's length appends an item; `env` paths take object keys
 * only.
 */
export type KeyPath = readonly KeySegment[];
export type KeyTree = Record<string, unknown>;

export const KEY_EDIT_KINDS = ["set", "remove"] as const;
export type KeyEditKind = (typeof KEY_EDIT_KINDS)[number];
export const KEY_EDIT_KIND = {
  set: "set",
  remove: "remove",
} as const satisfies Record<KeyEditKind, KeyEditKind>;

/**
 * Where a new key goes among its siblings: right after or right before the
 * named key of the same object. A key that already exists keeps its place,
 * and a sibling the object lacks puts the new key at the end.
 */
export type KeyPosition =
  | { readonly after: string }
  | { readonly before: string };

export interface SetKeyEdit {
  kind: typeof KEY_EDIT_KIND.set;
  path: KeyPath;
  value: unknown;
  /** Where the key goes when it is new; at the end of its object when omitted. */
  position?: KeyPosition;
}

export interface RemoveKeyEdit {
  kind: typeof KEY_EDIT_KIND.remove;
  path: KeyPath;
}

export type KeyEdit = SetKeyEdit | RemoveKeyEdit;

export const EOL = { lf: "\n", crlf: "\r\n" } as const;
export type Eol = (typeof EOL)[keyof typeof EOL];
export const EOLS: readonly Eol[] = Object.values(EOL);

/** The fields of a `KeyLayout`, for callers that read one from config. */
export const KEY_LAYOUT_FIELDS = ["indent", "eol", "lineWidth"] as const;

/**
 * How written text is laid out. Each field left out is read from the
 * document being edited, so an edit keeps the file's own layout.
 */
export interface KeyLayout {
  /** One indentation level: spaces or a tab (`json`, `jsonc`; `yaml` takes spaces only). */
  indent?: string;
  /** Line ending of the whole written file (`json`, `jsonc`, `env`, `yaml`). */
  eol?: Eol;
  /** Where long scalars fold (`yaml` only; 0, never, by default). */
  lineWidth?: number;
}

export interface EditOptions {
  /**
   * A document in the same format whose layout a new key copies where the
   * format allows: an env key brings the comment lines above it.
   */
  template?: string;
  /**
   * The document a removed key came from. When given, only the comment
   * lines it has directly above that key are removed with it; otherwise
   * the comment lines directly above go, up to a commented-out entry or a
   * section header.
   */
  origin?: string;
  /** Wins over the editor's own layout, field by field. */
  layout?: KeyLayout;
}

/** Reads and edits one format; one adapter per format under `adapters/`. */
export interface KeyEditor {
  readonly format: KeyFormat;
  /** The document's keys; null when the text is not this format. */
  parse(text: string): KeyTree | null;
  /**
   * `text` with `edits` applied in order. Every format but `json` edits the
   * text in place, so comments and layout outside the edited keys survive;
   * `json` re-serializes the whole document. An editor from
   * `selectKeyEditor` re-parses its output and throws `KeyEditError`
   * rather than return text that does not hold exactly the edited keys.
   */
  apply(text: string, edits: readonly KeyEdit[], options?: EditOptions): string;
  /**
   * `text` written in `layout`, over the editor's own: each field set is
   * applied to the whole document. Every key and value stays; comments are
   * kept, though YAML re-serializes the document and can respace them.
   */
  layout(text: string, layout: KeyLayout): string;
  /** The keys of the object at `parent`, in the order the text has them; empty when there is none. */
  keys(text: string, parent: KeyPath): string[];
  /** The value `parse` reads back after a set of `value`; the value itself when omitted. */
  coerce?(value: unknown): unknown;
  /**
   * The comments ending a key's line, by `JSON.stringify` of its path, for
   * a format whose comments sit beside a key; an edit must leave each on
   * its key's line.
   */
  trailingComments?(text: string): ReadonlyMap<string, string>;
}

export function setEdit(
  path: KeyPath,
  value: unknown,
  position?: KeyPosition,
): SetKeyEdit {
  return { kind: KEY_EDIT_KIND.set, path, value, position };
}

/** The index a new key takes among `keys` (its object's keys, in order). */
export function insertionIndex(
  keys: readonly string[],
  position: KeyPosition | undefined,
): number {
  if (position === undefined) return keys.length;
  if ("after" in position) {
    const at = keys.indexOf(position.after);
    return at === -1 ? keys.length : at + 1;
  }
  const at = keys.indexOf(position.before);
  return at === -1 ? keys.length : at;
}

export function removeEdit(path: KeyPath): RemoveKeyEdit {
  return { kind: KEY_EDIT_KIND.remove, path };
}
